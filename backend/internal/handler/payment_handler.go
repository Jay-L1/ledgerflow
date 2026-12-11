package handler

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/middleware"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/Jay-L1/ledgerflow/backend/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

type PaymentListItem struct {
	model.PaymentRequest
	ProjectQuote    decimal.Decimal `json:"project_quote"`
	ProjectPaidCost decimal.Decimal `json:"project_paid_cost"`
}

func (s *Server) ListPayments(c *gin.Context) {
	u := middleware.CurrentUser(c)
	// Restrict to projects visible to user
	var allowedProjIDs []uint
	middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).Pluck("projects.id", &allowedProjIDs)

	q := s.DB.Model(&model.PaymentRequest{}).
		Preload("Project.Customer").
		Preload("PaymentAccount").
		Preload("Applicant").
		Preload("ApprovalLogs.Operator")

	if !u.IsFullAccess() {
		if len(allowedProjIDs) == 0 {
			c.JSON(http.StatusOK, gin.H{"items": []PaymentListItem{}, "counts": gin.H{}})
			return
		}
		q = q.Where("project_id IN ?", allowedProjIDs)
	}

	if st := c.Query("status"); st != "" && st != "all" {
		q = q.Where("status = ?", st)
	}
	if pid := c.Query("project_id"); pid != "" {
		q = q.Where("project_id = ?", pid)
	}
	if kw := strings.TrimSpace(c.Query("q")); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("request_no LIKE ? OR purpose LIKE ? OR supplier_name_snapshot LIKE ?", like, like, like)
	}
	if c.Query("mine") == "1" {
		q = q.Where("applicant_id = ?", u.ID)
	}

	var list []model.PaymentRequest
	if err := q.Order("id DESC").Find(&list).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "查询付款申请失败"})
		return
	}
	ctx := c.Request.Context()
	for i := range list {
		list[i].ApplyAttachmentsJSON = s.hydrateAttachmentJSON(ctx, list[i].ApplyAttachmentsJSON)
		list[i].VoucherAttachmentsJSON = s.hydrateAttachmentJSON(ctx, list[i].VoucherAttachmentsJSON)
	}

	// Calculate status counts within user's scope
	counts := map[string]int64{
		"draft": 0, "pending_review": 0, "pending_payment": 0, "paid": 0, "void": 0,
	}
	type stCount struct {
		Status string
		Cnt    int64
	}
	var stCounts []stCount
	cq := s.DB.Model(&model.PaymentRequest{}).Select("status, count(*) as cnt").Group("status")
	if !u.IsFullAccess() {
		cq = cq.Where("project_id IN ?", allowedProjIDs)
	}
	cq.Scan(&stCounts)
	for _, sc := range stCounts {
		counts[sc.Status] = sc.Cnt
	}

	// Precompute project paid costs for budget safety bar
	projPaid := make(map[uint]decimal.Decimal)
	type paidAgg struct {
		ProjectID uint
		Total     decimal.Decimal
	}
	var aggs []paidAgg
	s.DB.Model(&model.PaymentRequest{}).
		Select("project_id, COALESCE(SUM(amount), 0) as total").
		Where("status = ?", domain.PaymentStatusPaid).
		Group("project_id").Scan(&aggs)
	for _, a := range aggs {
		projPaid[a.ProjectID] = a.Total
	}

	items := make([]PaymentListItem, 0, len(list))
	for _, p := range list {
		quote := domain.Zero
		if p.Project != nil {
			quote = p.Project.CurrentQuote
		}
		items = append(items, PaymentListItem{
			PaymentRequest:  p,
			ProjectQuote:    quote,
			ProjectPaidCost: projPaid[p.ProjectID],
		})
	}

	c.JSON(http.StatusOK, gin.H{"items": items, "counts": counts})
}

