package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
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

type ProjectListItem struct {
	model.Project
	Financials     domain.ProjectCalcResult `json:"financials"`
	IsSnapshotLock bool                     `json:"is_snapshot_locked"`
}

func (s *Server) ListProjects(c *gin.Context) {
	u := middleware.CurrentUser(c)
	q := middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).
		Preload("Department").
		Preload("Owner").
		Preload("Customer").
		Preload("Members.User")

	if kw := strings.TrimSpace(c.Query("q")); kw != "" {
		like := "%" + kw + "%"
		q = q.Joins("LEFT JOIN customers ON customers.id = projects.customer_id").
			Where("projects.project_code LIKE ? OR projects.name LIKE ? OR customers.name LIKE ?",
				like, like, like)
	}
	if st := c.Query("status"); st != "" && st != "all" {
		q = q.Where("projects.status = ?", st)
	}
	if deptID := c.Query("department_id"); deptID != "" {
		q = q.Where("projects.department_id = ?", deptID)
	}
	if ownerID := c.Query("owner_id"); ownerID != "" {
		q = q.Where("projects.owner_id = ?", ownerID)
	}
	if custID := c.Query("customer_id"); custID != "" {
		q = q.Where("projects.customer_id = ?", custID)
	}
	if from := c.Query("date_from"); from != "" {
		if t, err := time.ParseInLocation("2006-01-02", from, time.Local); err == nil {
			q = q.Where("projects.project_date >= ?", t)
		}
	}
	if to := c.Query("date_to"); to != "" {
		if t, err := time.ParseInLocation("2006-01-02", to, time.Local); err == nil {
			q = q.Where("projects.project_date < ?", t.AddDate(0, 0, 1))
		}
	}

	var projects []model.Project
	if err := q.Order("projects.id DESC").Find(&projects).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "查询项目列表失败"})
		return
	}

	receiptFilter := c.Query("receipt_status")
	lossOnly := c.Query("loss_only") == "1"

	items := make([]ProjectListItem, 0, len(projects))
	sumQuote := domain.Zero
	sumPaidCost := domain.Zero
	sumPendingCost := domain.Zero
	sumGross := domain.Zero
	sumNet := domain.Zero
	sumReceived := domain.Zero

	for _, p := range projects {
		fin, locked, _ := service.ComputeProjectFinancials(s.DB, &p)
		middleware.SanitizeFinancialsForUser(u, &fin)

		if receiptFilter != "" && receiptFilter != "all" && fin.ReceiptStatus != receiptFilter {
			continue
		}
		if lossOnly && !fin.GrossProfit.LessThan(domain.Zero) && !fin.NetProfit.LessThan(domain.Zero) {
			continue
		}

		items = append(items, ProjectListItem{
			Project:        p,
			Financials:     fin,
			IsSnapshotLock: locked,
		})
		sumQuote = sumQuote.Add(fin.Quote)
		sumPaidCost = sumPaidCost.Add(fin.PaidCost)
		sumPendingCost = sumPendingCost.Add(fin.PendingCost)
		sumGross = sumGross.Add(fin.GrossProfit)
		sumNet = sumNet.Add(fin.NetProfit)
		sumReceived = sumReceived.Add(fin.ReceivedTotal)
	}

	c.JSON(http.StatusOK, gin.H{
		"items": items,
		"summary": gin.H{
			"count":        len(items),
			"quote":        domain.RoundMoney(sumQuote),
			"paid_cost":    domain.RoundMoney(sumPaidCost),
			"pending_cost": domain.RoundMoney(sumPendingCost),
			"gross_profit": domain.RoundMoney(sumGross),
			"net_profit":   domain.RoundMoney(sumNet),
			"received":     domain.RoundMoney(sumReceived),
		},
	})
}

