package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/auth"
	"github.com/Jay-L1/ledgerflow/backend/internal/middleware"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/Jay-L1/ledgerflow/backend/internal/service"
	"github.com/Jay-L1/ledgerflow/backend/internal/storage"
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

	ttl := time.Duration(s.Cfg.TokenTTLHours) * time.Hour
	if ttl <= 0 {
		ttl = 7 * 24 * time.Hour
	}

	tok, jti, err := middleware.GenerateToken(s.Cfg.JWTSecret, user.ID, ttl)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成登录凭证失败"})
		return
	}

	if s.Tokens != nil {
		meta := auth.TokenMeta{
			UserID:  user.ID,
			IP:      c.ClientIP(),
			UA:      c.Request.UserAgent(),
			LoginAt: time.Now().Format(time.RFC3339),
		}
		if err := s.Tokens.SaveToken(c.Request.Context(), user.ID, jti, meta, ttl); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "写入会话白名单失败，请检查 Redis 连接"})
			return
		}
	}

	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(middleware.CookieName, tok, int(ttl.Seconds()), "/", "", s.Cfg.Env == "production", true)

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
	if s.Tokens != nil {
		if tokenStr := middleware.ExtractToken(c); tokenStr != "" {
			if claims, err := middleware.ParseToken(s.Cfg.JWTSecret, tokenStr); err == nil && claims.ID != "" {
				_ = s.Tokens.RevokeToken(c.Request.Context(), claims.UserID, claims.ID)
			}
		}
	}
	c.SetSameSite(http.SameSiteLaxMode)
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

	// Plan 3: Revoke all active tokens for this user immediately across all devices
	if s.Tokens != nil {
		_ = s.Tokens.RevokeAllUserTokens(c.Request.Context(), user.ID)
	}
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(middleware.CookieName, "", -1, "/", "", s.Cfg.Env == "production", true)
	service.WriteAudit(s.DB, user.ID, "auth", "change_password", "user", user.ID, gin.H{"revoked_all_sessions": true}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true, "relogin_required": true})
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

func (s *Server) ossSignTTL() time.Duration {
	if s.Cfg != nil && s.Cfg.OSSSignTTLSeconds > 0 {
		return time.Duration(s.Cfg.OSSSignTTLSeconds) * time.Second
	}
	return 15 * time.Minute
}

// hydrateAttachmentJSON replaces stored attachment URLs with freshly signed Aliyun OSS URLs
// so the frontend always displays direct OSS links and never hits expired signatures or local proxy paths.
func (s *Server) hydrateAttachmentJSON(ctx context.Context, raw string) string {
	if s.Storage == nil || raw == "" || raw == "[]" {
		return raw
	}
	var items []map[string]any
	if err := json.Unmarshal([]byte(raw), &items); err != nil || len(items) == 0 {
		return raw
	}
	uuids := make([]string, 0, len(items))
	for _, it := range items {
		if id, ok := it["uuid"].(string); ok && id != "" {
			uuids = append(uuids, id)
		}
	}
	if len(uuids) == 0 {
		return raw
	}
	var atts []model.Attachment
	s.DB.Where("uuid IN ?", uuids).Find(&atts)
	attMap := make(map[string]model.Attachment, len(atts))
	for _, a := range atts {
		attMap[a.UUID] = a
	}
	ttl := s.ossSignTTL()
	changed := false
	for _, it := range items {
		id, _ := it["uuid"].(string)
		att, ok := attMap[id]
		if !ok {
			continue
		}
		if signed, err := s.Storage.SignURL(ctx, att.StoredPath, att.OriginalName, false, ttl); err == nil && signed != "" {
			it["url"] = signed
			it["object_key"] = att.StoredPath
			changed = true
		}
		if dlSigned, err := s.Storage.SignURL(ctx, att.StoredPath, att.OriginalName, true, ttl); err == nil && dlSigned != "" {
			it["download_url"] = dlSigned
			changed = true
		}
	}
	if !changed {
		return raw
	}
	b, err := json.Marshal(items)
	if err != nil {
		return raw
	}
	return string(b)
}

