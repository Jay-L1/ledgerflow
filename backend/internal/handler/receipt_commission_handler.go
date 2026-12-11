package handler

import (
	"encoding/json"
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

// ==================== Receipts ====================

func (s *Server) ListReceipts(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var allowedProjIDs []uint
	middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).Pluck("projects.id", &allowedProjIDs)

	q := s.DB.Model(&model.ProjectReceipt{}).Preload("Project.Customer").Preload("Operator")
	if !u.IsFullAccess() {
		if len(allowedProjIDs) == 0 {
			c.JSON(http.StatusOK, gin.H{"items": []model.ProjectReceipt{}, "total": "0.00"})
			return
		}
		q = q.Where("project_id IN ?", allowedProjIDs)
	}
	if pid := c.Query("project_id"); pid != "" {
		q = q.Where("project_id = ?", pid)
	}
	if method := c.Query("method"); method != "" && method != "all" {
		q = q.Where("receipt_method = ?", method)
	}

	var list []model.ProjectReceipt
	q.Order("received_at DESC, id DESC").Find(&list)
	ctx := c.Request.Context()
	total := domain.Zero
	for i := range list {
		list[i].VoucherAttachmentsJSON = s.hydrateAttachmentJSON(ctx, list[i].VoucherAttachmentsJSON)
		total = total.Add(list[i].Amount)
	}
	c.JSON(http.StatusOK, gin.H{"items": list, "total": domain.RoundMoney(total)})
}