func (s *Server) CreateProject(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Name               string `json:"name" binding:"required"`
		DepartmentID       uint   `json:"department_id"`
		OwnerID            uint   `json:"owner_id"`
		MemberIDs          []uint `json:"member_ids"`
		CustomerID         uint   `json:"customer_id"`
		NewCustomerName    string `json:"new_customer_name"`
		NewCustomerCompany string `json:"new_customer_company"`
		ProjectDate        string `json:"project_date" binding:"required"`
		InitialQuote       string `json:"initial_quote" binding:"required"`
		AttachmentsJSON    string `json:"attachments_json"`
		DocLinksJSON       string `json:"doc_links_json"`
		Remark             string `json:"remark"`
		PaymentAccounts    []struct {
			SupplierID    *uint  `json:"supplier_id"`
			SupplierName  string `json:"supplier_name"`
			ChannelID     uint   `json:"channel_id"`
			BankName      string `json:"bank_name"`
			BankAccountNo string `json:"bank_account_no"`
			PayeeName     string `json:"payee_name"`
			AccountInfo   string `json:"account_info"`
			QRAttachments string `json:"qr_attachments"`
			Remark        string `json:"remark"`
			SaveToLibrary bool   `json:"save_to_library"`
		} `json:"payment_accounts"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请完整填写项目名称、立项日期与初始报价"})
		return
	}

	quote, err := decimal.NewFromString(strings.TrimSpace(req.InitialQuote))
	if err != nil || quote.LessThan(domain.Zero) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "项目报价必须是大于等于 0 的两位小数金额"})
		return
	}
	quote = domain.RoundMoney(quote)

	pDate, err := time.ParseInLocation("2006-01-02", req.ProjectDate, time.Local)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "立项日期格式应为 YYYY-MM-DD"})
		return
	}

	ownerID := req.OwnerID
	if ownerID == 0 {
		if u.HasRole(domain.RoleLeader) {
			ownerID = u.ID
		} else {
			c.JSON(http.StatusBadRequest, gin.H{"error": "请选择一位业务组长作为项目负责人"})
			return
		}
	}
	// V2 Rule #1: Project owner must have role `leader`
	if !s.userHasRole(ownerID, domain.RoleLeader) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "项目负责人只能选择业务组长"})
		return
	}

	deptID := req.DepartmentID
	if deptID == 0 {
		var owner model.User
		if err := s.DB.First(&owner, ownerID).Error; err == nil && owner.DepartmentID != nil {
			deptID = *owner.DepartmentID
		} else if u.DepartmentID != nil {
			deptID = *u.DepartmentID
		}
	}
	if deptID == 0 {
		var firstDept model.Department
		if err := s.DB.First(&firstDept).Error; err == nil {
			deptID = firstDept.ID
		}
	}

	// Rule #1 & V2 Rule #1: Owner cannot simultaneously be member; participating members must have role `sales`
	for _, mid := range req.MemberIDs {
		if mid == 0 {
			continue
		}
		if mid == ownerID {
			c.JSON(http.StatusBadRequest, gin.H{"error": "项目负责人不可同时加入参与业务员列表，避免重复计提"})
			return
		}
		if !s.userHasRole(mid, domain.RoleSales) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "参与业务员只能选择具备组员（业务员）角色的员工"})
			return
		}
	}

	var proj model.Project
	err = s.DB.Transaction(func(tx *gorm.DB) error {
		custID := req.CustomerID
		if custID == 0 {
			cname := strings.TrimSpace(req.NewCustomerName)
			if cname == "" {
				return errors.New("请选择客户或填写新客户名称")
			}
			var existing model.Customer
			if err := tx.Where("name = ?", cname).First(&existing).Error; err == nil {
				custID = existing.ID
			} else {
				newCust := model.Customer{
					Name:        cname,
					CompanyName: strings.TrimSpace(req.NewCustomerCompany),
					Status:      "active",
				}
				if err := tx.Create(&newCust).Error; err != nil {
					return err
				}
				custID = newCust.ID
			}
		}

		var code string
		for i := 0; i < 10; i++ {
			cand, genErr := domain.GenerateProjectCode(time.Now())
			if genErr != nil {
				return genErr
			}
			var cnt int64
			tx.Model(&model.Project{}).Where("project_code = ?", cand).Count(&cnt)
			if cnt == 0 {
				code = cand
				break
			}
		}
		if code == "" {
			return errors.New("生成唯一项目编号失败，请重试")
		}

		attJSON := req.AttachmentsJSON
		if attJSON == "" {
			attJSON = "[]"
		}
		docJSON := req.DocLinksJSON
		if docJSON == "" {
			docJSON = "[]"
		}

		proj = model.Project{
			ProjectCode:     code,
			Name:            strings.TrimSpace(req.Name),
			DepartmentID:    deptID,
			OwnerID:         ownerID,
			CustomerID:      custID,
			ProjectDate:     pDate,
			CurrentQuote:    quote,
			Status:          domain.ProjectStatusActive,
			AttachmentsJSON: attJSON,
			DocLinksJSON:    docJSON,
			Remark:          strings.TrimSpace(req.Remark),
		}
		if err := tx.Create(&proj).Error; err != nil {
			return err
		}

		seenMem := make(map[uint]bool)
		for _, mid := range req.MemberIDs {
			if mid == 0 || seenMem[mid] {
				continue
			}
			seenMem[mid] = true
			if err := tx.Create(&model.ProjectMember{ProjectID: proj.ID, UserID: mid}).Error; err != nil {
				return err
			}
		}

		for _, acc := range req.PaymentAccounts {
			if strings.TrimSpace(acc.SupplierName) == "" || acc.ChannelID == 0 {
				continue
			}
			bankName, bankAccNo, payeeName, accInfo, normErr := s.normalizePaymentAccountFields(tx, acc.ChannelID, acc.BankName, acc.BankAccountNo, acc.PayeeName, acc.AccountInfo)
			if normErr != nil {
				return normErr
			}
			supID := acc.SupplierID
			if acc.SaveToLibrary && supID == nil {
				var existingSup model.Supplier
				if err := tx.Where("name = ?", strings.TrimSpace(acc.SupplierName)).First(&existingSup).Error; err == nil {
					supID = &existingSup.ID
				} else {
					chID := acc.ChannelID
					newSup := model.Supplier{
						Name:             strings.TrimSpace(acc.SupplierName),
						DefaultChannelID: &chID,
						AccountInfo:      accInfo,
						QRAttachments:    defaultJSON(acc.QRAttachments),
						Status:           "active",
					}
					if err := tx.Create(&newSup).Error; err == nil {
						supID = &newSup.ID
					}
				}
			}
			if err := tx.Create(&model.ProjectPaymentAccount{
				ProjectID:     proj.ID,
				SupplierID:    supID,
				SupplierName:  strings.TrimSpace(acc.SupplierName),
				ChannelID:     acc.ChannelID,
				BankName:      bankName,
				BankAccountNo: bankAccNo,
				PayeeName:     payeeName,
				AccountInfo:   accInfo,
				QRAttachments: defaultJSON(acc.QRAttachments),
				Remark:        acc.Remark,
				Status:        "active",
			}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	service.WriteAudit(s.DB, u.ID, "project", "create", "project", proj.ID, gin.H{
		"project_code": proj.ProjectCode, "name": proj.Name, "quote": proj.CurrentQuote,
	}, c.ClientIP())

	s.DB.Preload("Department").Preload("Owner").Preload("Customer").Preload("Members.User").First(&proj, proj.ID)
	c.JSON(http.StatusCreated, gin.H{"project": proj})
}

func (s *Server) GetProjectDetail(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.Preload("Department").Preload("Owner").Preload("Customer").Preload("Members.User").
		First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if !middleware.CanAccessProject(s.DB, u, &proj) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权查看该项目"})
		return
	}

	fin, locked, _ := service.ComputeProjectFinancials(s.DB, &proj)
	middleware.SanitizeFinancialsForUser(u, &fin)

	var accounts []model.ProjectPaymentAccount
	s.DB.Preload("Channel").Where("project_id = ?", proj.ID).Order("status ASC, id DESC").Find(&accounts)

	var payments []model.PaymentRequest
	s.DB.Preload("PaymentAccount").Preload("Applicant").Preload("ApprovalLogs.Operator").Where("project_id = ?", proj.ID).Order("id DESC").Find(&payments)

	var quoteLogs []model.ProjectQuoteLog
	s.DB.Preload("Operator").Where("project_id = ?", proj.ID).Order("id DESC").Find(&quoteLogs)

	var feeAdjustments []model.FeeAdjustment
	s.DB.Preload("Operator").Where("project_id = ?", proj.ID).Order("id DESC").Find(&feeAdjustments)

	var receipts []model.ProjectReceipt
	s.DB.Preload("Operator").Where("project_id = ?", proj.ID).Order("received_at DESC, id DESC").Find(&receipts)

	var hrCosts []model.ProjectHrCost
	s.DB.Preload("Operator").Where("project_id = ?", proj.ID).Order("id DESC").Find(&hrCosts)

	ctx := c.Request.Context()
	proj.AttachmentsJSON = s.hydrateAttachmentJSON(ctx, proj.AttachmentsJSON)
	for i := range payments {
		payments[i].ApplyAttachmentsJSON = s.hydrateAttachmentJSON(ctx, payments[i].ApplyAttachmentsJSON)
		payments[i].VoucherAttachmentsJSON = s.hydrateAttachmentJSON(ctx, payments[i].VoucherAttachmentsJSON)
	}
	for i := range receipts {
		receipts[i].VoucherAttachmentsJSON = s.hydrateAttachmentJSON(ctx, receipts[i].VoucherAttachmentsJSON)
	}

	c.JSON(http.StatusOK, gin.H{
		"project":            proj,
		"financials":         fin,
		"is_snapshot_locked": locked,
		"payment_accounts":   accounts,
		"payments":           payments,
		"quote_logs":         quoteLogs,
		"fee_adjustments":    feeAdjustments,
		"receipts":           receipts,
		"hr_costs":           hrCosts,
	})
}

func (s *Server) UpdateProject(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if !middleware.CanManageProject(u, &proj) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权编辑该项目"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目已锁定，无法编辑基础信息"})
		return
	}

	var req struct {
		Name            *string `json:"name"`
		OwnerID         *uint   `json:"owner_id"`
		CustomerID      *uint   `json:"customer_id"`
		ProjectDate     *string `json:"project_date"`
		AttachmentsJSON *string `json:"attachments_json"`
		DocLinksJSON    *string `json:"doc_links_json"`
		Remark          *string `json:"remark"`
		MemberIDs       *[]uint `json:"member_ids"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数格式错误"})
		return
	}

	nextOwnerID := proj.OwnerID
	if req.OwnerID != nil && *req.OwnerID > 0 {
		if !s.userHasRole(*req.OwnerID, domain.RoleLeader) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "项目负责人只能选择业务组长"})
			return
		}
		nextOwnerID = *req.OwnerID
	}
	if req.MemberIDs != nil {
		for _, mid := range *req.MemberIDs {
			if mid == 0 {
				continue
			}
			if mid == nextOwnerID {
				c.JSON(http.StatusBadRequest, gin.H{"error": "项目负责人不可同时加入参与业务员列表"})
				return
			}
			if !s.userHasRole(mid, domain.RoleSales) {
				c.JSON(http.StatusBadRequest, gin.H{"error": "参与业务员只能选择具备组员（业务员）角色的员工"})
				return
			}
		}
	}

	err := s.DB.Transaction(func(tx *gorm.DB) error {
		updates := map[string]any{}
		if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
			updates["name"] = strings.TrimSpace(*req.Name)
		}
		if req.OwnerID != nil && *req.OwnerID > 0 {
			updates["owner_id"] = *req.OwnerID
		}
		if req.CustomerID != nil && *req.CustomerID > 0 {
			updates["customer_id"] = *req.CustomerID
		}
		if req.ProjectDate != nil {
			if t, err := time.ParseInLocation("2006-01-02", *req.ProjectDate, time.Local); err == nil {
				updates["project_date"] = t
			}
		}
		if req.AttachmentsJSON != nil {
			updates["attachments_json"] = *req.AttachmentsJSON
		}
		if req.DocLinksJSON != nil {
			updates["doc_links_json"] = *req.DocLinksJSON
		}
		if req.Remark != nil {
			updates["remark"] = *req.Remark
		}
		// NOTE: project_code is intentionally immutable and never updated!
		if len(updates) > 0 {
			if err := tx.Model(&proj).Updates(updates).Error; err != nil {
				return err
			}
		}
		if req.MemberIDs != nil {
			if err := tx.Where("project_id = ?", proj.ID).Delete(&model.ProjectMember{}).Error; err != nil {
				return err
			}
			seen := make(map[uint]bool)
			for _, mid := range *req.MemberIDs {
				if mid == 0 || seen[mid] {
					continue
				}
				seen[mid] = true
				if err := tx.Create(&model.ProjectMember{ProjectID: proj.ID, UserID: mid}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "更新失败"})
		return
	}

	service.WriteAudit(s.DB, u.ID, "project", "update", "project", proj.ID, req, c.ClientIP())
	s.DB.Preload("Department").Preload("Owner").Preload("Customer").Preload("Members.User").First(&proj, proj.ID)
	c.JSON(http.StatusOK, gin.H{"project": proj})
}