func (s *Server) CreatePayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		ProjectID            uint   `json:"project_id" binding:"required"`
		PaymentAccountID     uint   `json:"payment_account_id" binding:"required"`
		Purpose              string `json:"purpose" binding:"required"`
		Amount               string `json:"amount" binding:"required"`
		Remark               string `json:"remark"`
		ApplyAttachmentsJSON string `json:"apply_attachments_json"`
		DocLinksJSON         string `json:"doc_links_json"`
		SubmitImmediately    bool   `json:"submit_immediately"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请完整填写项目、付款方式、用途和金额"})
		return
	}

	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil || amt.LessThanOrEqual(domain.Zero) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "付款金额必须大于 0"})
		return
	}
	amt = domain.RoundMoney(amt)

	var proj model.Project
	if err := s.DB.First(&proj, req.ProjectID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "所属项目不存在"})
		return
	}
	if !middleware.CanAccessProject(s.DB, u, &proj) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权为该项目发起付款申请"})
		return
	}
	if proj.Status != domain.ProjectStatusActive {
		c.JSON(http.StatusBadRequest, gin.H{"error": "仅执行中的项目允许发起付款申请"})
		return
	}

	var acc model.ProjectPaymentAccount
	if err := s.DB.Preload("Channel").Where("id = ? AND project_id = ? AND status = ?", req.PaymentAccountID, proj.ID, "active").First(&acc).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "所选项目付款账户不存在或已停用"})
		return
	}
	if acc.Channel == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "付款渠道配置异常"})
		return
	}

	fee := domain.RoundMoney(amt.Mul(acc.Channel.FeeRate))
	status := domain.PaymentStatusDraft
	var submittedAt *time.Time
	if req.SubmitImmediately {
		status = domain.PaymentStatusPendingReview
		now := time.Now()
		submittedAt = &now
	}

	var pay model.PaymentRequest
	err = s.DB.Transaction(func(tx *gorm.DB) error {
		var seq int64
		tx.Model(&model.PaymentRequest{}).Count(&seq)
		reqNo := fmt.Sprintf("PAY-%s-%04d", time.Now().Format("20060102"), seq+1)
		// ensure uniqueness on concurrent creates
		for {
			var cnt int64
			tx.Model(&model.PaymentRequest{}).Where("request_no = ?", reqNo).Count(&cnt)
			if cnt == 0 {
				break
			}
			seq++
			reqNo = fmt.Sprintf("PAY-%s-%04d", time.Now().Format("20060102"), seq+1)
		}

		pay = model.PaymentRequest{
			RequestNo:              reqNo,
			ProjectID:              proj.ID,
			PaymentAccountID:       acc.ID,
			SupplierNameSnapshot:   acc.SupplierName,
			AccountInfoSnapshot:    acc.AccountInfo,
			ChannelID:              acc.ChannelID,
			ChannelNameSnapshot:    acc.Channel.Name,
			ChannelFeeRateSnapshot: acc.Channel.FeeRate,
			Purpose:                strings.TrimSpace(req.Purpose),
			Amount:                 amt,
			FlexFeeAmount:          fee,
			Remark:                 strings.TrimSpace(req.Remark),
			ApplyAttachmentsJSON:   defaultJSON(req.ApplyAttachmentsJSON),
			DocLinksJSON:           defaultJSON(req.DocLinksJSON),
			Status:                 status,
			ApplicantID:            u.ID,
			SubmittedAt:            submittedAt,
			VoucherAttachmentsJSON: "[]",
		}
		if err := tx.Create(&pay).Error; err != nil {
			return err
		}
		if req.SubmitImmediately {
			return tx.Create(&model.PaymentApprovalLog{
				PaymentRequestID: pay.ID,
				Action:           "submit",
				OperatorID:       u.ID,
				Comment:          "提交付款申请",
			}).Error
		}
		return nil
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "创建付款申请失败"})
		return
	}

	if req.SubmitImmediately {
		msg := fmt.Sprintf("%s 为项目「%s」提交了 ¥%s 的付款申请（%s），请审核。", u.RealName, proj.Name, amt.StringFixed(2), acc.Channel.Name)
		service.NotifyRoles(s.DB, []string{domain.RoleFinance}, "新付款申请待审核", msg, "/payments")
		service.DispatchWebhook(s.DB, "payment_submitted", "新付款申请待审核", msg)
	}
	service.WriteAudit(s.DB, u.ID, "payment", "create", "payment_request", pay.ID, gin.H{
		"request_no": pay.RequestNo, "amount": pay.Amount, "status": pay.Status,
	}, c.ClientIP())

	s.DB.Preload("Project.Customer").Preload("Applicant").Preload("ApprovalLogs.Operator").First(&pay, pay.ID)
	c.JSON(http.StatusCreated, gin.H{"payment": pay})
}

func (s *Server) UpdatePayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var pay model.PaymentRequest
	if err := s.DB.First(&pay, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "付款申请不存在"})
		return
	}
	if pay.Status != domain.PaymentStatusDraft {
		c.JSON(http.StatusBadRequest, gin.H{"error": "仅待提交状态的申请允许修改"})
		return
	}
	if pay.ApplicantID != u.ID && !u.HasRole(domain.RoleLeader, domain.RoleBoss) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权修改该付款申请"})
		return
	}

	var req struct {
		PaymentAccountID     uint   `json:"payment_account_id"`
		Purpose              string `json:"purpose"`
		Amount               string `json:"amount"`
		Remark               string `json:"remark"`
		ApplyAttachmentsJSON string `json:"apply_attachments_json"`
		DocLinksJSON         string `json:"doc_links_json"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数格式错误"})
		return
	}

	updates := map[string]any{}
	amt := pay.Amount
	if strings.TrimSpace(req.Amount) != "" {
		parsed, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
		if err != nil || parsed.LessThanOrEqual(domain.Zero) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "金额必须大于 0"})
			return
		}
		amt = domain.RoundMoney(parsed)
		updates["amount"] = amt
	}
	feeRate := pay.ChannelFeeRateSnapshot
	if req.PaymentAccountID > 0 {
		var acc model.ProjectPaymentAccount
		if err := s.DB.Preload("Channel").Where("id = ? AND project_id = ? AND status = ?", req.PaymentAccountID, pay.ProjectID, "active").First(&acc).Error; err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "所选付款账户无效"})
			return
		}
		updates["payment_account_id"] = acc.ID
		updates["supplier_name_snapshot"] = acc.SupplierName
		updates["account_info_snapshot"] = acc.AccountInfo
		updates["channel_id"] = acc.ChannelID
		updates["channel_name_snapshot"] = acc.Channel.Name
		updates["channel_fee_rate_snapshot"] = acc.Channel.FeeRate
		feeRate = acc.Channel.FeeRate
	}
	updates["flex_fee_amount"] = domain.RoundMoney(amt.Mul(feeRate))
	if strings.TrimSpace(req.Purpose) != "" {
		updates["purpose"] = strings.TrimSpace(req.Purpose)
	}
	if req.Remark != "" {
		updates["remark"] = strings.TrimSpace(req.Remark)
	}
	if req.ApplyAttachmentsJSON != "" {
		updates["apply_attachments_json"] = req.ApplyAttachmentsJSON
	}
	if req.DocLinksJSON != "" {
		updates["doc_links_json"] = req.DocLinksJSON
	}

	s.DB.Model(&pay).Updates(updates)
	s.DB.Preload("Project.Customer").Preload("Applicant").Preload("ApprovalLogs.Operator").First(&pay, pay.ID)
	c.JSON(http.StatusOK, gin.H{"payment": pay})
}