func (s *Server) UploadFile(c *gin.Context) {
	u := middleware.CurrentUser(c)
	if s.Storage == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": storage.ErrStorageNotConfigured.Error()})
		return
	}

	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请选择需要上传的文件"})
		return
	}
	if file.Size > 20*1024*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "单个文件不能超过 20MB"})
		return
	}

	src, err := file.Open()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "读取上传文件失败"})
		return
	}
	defer src.Close()

	id := uuid.NewString()
	ext := strings.ToLower(filepath.Ext(file.Filename))
	objectKey := fmt.Sprintf("%s%s/%s%s", s.Cfg.OSSPrefix, time.Now().Format("2006/01"), id, ext)
	mimeType := file.Header.Get("Content-Type")
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}

	// Stream directly to Aliyun OSS without touching local disk
	if err := s.Storage.Upload(c.Request.Context(), objectKey, src, mimeType); err != nil {
		if errors.Is(err, storage.ErrStorageNotConfigured) {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "上传至阿里云 OSS 失败: " + err.Error()})
		return
	}

	att := model.Attachment{
		UUID:         id,
		OriginalName: file.Filename,
		StoredPath:   objectKey,
		MimeType:     mimeType,
		SizeBytes:    file.Size,
		UploadedBy:   u.ID,
	}
	if err := s.DB.Create(&att).Error; err != nil {
		_ = s.Storage.Delete(c.Request.Context(), objectKey)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "记录附件失败"})
		return
	}

	ttl := s.ossSignTTL()
	ossURL, signErr := s.Storage.SignURL(c.Request.Context(), att.StoredPath, att.OriginalName, false, ttl)
	if signErr != nil || ossURL == "" {
		ossURL = fmt.Sprintf("/api/files/%s", att.UUID)
	}
	downloadURL, dlErr := s.Storage.SignURL(c.Request.Context(), att.StoredPath, att.OriginalName, true, ttl)
	if dlErr != nil || downloadURL == "" {
		downloadURL = fmt.Sprintf("/api/files/%s?download=1", att.UUID)
	}

	c.JSON(http.StatusOK, gin.H{
		"uuid":          att.UUID,
		"original_name": att.OriginalName,
		"mime_type":     att.MimeType,
		"size_bytes":    att.SizeBytes,
		"object_key":    att.StoredPath,
		"url":           ossURL,
		"download_url":  downloadURL,
	})
}

func (s *Server) DownloadFile(c *gin.Context) {
	if s.Storage == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": storage.ErrStorageNotConfigured.Error()})
		return
	}
	var att model.Attachment
	if err := s.DB.Where("uuid = ?", c.Param("uuid")).First(&att).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "文件不存在"})
		return
	}
	forceDownload := c.Query("download") == "1"
	ttl := time.Duration(s.Cfg.OSSSignTTLSeconds) * time.Second
	if ttl <= 0 {
		ttl = 15 * time.Minute
	}
	signedURL, err := s.Storage.SignURL(c.Request.Context(), att.StoredPath, att.OriginalName, forceDownload, ttl)
	if err != nil {
		if errors.Is(err, storage.ErrStorageNotConfigured) {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成 OSS 签名访问链接失败"})
		return
	}
	if c.Query("mode") == "json" {
		c.JSON(http.StatusOK, gin.H{
			"url":           signedURL,
			"original_name": att.OriginalName,
			"mime_type":     att.MimeType,
			"size_bytes":    att.SizeBytes,
		})
		return
	}
	c.Redirect(http.StatusFound, signedURL)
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
	s.DB.Preload("Roles").Preload("Department").Where("status = ?", "active").Order("id ASC").Find(&users)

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
			"department":    u.Department,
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