func (s *Server) AdjustProjectQuote(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if !middleware.CanManageProject(u, &proj) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权调整该项目报价"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目已锁定，无法调整报价"})
		return
	}

	var req struct {
		NewQuote string `json:"new_quote" binding:"required"`
		Reason   string `json:"reason" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Reason) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写调整后的新报价与修改原因"})
		return
	}
	newQ, err := decimal.NewFromString(strings.TrimSpace(req.NewQuote))
	if err != nil || newQ.LessThan(domain.Zero) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "新报价必须是大于等于 0 的两位小数"})
		return
	}
	newQ = domain.RoundMoney(newQ)
	oldQ := proj.CurrentQuote
	delta := domain.RoundMoney(newQ.Sub(oldQ))

	var logEntry model.ProjectQuoteLog
	err = s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&proj).Update("current_quote", newQ).Error; err != nil {
			return err
		}
		logEntry = model.ProjectQuoteLog{
			ProjectID:   proj.ID,
			OldQuote:    oldQ,
			NewQuote:    newQ,
			DeltaAmount: delta,
			Reason:      strings.TrimSpace(req.Reason),
			OperatorID:  u.ID,
		}
		return tx.Create(&logEntry).Error
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "保存报价调整失败"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "project", "quote_adjust", "project", proj.ID, gin.H{
		"old_quote": oldQ, "new_quote": newQ, "delta": delta, "reason": logEntry.Reason,
	}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"quote_log": logEntry, "current_quote": newQ})
}

func (s *Server) CreateProjectPaymentAccount(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	canQuickAdd := middleware.CanManageProject(u, &proj) ||
		(u.HasRole(domain.RoleSales) && middleware.CanAccessProject(s.DB, u, &proj))
	if !canQuickAdd {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权维护该项目付款账户"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目无法新增付款账户"})
		return
	}

	var req struct {
		SupplierID    *uint  `json:"supplier_id"`
		SupplierName  string `json:"supplier_name" binding:"required"`
		ChannelID     uint   `json:"channel_id" binding:"required"`
		BankName      string `json:"bank_name"`
		BankAccountNo string `json:"bank_account_no"`
		PayeeName     string `json:"payee_name"`
		AccountInfo   string `json:"account_info"`
		QRAttachments string `json:"qr_attachments"`
		Remark        string `json:"remark"`
		SaveToLibrary bool   `json:"save_to_library"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写供应商名称与付款渠道"})
		return
	}

	bankName, bankAccNo, payeeName, accInfo, normErr := s.normalizePaymentAccountFields(s.DB, req.ChannelID, req.BankName, req.BankAccountNo, req.PayeeName, req.AccountInfo)
	if normErr != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": normErr.Error()})
		return
	}

	supID := req.SupplierID
	if req.SaveToLibrary && supID == nil {
		var existing model.Supplier
		if err := s.DB.Where("name = ?", strings.TrimSpace(req.SupplierName)).First(&existing).Error; err == nil {
			supID = &existing.ID
		} else {
			chID := req.ChannelID
			sup := model.Supplier{
				Name:             strings.TrimSpace(req.SupplierName),
				DefaultChannelID: &chID,
				AccountInfo:      accInfo,
				QRAttachments:    defaultJSON(req.QRAttachments),
				Status:           "active",
			}
			if err := s.DB.Create(&sup).Error; err == nil {
				supID = &sup.ID
			}
		}
	}

	acc := model.ProjectPaymentAccount{
		ProjectID:     proj.ID,
		SupplierID:    supID,
		SupplierName:  strings.TrimSpace(req.SupplierName),
		ChannelID:     req.ChannelID,
		BankName:      bankName,
		BankAccountNo: bankAccNo,
		PayeeName:     payeeName,
		AccountInfo:   accInfo,
		QRAttachments: defaultJSON(req.QRAttachments),
		Remark:        req.Remark,
		Status:        "active",
	}
	if err := s.DB.Create(&acc).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "添加付款账户失败"})
		return
	}
	s.DB.Preload("Channel").First(&acc, acc.ID)
	c.JSON(http.StatusCreated, gin.H{"payment_account": acc})
}