func (s *Server) CreateReceipt(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		ProjectID              uint   `json:"project_id" binding:"required"`
		Amount                 string `json:"amount" binding:"required"`
		ReceivedAt             string `json:"received_at" binding:"required"`
		ReceiptMethod          string `json:"receipt_method" binding:"required"`
		VoucherAttachmentsJSON string `json:"voucher_attachments_json"`
		InvoiceStatus          string `json:"invoice_status"`
		InvoiceNo              string `json:"invoice_no"`
		InvoiceAttachmentsJSON string `json:"invoice_attachments_json"`
		Remark                 string `json:"remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请完整填写项目、回款金额、收款时间与收款方式"})
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil || amt.LessThanOrEqual(domain.Zero) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "回款金额必须大于 0"})
		return
	}
	dt, err := time.ParseInLocation("2006-01-02", req.ReceivedAt, time.Local)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "收款时间格式应为 YYYY-MM-DD"})
		return
	}
	var proj model.Project
	if err := s.DB.First(&proj, req.ProjectID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "关联项目不存在"})
		return
	}

	invStatus := req.InvoiceStatus
	if invStatus == "" {
		invStatus = "unbilled"
	}
	invNo := strings.TrimSpace(req.InvoiceNo)
	if invStatus == "unbilled" {
		invNo = ""
	}

	// Rule #3: Late tail receipts are allowed even after project completion; does NOT touch locked snapshot!
	rec := model.ProjectReceipt{
		ProjectID:              proj.ID,
		Amount:                 domain.RoundMoney(amt),
		ReceivedAt:             dt,
		ReceiptMethod:          strings.TrimSpace(req.ReceiptMethod),
		VoucherAttachmentsJSON: defaultJSON(req.VoucherAttachmentsJSON),
		InvoiceStatus:          invStatus,
		InvoiceNo:              invNo,
		InvoiceAttachmentsJSON: defaultJSON(req.InvoiceAttachmentsJSON),
		Remark:                 strings.TrimSpace(req.Remark),
		OperatorID:             u.ID,
	}
	if err := s.DB.Create(&rec).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "登记回款失败"})
		return
	}

	msg := fmt.Sprintf("项目「%s」（%s）新增回款 ¥%s（%s）。", proj.Name, proj.ProjectCode, rec.Amount.StringFixed(2), rec.ReceiptMethod)
	service.NotifyUsers(s.DB, []uint{proj.OwnerID}, "项目收到新回款", msg, fmt.Sprintf("/projects/%d", proj.ID))
	service.NotifyRoles(s.DB, []string{domain.RoleHR}, "项目回款动态", msg, fmt.Sprintf("/projects/%d", proj.ID))
	service.DispatchWebhook(s.DB, "receipt_added", "项目收到新回款", msg)
	service.WriteAudit(s.DB, u.ID, "receipt", "create", "project_receipt", rec.ID, rec, c.ClientIP())

	s.DB.Preload("Project.Customer").Preload("Operator").First(&rec, rec.ID)
	c.JSON(http.StatusCreated, gin.H{"receipt": rec})
}

func (s *Server) UpdateReceipt(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var rec model.ProjectReceipt
	if err := s.DB.First(&rec, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "回款记录不存在"})
		return
	}
	var req struct {
		Amount                 *string `json:"amount"`
		ReceivedAt             *string `json:"received_at"`
		ReceiptMethod          *string `json:"receipt_method"`
		VoucherAttachmentsJSON *string `json:"voucher_attachments_json"`
		InvoiceStatus          *string `json:"invoice_status"`
		InvoiceNo              *string `json:"invoice_no"`
		InvoiceAttachmentsJSON *string `json:"invoice_attachments_json"`
		Remark                 *string `json:"remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.Amount != nil {
		amt, err := decimal.NewFromString(strings.TrimSpace(*req.Amount))
		if err != nil || amt.LessThanOrEqual(domain.Zero) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "金额无效"})
			return
		}
		updates["amount"] = domain.RoundMoney(amt)
	}
	if req.ReceivedAt != nil {
		if dt, err := time.ParseInLocation("2006-01-02", *req.ReceivedAt, time.Local); err == nil {
			updates["received_at"] = dt
		}
	}
	if req.ReceiptMethod != nil {
		updates["receipt_method"] = *req.ReceiptMethod
	}
	if req.VoucherAttachmentsJSON != nil {
		updates["voucher_attachments_json"] = *req.VoucherAttachmentsJSON
	}
	if req.InvoiceStatus != nil {
		updates["invoice_status"] = *req.InvoiceStatus
		if *req.InvoiceStatus == "unbilled" {
			updates["invoice_no"] = ""
		}
	}
	if req.InvoiceNo != nil && (req.InvoiceStatus == nil || *req.InvoiceStatus != "unbilled") {
		updates["invoice_no"] = strings.TrimSpace(*req.InvoiceNo)
	}
	if req.InvoiceAttachmentsJSON != nil {
		updates["invoice_attachments_json"] = *req.InvoiceAttachmentsJSON
	}
	if req.Remark != nil {
		updates["remark"] = *req.Remark
	}
	s.DB.Model(&rec).Updates(updates)
	service.WriteAudit(s.DB, u.ID, "receipt", "update", "project_receipt", rec.ID, updates, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) DeleteReceipt(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var rec model.ProjectReceipt
	if err := s.DB.First(&rec, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "回款记录不存在"})
		return
	}
	s.DB.Delete(&rec)
	service.WriteAudit(s.DB, u.ID, "receipt", "delete", "project_receipt", rec.ID, rec, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ==================== Commissions ====================

func (s *Server) MyCommissions(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var items []model.CommissionItem
	s.DB.Preload("Project").Where("user_id = ?", u.ID).Order("id DESC").Find(&items)

	// Attach batch info
	batchMap := make(map[uint]model.CommissionBatch)
	var batches []model.CommissionBatch
	s.DB.Find(&batches)
	for _, b := range batches {
		batchMap[b.ID] = b
	}

	type myItem struct {
		model.CommissionItem
		BatchNo   string `json:"batch_no"`
		BatchType string `json:"batch_type"`
		PeriodKey string `json:"period_key"`
	}
	resItems := make([]myItem, 0, len(items))
	paidTotal := domain.Zero
	unpaidTotal := domain.Zero
	for _, it := range items {
		b := batchMap[it.BatchID]
		resItems = append(resItems, myItem{
			CommissionItem: it,
			BatchNo:        b.BatchNo,
			BatchType:      b.BatchType,
			PeriodKey:      b.PeriodKey,
		})
		if it.PayoutStatus == domain.PayoutStatusPaid {
			paidTotal = paidTotal.Add(it.Amount)
		} else {
			unpaidTotal = unpaidTotal.Add(it.Amount)
		}
	}

	// Also compute estimated commissions on active projects where user is owner or member
	var activeProjects []model.Project
	s.DB.Where("status = ? AND (owner_id = ? OR id IN (SELECT project_id FROM project_members WHERE user_id = ?))",
		domain.ProjectStatusActive, u.ID, u.ID).Find(&activeProjects)
	estTotal := domain.Zero
	type estItem struct {
		ProjectID   uint            `json:"project_id"`
		ProjectCode string          `json:"project_code"`
		ProjectName string          `json:"project_name"`
		Role        string          `json:"role"`
		BaseProfit  decimal.Decimal `json:"base_profit"`
		Rate        decimal.Decimal `json:"rate"`
		Amount      decimal.Decimal `json:"amount"`
	}
	estList := make([]estItem, 0)
	for _, p := range activeProjects {
		fin, _, _ := service.ComputeProjectFinancials(s.DB, &p)
		if p.OwnerID == u.ID {
			estList = append(estList, estItem{
				ProjectID: p.ID, ProjectCode: p.ProjectCode, ProjectName: p.Name,
				Role: "leader", BaseProfit: fin.NetProfit, Rate: fin.LeaderRate, Amount: fin.LeaderCommission,
			})
			estTotal = estTotal.Add(fin.LeaderCommission)
		}
		for _, mc := range fin.MemberCommissions {
			if mc.UserID == u.ID {
				estList = append(estList, estItem{
					ProjectID: p.ID, ProjectCode: p.ProjectCode, ProjectName: p.Name,
					Role: "member", BaseProfit: fin.GrossProfit, Rate: mc.Rate, Amount: mc.Amount,
				})
				estTotal = estTotal.Add(mc.Amount)
			}
		}
	}

	// Completed projects not yet pulled into any batch
	var completedProjects []model.Project
	s.DB.Where("status = ? AND (owner_id = ? OR id IN (SELECT project_id FROM project_members WHERE user_id = ?))",
		domain.ProjectStatusCompleted, u.ID, u.ID).Find(&completedProjects)
	lockedUnbatched := domain.Zero
	batchedProj := make(map[string]bool)
	for _, it := range items {
		if it.ProjectID != nil {
			batchedProj[fmt.Sprintf("%d:%d", *it.ProjectID, it.UserID)] = true
		}
	}
	for _, p := range completedProjects {
		if batchedProj[fmt.Sprintf("%d:%d", p.ID, u.ID)] {
			continue
		}
		var snap model.ProjectSettlementSnapshot
		if err := s.DB.Where("project_id = ? AND is_active = ?", p.ID, true).First(&snap).Error; err != nil {
			continue
		}
		if snap.LeaderID == u.ID {
			lockedUnbatched = lockedUnbatched.Add(snap.LeaderCommission)
		}
		var mcs []domain.MemberCommissionResult
		_ = json.Unmarshal([]byte(snap.MemberCommissionsJSON), &mcs)
		for _, mc := range mcs {
			if mc.UserID == u.ID {
				lockedUnbatched = lockedUnbatched.Add(mc.Amount)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"settled_items":      resItems,
		"estimated_items":    estList,
		"paid_total":         domain.RoundMoney(paidTotal),
		"unpaid_total":       domain.RoundMoney(unpaidTotal),
		"locked_unbatched":   domain.RoundMoney(lockedUnbatched),
		"estimated_total":    domain.RoundMoney(estTotal),
	})
}

func (s *Server) ListCommissionBatches(c *gin.Context) {
	q := s.DB.Preload("Items.User.Department").Preload("Items.Project.Department")
	if bt := c.Query("batch_type"); bt != "" && bt != "all" {
		q = q.Where("batch_type = ?", bt)
	}
	var batches []model.CommissionBatch
	q.Order("period_key DESC, id DESC").Find(&batches)
	c.JSON(http.StatusOK, gin.H{"items": batches})
}

func (s *Server) GenerateCommissionBatch(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		BatchType string `json:"batch_type" binding:"required"`
		PeriodKey string `json:"period_key" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请指定提成批次类型和结算周期"})
		return
	}
	batch, err := service.GenerateOrRefreshCommissionBatch(s.DB, req.BatchType, strings.TrimSpace(req.PeriodKey), u.ID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	service.WriteAudit(s.DB, u.ID, "commission", "generate_batch", "commission_batch", batch.ID, gin.H{
		"batch_type": batch.BatchType, "period_key": batch.PeriodKey, "total_amount": batch.TotalAmount,
	}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"batch": batch})
}

func (s *Server) AddCommissionAdjustment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var batch model.CommissionBatch
	if err := s.DB.First(&batch, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "提成批次不存在"})
		return
	}
	if batch.Status == domain.BatchStatusPaid {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已全部发放的批次已锁定，无法添加调整项"})
		return
	}
	var req struct {
		UserID    uint   `json:"user_id" binding:"required"`
		ProjectID *uint  `json:"project_id"`
		Amount    string `json:"amount" binding:"required"`
		Reason    string `json:"reason" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Reason) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写员工、调整金额与原因"})
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "金额格式不正确"})
		return
	}

	var item model.CommissionItem
	err = s.DB.Transaction(func(tx *gorm.DB) error {
		item = model.CommissionItem{
			BatchID:      batch.ID,
			UserID:       req.UserID,
			ItemType:     domain.CommissionItemTypeManual,
			ProjectID:    req.ProjectID,
			Amount:       domain.RoundMoney(amt),
			Reason:       strings.TrimSpace(req.Reason),
			PayoutStatus: domain.PayoutStatusUnpaid,
		}
		if err := tx.Create(&item).Error; err != nil {
			return err
		}
		return service.RecalculateBatchTotals(tx, batch.ID)
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "新增调整项失败"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "commission", "add_adjustment", "commission_batch", batch.ID, item, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"item": item})
}

