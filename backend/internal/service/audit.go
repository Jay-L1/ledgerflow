package service

import (
	"bytes"
	"encoding/json"
	"net/http"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"gorm.io/gorm"
)

func WriteAudit(gdb *gorm.DB, operatorID uint, module, action, targetType string, targetID uint, detail any, ip string) {
	b, _ := json.Marshal(detail)
	_ = gdb.Create(&model.AuditLog{
		OperatorID: operatorID,
		Module:     module,
		Action:     action,
		TargetType: targetType,
		TargetID:   targetID,
		DetailJSON: string(b),
		IP:         ip,
	}).Error
}

func NotifyUsers(gdb *gorm.DB, userIDs []uint, title, content, linkPath string) {
	seen := make(map[uint]bool)
	for _, uid := range userIDs {
		if uid == 0 || seen[uid] {
			continue
		}
		seen[uid] = true
		_ = gdb.Create(&model.Notification{
			UserID:   uid,
			Title:    title,
			Content:  content,
			LinkPath: linkPath,
		}).Error
	}
}

func NotifyRoles(gdb *gorm.DB, roles []string, title, content, linkPath string) {
	var userIDs []uint
	gdb.Model(&model.UserRole{}).Where("role_code IN ?", roles).Distinct().Pluck("user_id", &userIDs)
	NotifyUsers(gdb, userIDs, title, content, linkPath)
}

func DispatchWebhook(gdb *gorm.DB, event, title, content string) {
	var hooks []model.WebhookConfig
	gdb.Where("is_enabled = ?", true).Find(&hooks)
	for _, h := range hooks {
		var events []string
		_ = json.Unmarshal([]byte(h.EventsJSON), &events)
		matched := len(events) == 0
		for _, e := range events {
			if e == event {
				matched = true
				break
			}
		}
		if !matched || h.WebhookURL == "" {
			continue
		}
		go sendWebhookPayload(h.Provider, h.WebhookURL, title, content)
	}
}

func SendTestWebhook(provider, url string) error {
	return sendWebhookPayload(provider, url, "LedgerFlow 测试通知", "这是一条来自 LedgerFlow 成本与利润管理系统的 Webhook 连通性测试消息。")
}

func sendWebhookPayload(provider, url, title, content string) error {
	var payload any
	if provider == "wecom" {
		payload = map[string]any{
			"msgtype": "text",
			"text":    map[string]string{"content": title + "\n" + content},
		}
	} else {
		payload = map[string]any{
			"msg_type": "text",
			"content":  map[string]string{"text": title + "\n" + content},
		}
	}
	b, _ := json.Marshal(payload)
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Post(url, "application/json", bytes.NewReader(b))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return nil
}