func (s *Server) UpdateProjectPaymentAccount(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if !middleware.CanManageProject(u, &proj) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权编辑该项目付款账户"})
		return
	}
	var acc model.ProjectPaymentAccount
	if err := s.DB.Where("id = ? AND project_id = ?", c.Param("accId"), proj.ID).First(&acc).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "付款账户不存在"})
		return
	}
	var req struct {
		SupplierName  *string `json:"supplier_name"`
		ChannelID     *uint   `json:"channel_id"`
		BankName      *string `json:"bank_name"`
		BankAccountNo *string `json:"bank_account_no"`
		PayeeName     *string `json:"payee_name"`
		AccountInfo   *string `json:"account_info"`
		QRAttachments *string `json:"qr_attachments"`
		Remark        *string `json:"remark"`
		Status        *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.SupplierName != nil {
		updates["supplier_name"] = strings.TrimSpace(*req.SupplierName)
	}
	chID := acc.ChannelID
	if req.ChannelID != nil {
		chID = *req.ChannelID
		updates["channel_id"] = chID
	}
	if req.ChannelID != nil || req.BankName != nil || req.BankAccountNo != nil || req.PayeeName != nil || req.AccountInfo != nil {
		bName := acc.BankName
		if req.BankName != nil {
			bName = *req.BankName
		}
		bAcc := acc.BankAccountNo
		if req.BankAccountNo != nil {
			bAcc = *req.BankAccountNo
		}
		pName := acc.PayeeName
		if req.PayeeName != nil {
			pName = *req.PayeeName
		}
		aInfo := acc.AccountInfo
		if req.AccountInfo != nil {
			aInfo = *req.AccountInfo
		}
		bankName, bankAccNo, payeeName, accInfo, normErr := s.normalizePaymentAccountFields(s.DB, chID, bName, bAcc, pName, aInfo)
		if normErr != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": normErr.Error()})
			return
		}
		updates["bank_name"] = bankName
		updates["bank_account_no"] = bankAccNo
		updates["payee_name"] = payeeName
		updates["account_info"] = accInfo
	}
	if req.QRAttachments != nil {
		updates["qr_attachments"] = *req.QRAttachments
	}
	if req.Remark != nil {
		updates["remark"] = *req.Remark
	}
	if req.Status != nil {
		updates["status"] = *req.Status
	}
	s.DB.Model(&acc).Updates(updates)
	s.DB.Preload("Channel").First(&acc, acc.ID)
	c.JSON(http.StatusOK, gin.H{"payment_account": acc})
}