func (s *Server) DeleteCommissionItem(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var item model.CommissionItem
	if err := s.DB.First(&item, c.Param("itemId")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "提成明细不存在"})
		return
	}
	if item.PayoutStatus == domain.PayoutStatusPaid {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已发放的提成明细不可删除"})
		return
	}
	if item.ItemType != domain.CommissionItemTypeManual {
		c.JSON(http.StatusBadRequest, gin.H{"error": "仅手工调整项可删除"})
		return
	}
	_ = s.DB.Transaction(func(tx *gorm.DB) error {
		tx.Delete(&item)
		return service.RecalculateBatchTotals(tx, item.BatchID)
	})
	service.WriteAudit(s.DB, u.ID, "commission", "delete_adjustment", "commission_item", item.ID, item, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) MarkCommissionItemPaid(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		PayoutDate   string `json:"payout_date"`
		PayoutRemark string `json:"payout_remark"`
	}
	_ = c.ShouldBindJSON(&req)
	payDate := time.Now()
	if req.PayoutDate != "" {
		if t, err := time.ParseInLocation("2006-01-02", req.PayoutDate, time.Local); err == nil {
			payDate = t
		}
	}

	var item model.CommissionItem
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&item, c.Param("itemId")).Error; err != nil {
			return errors.New("提成明细不存在")
		}
		if item.PayoutStatus == domain.PayoutStatusPaid {
			return errors.New("该提成明细已标记发放")
		}
		tx.Model(&item).Updates(map[string]any{
			"payout_status": domain.PayoutStatusPaid,
			"payout_date":   payDate,
			"payout_remark": strings.TrimSpace(req.PayoutRemark),
		})
		return service.RecalculateBatchTotals(tx, item.BatchID)
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	service.NotifyUsers(s.DB, []uint{item.UserID}, "提成已确认发放",
		fmt.Sprintf("您的提成明细 ¥%s 已标记发放（日期 %s）。", item.Amount.StringFixed(2), payDate.Format("2006-01-02")), "/commissions")
	service.WriteAudit(s.DB, u.ID, "commission", "pay_item", "commission_item", item.ID, gin.H{"payout_date": payDate}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) MarkCommissionBatchPaid(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		PayoutDate   string `json:"payout_date"`
		PayoutRemark string `json:"payout_remark"`
	}
	_ = c.ShouldBindJSON(&req)
	payDate := time.Now()
	if req.PayoutDate != "" {
		if t, err := time.ParseInLocation("2006-01-02", req.PayoutDate, time.Local); err == nil {
			payDate = t
		}
	}

	var batch model.CommissionBatch
	var userIDs []uint
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&batch, c.Param("id")).Error; err != nil {
			return errors.New("提成批次不存在")
		}
		tx.Model(&model.CommissionItem{}).Where("batch_id = ? AND payout_status = ?", batch.ID, domain.PayoutStatusUnpaid).
			Distinct().Pluck("user_id", &userIDs)
		tx.Model(&model.CommissionItem{}).
			Where("batch_id = ? AND payout_status = ?", batch.ID, domain.PayoutStatusUnpaid).
			Updates(map[string]any{
				"payout_status": domain.PayoutStatusPaid,
				"payout_date":   payDate,
				"payout_remark": strings.TrimSpace(req.PayoutRemark),
			})
		return service.RecalculateBatchTotals(tx, batch.ID)
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	service.NotifyUsers(s.DB, userIDs, "提成批次已发放",
		fmt.Sprintf("结算周期 %s 的提成已由人事确认发放。", batch.PeriodKey), "/commissions")
	service.WriteAudit(s.DB, u.ID, "commission", "pay_batch", "commission_batch", batch.ID, gin.H{"payout_date": payDate}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
