package handler

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/Jay-L1/ledgerflow/backend/internal/middleware"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/Jay-L1/ledgerflow/backend/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

type loginReq struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

func (s *Server) Login(c *gin.Context) {
	var req loginReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请输入用户名和密码"})
		return
	}

	var user model.User
	if err := s.DB.Preload("Roles").Preload("Department").Where("username = ?", strings.TrimSpace(req.Username)).First(&user).Error; err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "用户名或密码错误"})
		return
	}
	if user.Status != "active" {
		c.JSON(http.StatusForbidden, gin.H{"error": "该账号已停用，请联系管理员"})
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "用户名或密码错误"})
		return
	}

	tok, err := middleware.GenerateToken(s.Cfg.JWTSecret, user.ID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成登录凭证失败"})
		return
	}

	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(middleware.CookieName, tok, 7*24*3600, "/", "", s.Cfg.Env == "production", true)

	roles := make([]string, 0, len(user.Roles))
	for _, r := range user.Roles {
		roles = append(roles, r.RoleCode)
	}

	service.WriteAudit(s.DB, user.ID, "auth", "login", "user", user.ID, gin.H{"username": user.Username}, c.ClientIP())

	c.JSON(http.StatusOK, gin.H{
		"user": gin.H{
			"id":                     user.ID,
			"username":               user.Username,
			"real_name":              user.RealName,
			"department_id":          user.DepartmentID,
			"department":             user.Department,
			"roles":                  roles,
			"member_commission_rate": user.MemberCommissionRate,
			"leader_commission_rate": user.LeaderCommissionRate,
		},
	})
}

func (s *Server) Logout(c *gin.Context) {
	c.SetCookie(middleware.CookieName, "", -1, "/", "", s.Cfg.Env == "production", true)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) Me(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var user model.User
	if err := s.DB.Preload("Roles").Preload("Department").First(&user, u.ID).Error; err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "用户不存在"})
		return
	}
	roles := make([]string, 0, len(user.Roles))
	for _, r := range user.Roles {
		roles = append(roles, r.RoleCode)
	}
	var unread int64
	s.DB.Model(&model.Notification{}).Where("user_id = ? AND is_read = ?", u.ID, false).Count(&unread)

	c.JSON(http.StatusOK, gin.H{
		"user": gin.H{
			"id":                     user.ID,
			"username":               user.Username,
			"real_name":              user.RealName,
			"department_id":          user.DepartmentID,
			"department":             user.Department,
			"roles":                  roles,
			"member_commission_rate": user.MemberCommissionRate,
			"leader_commission_rate": user.LeaderCommissionRate,
		},
		"unread_notifications": unread,
	})
}

func (s *Server) ChangePassword(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		OldPassword string `json:"old_password" binding:"required"`
		NewPassword string `json:"new_password" binding:"required,min=6"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请提供原密码及不少于 6 位的新密码"})
		return
	}
	var user model.User
	if err := s.DB.First(&user, u.ID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "用户不存在"})
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.OldPassword)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "原密码不正确"})
		return
	}
	hash, _ := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	s.DB.Model(&user).Update("password_hash", string(hash))
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListNotifications(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var list []model.Notification
	s.DB.Where("user_id = ?", u.ID).Order("id DESC").Limit(50).Find(&list)
	var unread int64
	s.DB.Model(&model.Notification{}).Where("user_id = ? AND is_read = ?", u.ID, false).Count(&unread)
	c.JSON(http.StatusOK, gin.H{"items": list, "unread": unread})
}

func (s *Server) MarkNotificationRead(c *gin.Context) {
	u := middleware.CurrentUser(c)
	s.DB.Model(&model.Notification{}).Where("id = ? AND user_id = ?", c.Param("id"), u.ID).Update("is_read", true)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) MarkAllNotificationsRead(c *gin.Context) {
	u := middleware.CurrentUser(c)
	s.DB.Model(&model.Notification{}).Where("user_id = ? AND is_read = ?", u.ID, false).Update("is_read", true)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) UploadFile(c *gin.Context) {
	u := middleware.CurrentUser(c)
	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请选择需要上传的文件"})
		return
	}
	if file.Size > 20*1024*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "单个文件不能超过 20MB"})
		return
	}

	id := uuid.NewString()
	ext := filepath.Ext(file.Filename)
	storedName := id + ext
	dst := filepath.Join(s.Cfg.UploadDir, storedName)
	if err := os.MkdirAll(s.Cfg.UploadDir, 0o755); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "创建存储目录失败"})
		return
	}
	if err := c.SaveUploadedFile(file, dst); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "保存文件失败"})
		return
	}

	att := model.Attachment{
		UUID:         id,
		OriginalName: file.Filename,
		StoredPath:   dst,
		MimeType:     file.Header.Get("Content-Type"),
		SizeBytes:    file.Size,
		UploadedBy:   u.ID,
	}
	if err := s.DB.Create(&att).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "记录附件失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"uuid":          att.UUID,
		"original_name": att.OriginalName,
		"mime_type":     att.MimeType,
		"size_bytes":    att.SizeBytes,
		"url":           fmt.Sprintf("/api/files/%s", att.UUID),
	})
}

func (s *Server) DownloadFile(c *gin.Context) {
	var att model.Attachment
	if err := s.DB.Where("uuid = ?", c.Param("uuid")).First(&att).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "文件不存在"})
		return
	}
	if _, err := os.Stat(att.StoredPath); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "物理文件已丢失"})
		return
	}
	if c.Query("download") == "1" {
		c.FileAttachment(att.StoredPath, att.OriginalName)
		return
	}
	c.File(att.StoredPath)
}

func (s *Server) GetMetaOptions(c *gin.Context) {
	var depts []model.Department
	var channels []model.PaymentChannel
	var methods []model.ReceiptMethod
	var taxRules []model.TaxRule
	var customers []model.Customer
	var suppliers []model.Supplier
	var users []model.User

	s.DB.Where("status = ?", "active").Order("id ASC").Find(&depts)
	s.DB.Where("status = ?", "active").Order("sort_order ASC, id ASC").Find(&channels)
	s.DB.Where("status = ?", "active").Order("sort_order ASC, id ASC").Find(&methods)
	s.DB.Order("sort_order ASC, id ASC").Find(&taxRules)
	s.DB.Where("status = ?", "active").Order("id DESC").Find(&customers)
	s.DB.Preload("DefaultChannel").Where("status = ?", "active").Order("id DESC").Find(&suppliers)
	s.DB.Preload("Roles").Where("status = ?", "active").Order("id ASC").Find(&users)

	safeUsers := make([]gin.H, 0, len(users))
	for _, u := range users {
		roles := make([]string, 0, len(u.Roles))
		for _, r := range u.Roles {
			roles = append(roles, r.RoleCode)
		}
		safeUsers = append(safeUsers, gin.H{
			"id":            u.ID,
			"username":      u.Username,
			"real_name":     u.RealName,
			"department_id": u.DepartmentID,
			"roles":         roles,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"departments":     depts,
		"channels":        channels,
		"receipt_methods": methods,
		"tax_rules":       taxRules,
		"customers":       customers,
		"suppliers":       suppliers,
		"users":           safeUsers,
	})
}