func (s *Server) SubmitPayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var pay model.PaymentRequest
	var proj model.Project
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&pay, c.Param("id")).Error; err != nil {
			return errors.New("付款申请不存在")
		}
		if pay.Status != domain.PaymentStatusDraft {
			return errors.New("当前状态不可提交审核")
		}
		if err := tx.First(&proj, pay.ProjectID).Error; err != nil {
			return errors.New("所属项目不存在")
		}
		if proj.Status != domain.ProjectStatusActive {
			return errors.New("所属项目已非执行中，无法提交付款申请")
		}
		if pay.ApplicantID != u.ID && !middleware.CanManageProject(u, &proj) {
			return errors.New("无权提交该申请")
		}
		now := time.Now()
		res := tx.Model(&model.PaymentRequest{}).
			Where("id = ? AND status = ?", pay.ID, domain.PaymentStatusDraft).
			Updates(map[string]any{"status": domain.PaymentStatusPendingReview, "submitted_at": now, "reject_reason": ""})
		if res.RowsAffected == 0 {
			return errors.New("状态已变更，请刷新重试")
		}
		return tx.Create(&model.PaymentApprovalLog{
			PaymentRequestID: pay.ID, Action: "submit", OperatorID: u.ID, Comment: "提交财务审核",
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	msg := fmt.Sprintf("%s 提交了单据 %s（项目「%s」，¥%s），请审核。", u.RealName, pay.RequestNo, proj.Name, pay.Amount.StringFixed(2))
	service.NotifyRoles(s.DB, []string{domain.RoleFinance}, "付款申请待审核", msg, "/payments")
	service.DispatchWebhook(s.DB, "payment_submitted", "付款申请待审核", msg)
	service.WriteAudit(s.DB, u.ID, "payment", "submit", "payment_request", pay.ID, gin.H{"request_no": pay.RequestNo}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) WithdrawPayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var pay model.PaymentRequest
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&pay, c.Param("id")).Error; err != nil {
			return errors.New("付款申请不存在")
		}
		if pay.ApplicantID != u.ID && !u.HasRole(domain.RoleBoss) {
			return errors.New("仅申请人本人可撤回")
		}
		res := tx.Model(&model.PaymentRequest{}).
			Where("id = ? AND status = ?", pay.ID, domain.PaymentStatusPendingReview).
			Update("status", domain.PaymentStatusDraft)
		if res.RowsAffected == 0 {
			return errors.New("仅待审核状态允许撤回")
		}
		return tx.Create(&model.PaymentApprovalLog{
			PaymentRequestID: pay.ID, Action: "withdraw", OperatorID: u.ID, Comment: "申请人主动撤回",
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	service.WriteAudit(s.DB, u.ID, "payment", "withdraw", "payment_request", pay.ID, gin.H{"request_no": pay.RequestNo}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ApprovePayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Comment string `json:"comment"`
	}
	_ = c.ShouldBindJSON(&req)

	var pay model.PaymentRequest
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&pay, c.Param("id")).Error; err != nil {
			return errors.New("付款申请不存在")
		}
		res := tx.Model(&model.PaymentRequest{}).
			Where("id = ? AND status = ?", pay.ID, domain.PaymentStatusPendingReview).
			Update("status", domain.PaymentStatusPendingPayment)
		if res.RowsAffected == 0 {
			return errors.New("仅待审核状态的单据允许通过")
		}
		comment := strings.TrimSpace(req.Comment)
		if comment == "" {
			comment = "财务审核通过，进入待付款"
		}
		return tx.Create(&model.PaymentApprovalLog{
			PaymentRequestID: pay.ID, Action: "approve", OperatorID: u.ID, Comment: comment,
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	service.NotifyUsers(s.DB, []uint{pay.ApplicantID}, "付款申请已通过审核",
		fmt.Sprintf("单据 %s（¥%s）已通过财务审核，进入待付款队列。", pay.RequestNo, pay.Amount.StringFixed(2)), "/payments")
	service.WriteAudit(s.DB, u.ID, "payment", "approve", "payment_request", pay.ID, gin.H{"comment": req.Comment}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) RejectPayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Reason string `json:"reason" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Reason) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "驳回时必须填写拒绝理由"})
		return
	}

	var pay model.PaymentRequest
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&pay, c.Param("id")).Error; err != nil {
			return errors.New("付款申请不存在")
		}
		res := tx.Model(&model.PaymentRequest{}).
			Where("id = ? AND status = ?", pay.ID, domain.PaymentStatusPendingReview).
			Updates(map[string]any{
				"status":        domain.PaymentStatusDraft,
				"reject_reason": strings.TrimSpace(req.Reason),
			})
		if res.RowsAffected == 0 {
			return errors.New("仅待审核状态的单据允许驳回")
		}
		return tx.Create(&model.PaymentApprovalLog{
			PaymentRequestID: pay.ID, Action: "reject", OperatorID: u.ID, Comment: strings.TrimSpace(req.Reason),
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	msg := fmt.Sprintf("单据 %s（¥%s）已被驳回，原因：%s。可修改后重新提交。", pay.RequestNo, pay.Amount.StringFixed(2), req.Reason)
	service.NotifyUsers(s.DB, []uint{pay.ApplicantID}, "付款申请被驳回", msg, "/payments")
	service.DispatchWebhook(s.DB, "payment_rejected", "付款申请被驳回", msg)
	service.WriteAudit(s.DB, u.ID, "payment", "reject", "payment_request", pay.ID, gin.H{"reason": req.Reason}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) MarkPaymentPaid(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		PaidDate               string `json:"paid_date" binding:"required"`
		VoucherAttachmentsJSON string `json:"voucher_attachments_json" binding:"required"`
		PayRemark              string `json:"pay_remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写实际付款日期并上传付款凭证"})
		return
	}
	if strings.TrimSpace(req.VoucherAttachmentsJSON) == "" || strings.TrimSpace(req.VoucherAttachmentsJSON) == "[]" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "登记已付款必须上传付款凭证（截图或回单文件）"})
		return
	}
	paidDate, err := time.ParseInLocation("2006-01-02", req.PaidDate, time.Local)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "实际付款日期格式应为 YYYY-MM-DD"})
		return
	}

	var pay model.PaymentRequest
	var proj model.Project
	err = s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&pay, c.Param("id")).Error; err != nil {
			return errors.New("付款申请不存在")
		}
		if err := tx.First(&proj, pay.ProjectID).Error; err != nil {
			return errors.New("所属项目不存在")
		}
		if proj.Status == domain.ProjectStatusCompleted {
			return errors.New("所属项目已完结锁定，无法登记付款")
		}
		// Refresh channel fee rate snapshot from live channel at payment time if channel still exists
		var ch model.PaymentChannel
		feeRate := pay.ChannelFeeRateSnapshot
		if err := tx.First(&ch, pay.ChannelID).Error; err == nil {
			feeRate = ch.FeeRate
		}
		flexFee := domain.RoundMoney(pay.Amount.Mul(feeRate))

		res := tx.Model(&model.PaymentRequest{}).
			Where("id = ? AND status = ?", pay.ID, domain.PaymentStatusPendingPayment).
			Updates(map[string]any{
				"status":                    domain.PaymentStatusPaid,
				"paid_date":                 paidDate,
				"paid_by":                   u.ID,
				"voucher_attachments_json":  req.VoucherAttachmentsJSON,
				"pay_remark":                strings.TrimSpace(req.PayRemark),
				"channel_fee_rate_snapshot": feeRate,
				"flex_fee_amount":           flexFee,
			})
		if res.RowsAffected == 0 {
			return errors.New("仅待付款状态的单据可登记已付款")
		}
		return tx.Create(&model.PaymentApprovalLog{
			PaymentRequestID: pay.ID, Action: "mark_paid", OperatorID: u.ID,
			Comment: fmt.Sprintf("确认已付款（实付日期 %s）%s", req.PaidDate, req.PayRemark),
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	msg := fmt.Sprintf("单据 %s（项目「%s」，¥%s）已完成打款并正式计入项目成本。", pay.RequestNo, proj.Name, pay.Amount.StringFixed(2))
	service.NotifyUsers(s.DB, []uint{pay.ApplicantID, proj.OwnerID}, "付款已完成打款", msg, fmt.Sprintf("/projects/%d", proj.ID))
	service.DispatchWebhook(s.DB, "payment_paid", "付款已完成打款", msg)
	service.WriteAudit(s.DB, u.ID, "payment", "mark_paid", "payment_request", pay.ID, gin.H{
		"paid_date": req.PaidDate, "amount": pay.Amount,
	}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) VoidPayment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&req)

	var pay model.PaymentRequest
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&pay, c.Param("id")).Error; err != nil {
			return errors.New("付款申请不存在")
		}
		if pay.Status == domain.PaymentStatusDraft {
			if pay.ApplicantID != u.ID && !u.HasRole(domain.RoleBoss, domain.RoleLeader) {
				return errors.New("无权作废该草稿")
			}
		} else if pay.Status == domain.PaymentStatusPendingPayment {
			if !u.HasRole(domain.RoleFinance, domain.RoleBoss) {
				return errors.New("待付款单据仅财务或老板可作废")
			}
		} else {
			return errors.New("仅待提交或待付款单据可作废")
		}
		tx.Model(&pay).Update("status", domain.PaymentStatusVoid)
		return tx.Create(&model.PaymentApprovalLog{
			PaymentRequestID: pay.ID, Action: "void", OperatorID: u.ID, Comment: strings.TrimSpace(req.Reason),
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	service.WriteAudit(s.DB, u.ID, "payment", "void", "payment_request", pay.ID, gin.H{"reason": req.Reason}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