func (s *Server) DeleteOrArchiveProjectPaymentAccount(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if !middleware.CanManageProject(u, &proj) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权操作该项目付款账户"})
		return
	}
	var acc model.ProjectPaymentAccount
	if err := s.DB.Where("id = ? AND project_id = ?", c.Param("accId"), proj.ID).First(&acc).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "付款账户不存在"})
		return
	}
	var refCount int64
	s.DB.Model(&model.PaymentRequest{}).Where("payment_account_id = ?", acc.ID).Count(&refCount)
	if refCount > 0 {
		s.DB.Model(&acc).Update("status", "archived")
		c.JSON(http.StatusOK, gin.H{"archived": true, "message": "该账户已被历史付款引用，已自动停用归档"})
		return
	}
	s.DB.Delete(&acc)
	c.JSON(http.StatusOK, gin.H{"deleted": true})
}

func (s *Server) AddProjectHrCost(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目已锁定，无法修改人员成本"})
		return
	}
	var req struct {
		MemberName string `json:"member_name" binding:"required"`
		RoleDesc   string `json:"role_desc"`
		Amount     string `json:"amount" binding:"required"`
		IsLumpSum  bool   `json:"is_lump_sum"`
		Remark     string `json:"remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写人员名称与金额"})
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil || amt.LessThan(domain.Zero) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "人员成本金额无效"})
		return
	}
	entry := model.ProjectHrCost{
		ProjectID:  proj.ID,
		MemberName: strings.TrimSpace(req.MemberName),
		RoleDesc:   strings.TrimSpace(req.RoleDesc),
		Amount:     domain.RoundMoney(amt),
		IsLumpSum:  req.IsLumpSum,
		Remark:     strings.TrimSpace(req.Remark),
		OperatorID: u.ID,
	}
	if err := s.DB.Create(&entry).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "保存人员成本失败"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "hr_cost", "create", "project", proj.ID, entry, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"hr_cost": entry})
}

func (s *Server) DeleteProjectHrCost(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目已锁定，无法删除人员成本"})
		return
	}
	s.DB.Where("id = ? AND project_id = ?", c.Param("costId"), proj.ID).Delete(&model.ProjectHrCost{})
	service.WriteAudit(s.DB, u.ID, "hr_cost", "delete", "project", proj.ID, gin.H{"cost_id": c.Param("costId")}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) AddFeeAdjustment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目已锁定，无法调整手续费"})
		return
	}
	var req struct {
		Amount       string `json:"amount" binding:"required"`
		OccurredDate string `json:"occurred_date" binding:"required"`
		Reason       string `json:"reason" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Reason) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写调整金额、发生日期与调整原因"})
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "调整金额格式错误"})
		return
	}
	dt, err := time.ParseInLocation("2006-01-02", req.OccurredDate, time.Local)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "发生日期格式应为 YYYY-MM-DD"})
		return
	}
	adj := model.FeeAdjustment{
		ProjectID:    proj.ID,
		Amount:       domain.RoundMoney(amt),
		OccurredDate: dt,
		Reason:       strings.TrimSpace(req.Reason),
		OperatorID:   u.ID,
	}
	if err := s.DB.Create(&adj).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "保存手续费调整失败"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "fee_adjustment", "create", "project", proj.ID, adj, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"fee_adjustment": adj})
}

