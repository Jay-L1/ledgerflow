package middleware

import (
	"net/http"
	"strings"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/auth"
	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	CookieName = "ledgerflow_token"
	CtxUserKey = "auth_user"
	CtxJTIKey  = "auth_jti"
)

type AuthUser struct {
	ID           uint     `json:"id"`
	Username     string   `json:"username"`
	RealName     string   `json:"real_name"`
	DepartmentID *uint    `json:"department_id"`
	Roles        []string `json:"roles"`
}

func (u *AuthUser) HasRole(roles ...string) bool {
	for _, want := range roles {
		for _, have := range u.Roles {
			if have == want {
				return true
			}
		}
	}
	return false
}

func (u *AuthUser) IsFullAccess() bool {
	return u.HasRole(domain.RoleBoss, domain.RoleFinance, domain.RoleHR)
}

func (u *AuthUser) IsSalesOnly() bool {
	return u.HasRole(domain.RoleSales) && !u.HasRole(domain.RoleLeader, domain.RoleFinance, domain.RoleHR, domain.RoleBoss)
}

type Claims struct {
	UserID uint `json:"uid"`
	jwt.RegisteredClaims
}

func GenerateToken(secret string, userID uint, ttl time.Duration) (string, string, error) {
	jti := uuid.NewString()
	now := time.Now()
	claims := Claims{
		UserID: userID,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
			IssuedAt:  jwt.NewNumericDate(now),
		},
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := tok.SignedString([]byte(secret))
	if err != nil {
		return "", "", err
	}
	return signed, jti, nil
}

func ExtractToken(c *gin.Context) string {
	tokenStr, err := c.Cookie(CookieName)
	if err == nil && tokenStr != "" {
		return tokenStr
	}
	authHeader := c.GetHeader("Authorization")
	if strings.HasPrefix(authHeader, "Bearer ") {
		return strings.TrimPrefix(authHeader, "Bearer ")
	}
	return ""
}

func ParseToken(secret, tokenStr string) (*Claims, error) {
	claims := &Claims{}
	parsed, err := jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (any, error) {
		return []byte(secret), nil
	})
	if err != nil || !parsed.Valid {
		return nil, jwt.ErrTokenInvalidClaims
	}
	return claims, nil
}

func AuthRequired(gdb *gorm.DB, jwtSecret string, store auth.TokenStore) gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenStr := ExtractToken(c)
		if tokenStr == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "请先登录"})
			return
		}

		claims, err := ParseToken(jwtSecret, tokenStr)
		if err != nil || claims.ID == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "登录状态已失效，请重新登录"})
			return
		}

		// Plan 3: Validate token jti against Redis whitelist
		if store != nil {
			ok, err := store.ValidateToken(c.Request.Context(), claims.ID)
			if err != nil {
				c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": "会话服务暂不可用，请稍后重试"})
				return
			}
			if !ok {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "登录已失效或已在其他位置退出，请重新登录"})
				return
			}
		}

		var user model.User
		if err := gdb.Preload("Roles").First(&user, claims.UserID).Error; err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "账号不存在"})
			return
		}
		if user.Status != "active" {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "账号已被停用"})
			return
		}

		roles := make([]string, 0, len(user.Roles))
		for _, r := range user.Roles {
			roles = append(roles, r.RoleCode)
		}

		c.Set(CtxUserKey, &AuthUser{
			ID:           user.ID,
			Username:     user.Username,
			RealName:     user.RealName,
			DepartmentID: user.DepartmentID,
			Roles:        roles,
		})
		c.Set(CtxJTIKey, claims.ID)
		c.Next()
	}
}

func CurrentUser(c *gin.Context) *AuthUser {
	val, exists := c.Get(CtxUserKey)
	if !exists {
		return nil
	}
	u, _ := val.(*AuthUser)
	return u
}

func RequireRoles(allowed ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := CurrentUser(c)
		if u == nil || !u.HasRole(allowed...) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "无权限执行该操作"})
			return
		}
		c.Next()
	}
}

// ScopeProjects applies row-level visibility rules to any GORM query on the projects table.
func ScopeProjects(gdb *gorm.DB, u *AuthUser) *gorm.DB {
	if u.IsFullAccess() {
		return gdb
	}
	if u.HasRole(domain.RoleLeader) && u.DepartmentID != nil {
		return gdb.Where(
			"projects.department_id = ? OR projects.owner_id = ? OR projects.id IN (SELECT project_id FROM project_members WHERE user_id = ?)",
			*u.DepartmentID, u.ID, u.ID,
		)
	}
	// Sales: only projects where user is owner or member
	return gdb.Where(
		"projects.owner_id = ? OR projects.id IN (SELECT project_id FROM project_members WHERE user_id = ?)",
		u.ID, u.ID,
	)
}

// CanAccessProject checks if the user has read access to a single project.
func CanAccessProject(gdb *gorm.DB, u *AuthUser, project *model.Project) bool {
	if u.IsFullAccess() {
		return true
	}
	if project.OwnerID == u.ID {
		return true
	}
	if u.HasRole(domain.RoleLeader) && u.DepartmentID != nil && project.DepartmentID == *u.DepartmentID {
		return true
	}
	var cnt int64
	gdb.Model(&model.ProjectMember{}).Where("project_id = ? AND user_id = ?", project.ID, u.ID).Count(&cnt)
	return cnt > 0
}

// CanManageProject checks if the user can edit project info, quote, payment accounts.
func CanManageProject(u *AuthUser, project *model.Project) bool {
	if u.HasRole(domain.RoleBoss) {
		return true
	}
	if u.HasRole(domain.RoleLeader) {
		if project.OwnerID == u.ID {
			return true
		}
		if u.DepartmentID != nil && project.DepartmentID == *u.DepartmentID {
			return true
		}
	}
	return false
}

// SanitizeFinancialsForUser hides other members' & leader's commissions from sales-only users.
func SanitizeFinancialsForUser(u *AuthUser, fin *domain.ProjectCalcResult) {
	if !u.IsSalesOnly() {
		return
	}
	filtered := make([]domain.MemberCommissionResult, 0, 1)
	for _, mc := range fin.MemberCommissions {
		if mc.UserID == u.ID {
			filtered = append(filtered, mc)
		}
	}
	fin.MemberCommissions = filtered
	fin.LeaderRate = domain.Zero
	fin.LeaderCommission = domain.Zero
}

func CORS(origin string) gin.HandlerFunc {
	return func(c *gin.Context) {
		reqOrigin := c.GetHeader("Origin")
		if reqOrigin != "" {
			c.Header("Access-Control-Allow-Origin", reqOrigin)
		} else if origin != "" {
			c.Header("Access-Control-Allow-Origin", origin)
		}
		c.Header("Access-Control-Allow-Credentials", "true")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}