func (s *Server) DeleteFeeAdjustment(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var proj model.Project
	if err := s.DB.First(&proj, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "项目不存在"})
		return
	}
	if proj.Status == domain.ProjectStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "已完成项目已锁定"})
		return
	}
	s.DB.Where("id = ? AND project_id = ?", c.Param("adjId"), proj.ID).Delete(&model.FeeAdjustment{})
	service.WriteAudit(s.DB, u.ID, "fee_adjustment", "delete", "project", proj.ID, gin.H{"adj_id": c.Param("adjId")}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) CompleteProject(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		UnpaidCompleteReason string `json:"unpaid_complete_reason"`
		ConfirmZeroQuote     bool   `json:"confirm_zero_quote"`
		CompletedAt          string `json:"completed_at"` // optional override for HR/tests YYYY-MM-DD
	}
	_ = c.ShouldBindJSON(&req)

	var proj model.Project
	var snap model.ProjectSettlementSnapshot
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&proj, c.Param("id")).Error; err != nil {
			return errors.New("项目不存在")
		}
		if proj.Status == domain.ProjectStatusCompleted {
			return errors.New("该项目已处于已完成状态")
		}

		// Rule #2: Hard block if any in-transit payment requests exist
		var pendingCnt int64
		tx.Model(&model.PaymentRequest{}).
			Where("project_id = ? AND status IN ?", proj.ID, []string{domain.PaymentStatusPendingReview, domain.PaymentStatusPendingPayment}).
			Count(&pendingCnt)
		if pendingCnt > 0 {
			return fmt.Errorf("该项目仍有 %d 笔在途付款申请（待审核或待付款），请先处理完毕或作废后再完结", pendingCnt)
		}

		fin, _, err := service.ComputeProjectFinancials(tx, &proj)
		if err != nil {
			return err
		}

		if proj.CurrentQuote.LessThanOrEqual(domain.Zero) && !req.ConfirmZeroQuote {
			return errors.New("该项目当前报价为 0.00，请确认报价或勾选确认零报价完结")
		}
		if fin.ReceiptStatus != domain.ReceiptStatusFull && strings.TrimSpace(req.UnpaidCompleteReason) == "" {
			return errors.New("该项目尚未全额回款，强行完结必须填写未全款完结说明")
		}

		completedTime := time.Now()
		if req.CompletedAt != "" {
			if t, err := time.ParseInLocation("2006-01-02", req.CompletedAt, time.Local); err == nil {
				completedTime = t
			}
		}

		// Deactivate any previous snapshot
		tx.Model(&model.ProjectSettlementSnapshot{}).Where("project_id = ?", proj.ID).Update("is_active", false)

		taxJSON, _ := json.Marshal(fin.TaxDetails)
		memJSON, _ := json.Marshal(fin.MemberCommissions)
		snap = model.ProjectSettlementSnapshot{
			ProjectID:             proj.ID,
			Quote:                 fin.Quote,
			PaidCost:              fin.PaidCost,
			FlexFeeAuto:           fin.FlexFeeAuto,
			FlexFeeAdj:            fin.FlexFeeAdj,
			FlexFeeTotal:          fin.FlexFeeTotal,
			GrossProfit:           fin.GrossProfit,
			TaxDetailJSON:         string(taxJSON),
			TaxTotal:              fin.TaxTotal,
			HrCostTotal:           fin.HrCostTotal,
			MemberCommissionsJSON: string(memJSON),
			MemberCommissionTotal: fin.MemberCommissionTotal,
			NetProfit:             fin.NetProfit,
			LeaderID:              fin.LeaderID,
			LeaderName:            fin.LeaderName,
			LeaderRate:            fin.LeaderRate,
			LeaderCommission:      fin.LeaderCommission,
			IsActive:              true,
			CreatedBy:             u.ID,
		}
		if err := tx.Create(&snap).Error; err != nil {
			return err
		}

		return tx.Model(&proj).Updates(map[string]any{
			"status":                 domain.ProjectStatusCompleted,
			"completed_at":           completedTime,
			"completed_by":           u.ID,
			"unpaid_complete_reason": strings.TrimSpace(req.UnpaidCompleteReason),
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Notify owner and participating members
	var memberIDs []uint
	s.DB.Model(&model.ProjectMember{}).Where("project_id = ?", proj.ID).Pluck("user_id", &memberIDs)
	notifyTargets := append([]uint{proj.OwnerID}, memberIDs...)
	service.NotifyUsers(s.DB, notifyTargets, "项目已完结并锁定提成快照",
		fmt.Sprintf("项目「%s」（%s）已由人事标记为已完成，利润与提成快照已锁定。", proj.Name, proj.ProjectCode),
		fmt.Sprintf("/projects/%d", proj.ID))
	service.WriteAudit(s.DB, u.ID, "project", "complete", "project", proj.ID, gin.H{
		"snapshot_id": snap.ID, "net_profit": snap.NetProfit, "unpaid_reason": req.UnpaidCompleteReason,
	}, c.ClientIP())

	c.JSON(http.StatusOK, gin.H{"ok": true, "snapshot": snap})
}

func (s *Server) ReopenProject(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Reason string `json:"reason" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Reason) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "反完结必须填写操作原因"})
		return
	}

	var proj model.Project
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&proj, c.Param("id")).Error; err != nil {
			return errors.New("项目不存在")
		}
		if proj.Status != domain.ProjectStatusCompleted {
			return errors.New("仅已完成项目可执行反完结")
		}

		// Disallow reopening if any commission item tied to this project is already paid out
		var paidCommCnt int64
		tx.Model(&model.CommissionItem{}).
			Where("project_id = ? AND payout_status = ?", proj.ID, domain.PayoutStatusPaid).
			Count(&paidCommCnt)
		if paidCommCnt > 0 {
			return errors.New("该项目关联的提成已发放并锁定，禁止直接反完结；请在下期提成单中通过手工补扣项调整")
		}

		// Clean up unpaid auto commission items referencing this project and refresh their batches
		var unpaidItems []model.CommissionItem
		tx.Where("project_id = ? AND item_type = ? AND payout_status = ?",
			proj.ID, domain.CommissionItemTypeAuto, domain.PayoutStatusUnpaid).Find(&unpaidItems)
		affectedBatches := make(map[uint]bool)
		for _, it := range unpaidItems {
			affectedBatches[it.BatchID] = true
		}
		tx.Where("project_id = ? AND item_type = ? AND payout_status = ?",
			proj.ID, domain.CommissionItemTypeAuto, domain.PayoutStatusUnpaid).Delete(&model.CommissionItem{})
		for bid := range affectedBatches {
			_ = service.RecalculateBatchTotals(tx, bid)
		}

		tx.Model(&model.ProjectSettlementSnapshot{}).Where("project_id = ?", proj.ID).Update("is_active", false)
		return tx.Model(&proj).Updates(map[string]any{
			"status":       domain.ProjectStatusActive,
			"completed_at": nil,
			"completed_by": nil,
		}).Error
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	service.WriteAudit(s.DB, u.ID, "project", "reopen", "project", proj.ID, gin.H{"reason": req.Reason}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) userHasRole(userID uint, roleCode string) bool {
	var cnt int64
	s.DB.Model(&model.UserRole{}).Where("user_id = ? AND role_code = ?", userID, roleCode).Count(&cnt)
	return cnt > 0
}

func isCorporateChannelName(name string) bool {
	return strings.Contains(name, "对公")
}

func (s *Server) normalizePaymentAccountFields(tx *gorm.DB, channelID uint, bankName, bankAccNo, payeeName, accountInfo string) (string, string, string, string, error) {
	var ch model.PaymentChannel
	if err := tx.First(&ch, channelID).Error; err != nil {
		return "", "", "", "", errors.New("所选付款渠道不存在")
	}
	if isCorporateChannelName(ch.Name) {
		b := strings.TrimSpace(bankName)
		a := strings.TrimSpace(bankAccNo)
		p := strings.TrimSpace(payeeName)
		if b == "" || a == "" || p == "" {
			return "", "", "", "", errors.New("选择对公渠道时，开户行、银行账号、收款人全称均为必填项")
		}
		summary := fmt.Sprintf("收款人：%s | 开户行：%s | 账号：%s", p, b, a)
		return b, a, p, summary, nil
	}
	return "", "", "", strings.TrimSpace(accountInfo), nil
}

func defaultJSON(s string) string {
	if strings.TrimSpace(s) == "" {
		return "[]"
	}
	return s
}

func parseUintParam(s string) uint {
	v, _ := strconv.ParseUint(s, 10, 64)
	return uint(v)
}
