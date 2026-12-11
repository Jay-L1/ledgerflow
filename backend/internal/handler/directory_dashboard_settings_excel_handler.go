package handler

import (
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/middleware"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/Jay-L1/ledgerflow/backend/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

// ==================== Customers & Suppliers ====================

func (s *Server) ListCustomers(c *gin.Context) {
	var list []model.Customer
	q := s.DB.Model(&model.Customer{})
	if kw := strings.TrimSpace(c.Query("q")); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("name LIKE ? OR company_name LIKE ?", like, like)
	}
	q.Order("id DESC").Find(&list)

	var projects []model.Project
	s.DB.Find(&projects)
	var receipts []model.ProjectReceipt
	s.DB.Find(&receipts)
	projReceived := make(map[uint]decimal.Decimal)
	for _, r := range receipts {
		projReceived[r.ProjectID] = projReceived[r.ProjectID].Add(r.Amount)
	}

	type custRow struct {
		model.Customer
		ProjectCount  int             `json:"project_count"`
		TotalQuote    decimal.Decimal `json:"total_quote"`
		TotalReceived decimal.Decimal `json:"total_received"`
	}
	aggCount := make(map[uint]int)
	aggQuote := make(map[uint]decimal.Decimal)
	aggRec := make(map[uint]decimal.Decimal)
	for _, p := range projects {
		aggCount[p.CustomerID]++
		aggQuote[p.CustomerID] = aggQuote[p.CustomerID].Add(p.CurrentQuote)
		aggRec[p.CustomerID] = aggRec[p.CustomerID].Add(projReceived[p.ID])
	}

	items := make([]custRow, 0, len(list))
	for _, cust := range list {
		items = append(items, custRow{
			Customer:      cust,
			ProjectCount:  aggCount[cust.ID],
			TotalQuote:    domain.RoundMoney(aggQuote[cust.ID]),
			TotalReceived: domain.RoundMoney(aggRec[cust.ID]),
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (s *Server) CreateCustomer(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Name        string `json:"name" binding:"required"`
		CompanyName string `json:"company_name"`
		ContactInfo string `json:"contact_info"`
		Remark      string `json:"remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写客户名称"})
		return
	}
	cust := model.Customer{
		Name:        strings.TrimSpace(req.Name),
		CompanyName: strings.TrimSpace(req.CompanyName),
		ContactInfo: strings.TrimSpace(req.ContactInfo),
		Remark:      strings.TrimSpace(req.Remark),
		Status:      "active",
	}
	if err := s.DB.Create(&cust).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "客户名称已存在"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "customer", "create", "customer", cust.ID, cust, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"customer": cust})
}

func (s *Server) UpdateCustomer(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var cust model.Customer
	if err := s.DB.First(&cust, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "客户不存在"})
		return
	}
	var req struct {
		Name        *string `json:"name"`
		CompanyName *string `json:"company_name"`
		ContactInfo *string `json:"contact_info"`
		Remark      *string `json:"remark"`
		Status      *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		updates["name"] = strings.TrimSpace(*req.Name)
	}
	if req.CompanyName != nil {
		updates["company_name"] = strings.TrimSpace(*req.CompanyName)
	}
	if req.ContactInfo != nil {
		updates["contact_info"] = strings.TrimSpace(*req.ContactInfo)
	}
	if req.Remark != nil {
		updates["remark"] = strings.TrimSpace(*req.Remark)
	}
	if req.Status != nil {
		updates["status"] = *req.Status
	}
	if err := s.DB.Model(&cust).Updates(updates).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "更新失败，可能存在重名客户"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "customer", "update", "customer", cust.ID, updates, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListSuppliers(c *gin.Context) {
	var list []model.Supplier
	q := s.DB.Preload("DefaultChannel")
	if kw := strings.TrimSpace(c.Query("q")); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("name LIKE ? OR category LIKE ?", like, like)
	}
	q.Order("id DESC").Find(&list)

	var pays []model.PaymentRequest
	s.DB.Where("status = ?", domain.PaymentStatusPaid).Find(&pays)
	aggPaid := make(map[string]decimal.Decimal)
	aggCnt := make(map[string]int)
	for _, p := range pays {
		aggPaid[p.SupplierNameSnapshot] = aggPaid[p.SupplierNameSnapshot].Add(p.Amount)
		aggCnt[p.SupplierNameSnapshot]++
	}

	type supRow struct {
		model.Supplier
		PaidCount int             `json:"paid_count"`
		TotalPaid decimal.Decimal `json:"total_paid"`
	}
	items := make([]supRow, 0, len(list))
	for _, sup := range list {
		items = append(items, supRow{
			Supplier:  sup,
			PaidCount: aggCnt[sup.Name],
			TotalPaid: domain.RoundMoney(aggPaid[sup.Name]),
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (s *Server) CreateSupplier(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Name             string `json:"name" binding:"required"`
		Category         string `json:"category"`
		DefaultChannelID *uint  `json:"default_channel_id"`
		AccountInfo      string `json:"account_info"`
		QRAttachments    string `json:"qr_attachments"`
		Remark           string `json:"remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写供应商名称"})
		return
	}
	sup := model.Supplier{
		Name:             strings.TrimSpace(req.Name),
		Category:         strings.TrimSpace(req.Category),
		DefaultChannelID: req.DefaultChannelID,
		AccountInfo:      req.AccountInfo,
		QRAttachments:    defaultJSON(req.QRAttachments),
		Remark:           req.Remark,
		Status:           "active",
	}
	if err := s.DB.Create(&sup).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "供应商名称已存在"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "supplier", "create", "supplier", sup.ID, sup, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"supplier": sup})
}

func (s *Server) UpdateSupplier(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var sup model.Supplier
	if err := s.DB.First(&sup, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "供应商不存在"})
		return
	}
	var req struct {
		Name             *string `json:"name"`
		Category         *string `json:"category"`
		DefaultChannelID *uint   `json:"default_channel_id"`
		AccountInfo      *string `json:"account_info"`
		QRAttachments    *string `json:"qr_attachments"`
		Remark           *string `json:"remark"`
		Status           *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		updates["name"] = strings.TrimSpace(*req.Name)
	}
	if req.Category != nil {
		updates["category"] = *req.Category
	}
	if req.DefaultChannelID != nil {
		updates["default_channel_id"] = *req.DefaultChannelID
	}
	if req.AccountInfo != nil {
		updates["account_info"] = *req.AccountInfo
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
	if err := s.DB.Model(&sup).Updates(updates).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "更新失败"})
		return
	}
	service.WriteAudit(s.DB, u.ID, "supplier", "update", "supplier", sup.ID, updates, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ==================== Dashboard ====================

func (s *Server) DashboardOverview(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var projects []model.Project
	middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).
		Preload("Department").Preload("Owner").Preload("Customer").Find(&projects)

	totalProjects := len(projects)
	activeCount := 0
	completedCount := 0
	collectedProjects := 0      // 已全额回款项目数
	partialReceiptProjects := 0 // 部分回款项目数
	unpaidProjects := 0         // 未回款项目数
	receivedProjects := 0       // 有回款记录项目数（全额 + 部分）
	totalQuote := domain.Zero
	totalPaidCost := domain.Zero
	totalPendingCost := domain.Zero
	totalFlexFee := domain.Zero
	totalGross := domain.Zero
	totalNet := domain.Zero
	totalReceived := domain.Zero

	type monthAgg struct {
		Month   string          `json:"month"`
		Quote   decimal.Decimal `json:"quote"`
		Cost    decimal.Decimal `json:"cost"`
		Net     decimal.Decimal `json:"net"`
		Reserve decimal.Decimal `json:"reserve"`
	}
	monthMap := make(map[string]*monthAgg)

	type deptAgg struct {
		DepartmentName string          `json:"department_name"`
		ProjectCount   int             `json:"project_count"`
		CompletedCount int             `json:"completed_count"`
		Quote          decimal.Decimal `json:"quote"`
		PaidCost       decimal.Decimal `json:"paid_cost"`
		GrossProfit    decimal.Decimal `json:"gross_profit"`
		GrossRate      decimal.Decimal `json:"gross_rate"`
		NetProfit      decimal.Decimal `json:"net_profit"`
		Received       decimal.Decimal `json:"received"`
	}
	deptMap := make(map[string]*deptAgg)

	type alertItem struct {
		Type        string          `json:"type"` // loss | overdue_unpaid
		ProjectID   uint            `json:"project_id"`
		ProjectCode string          `json:"project_code"`
		ProjectName string          `json:"project_name"`
		Amount      decimal.Decimal `json:"amount"`
		Detail      string          `json:"detail"`
	}
	alerts := make([]alertItem, 0)

	projIDs := make([]uint, 0, len(projects))
	now := time.Now()

	for _, p := range projects {
		projIDs = append(projIDs, p.ID)
		if p.Status == domain.ProjectStatusCompleted {
			completedCount++
		} else if p.Status == domain.ProjectStatusActive {
			activeCount++
		}

		fin, _, _ := service.ComputeProjectFinancials(s.DB, &p)
		switch fin.ReceiptStatus {
		case domain.ReceiptStatusFull:
			collectedProjects++
			receivedProjects++
		case domain.ReceiptStatusPartial:
			partialReceiptProjects++
			receivedProjects++
		default:
			unpaidProjects++
		}

		totalQuote = totalQuote.Add(fin.Quote)
		totalPaidCost = totalPaidCost.Add(fin.PaidCost)
		totalPendingCost = totalPendingCost.Add(fin.PendingCost)
		totalFlexFee = totalFlexFee.Add(fin.FlexFeeTotal)
		totalGross = totalGross.Add(fin.GrossProfit)
		totalNet = totalNet.Add(fin.NetProfit)
		totalReceived = totalReceived.Add(fin.ReceivedTotal)

		mk := p.ProjectDate.Format("2006-01")
		if _, ok := monthMap[mk]; !ok {
			monthMap[mk] = &monthAgg{Month: mk}
		}
		monthMap[mk].Quote = monthMap[mk].Quote.Add(fin.Quote)
		monthMap[mk].Cost = monthMap[mk].Cost.Add(fin.PaidCost)
		if fin.NetProfit.GreaterThan(domain.Zero) {
			monthMap[mk].Net = monthMap[mk].Net.Add(fin.NetProfit)
		}
		resv := fin.TaxTotal.Add(fin.MemberCommissionTotal).Add(fin.FlexFeeTotal).Add(fin.HrCostTotal)
		monthMap[mk].Reserve = monthMap[mk].Reserve.Add(resv)

		dName := "未分组"
		if p.Department != nil {
			dName = p.Department.Name
		}
		if _, ok := deptMap[dName]; !ok {
			deptMap[dName] = &deptAgg{DepartmentName: dName}
		}
		deptMap[dName].ProjectCount++
		if p.Status == domain.ProjectStatusCompleted {
			deptMap[dName].CompletedCount++
		}
		deptMap[dName].Quote = deptMap[dName].Quote.Add(fin.Quote)
		deptMap[dName].PaidCost = deptMap[dName].PaidCost.Add(fin.PaidCost)
		deptMap[dName].GrossProfit = deptMap[dName].GrossProfit.Add(fin.GrossProfit)
		deptMap[dName].NetProfit = deptMap[dName].NetProfit.Add(fin.NetProfit)
		deptMap[dName].Received = deptMap[dName].Received.Add(fin.ReceivedTotal)

		if fin.GrossProfit.LessThan(domain.Zero) || fin.NetProfit.LessThan(domain.Zero) {
			alerts = append(alerts, alertItem{
				Type: "loss", ProjectID: p.ID, ProjectCode: p.ProjectCode, ProjectName: p.Name,
				Amount: fin.NetProfit, Detail: fmt.Sprintf("总利润 ¥%s / 净利润 ¥%s", fin.GrossProfit.StringFixed(2), fin.NetProfit.StringFixed(2)),
			})
		} else if p.Status == domain.ProjectStatusActive && now.Sub(p.ProjectDate) > 60*24*time.Hour && fin.ReceiptStatus != domain.ReceiptStatusFull {
			alerts = append(alerts, alertItem{
				Type: "overdue_unpaid", ProjectID: p.ID, ProjectCode: p.ProjectCode, ProjectName: p.Name,
				Amount: fin.UnpaidAmount, Detail: fmt.Sprintf("立项超 60 天，待回款 ¥%s", fin.UnpaidAmount.StringFixed(2)),
			})
		}
	}

	// Build sorted monthly trend
	months := make([]monthAgg, 0, len(monthMap))
	for _, v := range monthMap {
		months = append(months, *v)
	}
	sort.Slice(months, func(i, j int) bool { return months[i].Month < months[j].Month })
	if len(months) > 12 {
		months = months[len(months)-12:]
	}

	depts := make([]deptAgg, 0, len(deptMap))
	for _, v := range deptMap {
		if v.Quote.GreaterThan(domain.Zero) {
			v.GrossRate = v.GrossProfit.Div(v.Quote).Mul(domain.Hundred).Round(1)
		}
		v.Quote = domain.RoundMoney(v.Quote)
		v.PaidCost = domain.RoundMoney(v.PaidCost)
		v.GrossProfit = domain.RoundMoney(v.GrossProfit)
		v.NetProfit = domain.RoundMoney(v.NetProfit)
		v.Received = domain.RoundMoney(v.Received)
		depts = append(depts, *v)
	}
	sort.Slice(depts, func(i, j int) bool { return depts[i].Quote.GreaterThan(depts[j].Quote) })

	// Channel distribution for paid payments within visible projects
	type channelAgg struct {
		ChannelName string          `json:"channel_name"`
		Amount      decimal.Decimal `json:"amount"`
		FeeAmount   decimal.Decimal `json:"fee_amount"`
		Percent     decimal.Decimal `json:"percent"`
	}
	chMap := make(map[string]*channelAgg)
	var pendingReviewCnt, pendingPayCnt int64
	if len(projIDs) > 0 {
		var pays []model.PaymentRequest
		s.DB.Where("project_id IN ?", projIDs).Find(&pays)
		for _, p := range pays {
			switch p.Status {
			case domain.PaymentStatusPendingReview:
				pendingReviewCnt++
			case domain.PaymentStatusPendingPayment:
				pendingPayCnt++
			case domain.PaymentStatusPaid:
				if _, ok := chMap[p.ChannelNameSnapshot]; !ok {
					chMap[p.ChannelNameSnapshot] = &channelAgg{ChannelName: p.ChannelNameSnapshot}
				}
				chMap[p.ChannelNameSnapshot].Amount = chMap[p.ChannelNameSnapshot].Amount.Add(p.Amount)
				chMap[p.ChannelNameSnapshot].FeeAmount = chMap[p.ChannelNameSnapshot].FeeAmount.Add(p.FlexFeeAmount)
			}
		}
	}
	channelList := make([]channelAgg, 0, len(chMap))
	for _, v := range chMap {
		if totalPaidCost.GreaterThan(domain.Zero) {
			v.Percent = v.Amount.Div(totalPaidCost).Mul(domain.Hundred).Round(1)
		}
		channelList = append(channelList, *v)
	}
	sort.Slice(channelList, func(i, j int) bool { return channelList[i].Amount.GreaterThan(channelList[j].Amount) })

	receiptRate := domain.Zero
	grossRate := domain.Zero
	netRate := domain.Zero
	if totalQuote.GreaterThan(domain.Zero) {
		receiptRate = totalReceived.Div(totalQuote).Mul(domain.Hundred).Round(1)
		grossRate = totalGross.Div(totalQuote).Mul(domain.Hundred).Round(1)
		netRate = totalNet.Div(totalQuote).Mul(domain.Hundred).Round(1)
	}
	unpaidTotal := domain.RoundMoney(totalQuote.Sub(totalReceived))
	if unpaidTotal.LessThan(domain.Zero) {
		unpaidTotal = domain.Zero
	}

	c.JSON(http.StatusOK, gin.H{
		"kpi": gin.H{
			"total_projects":           totalProjects,
			"active_projects":          activeCount,
			"completed_count":          completedCount,
			"collected_projects":       collectedProjects,
			"partial_receipt_projects": partialReceiptProjects,
			"unpaid_projects":          unpaidProjects,
			"received_projects":        receivedProjects,
			"total_quote":              domain.RoundMoney(totalQuote),
			"total_paid_cost":          domain.RoundMoney(totalPaidCost),
			"pending_cost":             domain.RoundMoney(totalPendingCost),
			"total_flex_fee":           domain.RoundMoney(totalFlexFee),
			"total_gross":              domain.RoundMoney(totalGross),
			"gross_rate":               grossRate,
			"total_net":                domain.RoundMoney(totalNet),
			"net_rate":                 netRate,
			"total_received":           domain.RoundMoney(totalReceived),
			"unpaid_total":             unpaidTotal,
			"receipt_rate":             receiptRate,
			"pending_review":           pendingReviewCnt,
			"pending_payment":          pendingPayCnt,
		},
		"monthly_trend": months,
		"departments":   depts,
		"channels":      channelList,
		"alerts":        alerts,
	})
}

// ==================== Excel Import & Export ====================

func (s *Server) ImportLedgerExcel(c *gin.Context) {
	u := middleware.CurrentUser(c)
	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请上传 .xlsx 文件"})
		return
	}
	f, err := file.Open()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "无法读取上传文件"})
		return
	}
	defer f.Close()

	commit := c.PostForm("commit") == "true" || c.Query("commit") == "true"
	var firstDept model.Department
	s.DB.First(&firstDept)

	res, err := service.ParseAndImportLedgerExcel(s.DB, f, commit, u.ID, firstDept.ID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if commit {
		service.WriteAudit(s.DB, u.ID, "excel", "import", "ledger", 0, res, c.ClientIP())
	}
	c.JSON(http.StatusOK, res)
}

func (s *Server) ExportExcel(c *gin.Context) {
	u := middleware.CurrentUser(c)
	exportType := c.Param("type")

	var data []byte
	var filename string
	var err error

	switch exportType {
	case "projects":
		var projects []model.Project
		middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).
			Preload("Department").Preload("Owner").Preload("Customer").Order("id DESC").Find(&projects)
		headers := []string{"项目编号", "项目名称", "客户", "所属小组", "负责人", "立项日期", "项目状态", "当前报价", "已付成本", "在途成本", "灵活就业手续费", "税费", "人员成本", "项目总利润", "项目净利润", "已回款", "回款状态"}
		rows := make([][]any, 0, len(projects))
		for _, p := range projects {
			fin, _, _ := service.ComputeProjectFinancials(s.DB, &p)
			cust, dept, owner := "", "", ""
			if p.Customer != nil {
				cust = p.Customer.Name
			}
			if p.Department != nil {
				dept = p.Department.Name
			}
			if p.Owner != nil {
				owner = p.Owner.RealName
			}
			rows = append(rows, []any{
				p.ProjectCode, p.Name, cust, dept, owner, p.ProjectDate.Format("2006-01-02"), projectStatusCN(p.Status),
				fin.Quote.InexactFloat64(), fin.PaidCost.InexactFloat64(), fin.PendingCost.InexactFloat64(),
				fin.FlexFeeTotal.InexactFloat64(), fin.TaxTotal.InexactFloat64(), fin.HrCostTotal.InexactFloat64(),
				fin.GrossProfit.InexactFloat64(), fin.NetProfit.InexactFloat64(), fin.ReceivedTotal.InexactFloat64(), receiptStatusCN(fin.ReceiptStatus),
			})
		}
		filename = "项目成本利润台账.xlsx"
		data, err = service.ExportStyledSheet("项目总台账", headers, rows)

	case "payments":
		var allowedProjIDs []uint
		middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).Pluck("projects.id", &allowedProjIDs)
		var pays []model.PaymentRequest
		q := s.DB.Preload("Project").Preload("Applicant").Order("id DESC")
		if !u.IsFullAccess() && len(allowedProjIDs) > 0 {
			q = q.Where("project_id IN ?", allowedProjIDs)
		} else if !u.IsFullAccess() {
			q = q.Where("1 = 0")
		}
		q.Find(&pays)
		headers := []string{"申请单号", "项目编号", "项目名称", "供应商", "付款渠道", "付款用途", "付款金额", "手续费", "状态", "申请人", "实际付款日期"}
		rows := make([][]any, 0, len(pays))
		for _, p := range pays {
			pCode, pName, app := "", "", ""
			if p.Project != nil {
				pCode, pName = p.Project.ProjectCode, p.Project.Name
			}
			if p.Applicant != nil {
				app = p.Applicant.RealName
			}
			pd := ""
			if p.PaidDate != nil {
				pd = p.PaidDate.Format("2006-01-02")
			}
			rows = append(rows, []any{
				p.RequestNo, pCode, pName, p.SupplierNameSnapshot, p.ChannelNameSnapshot, p.Purpose,
				p.Amount.InexactFloat64(), p.FlexFeeAmount.InexactFloat64(), paymentStatusCN(p.Status), app, pd,
			})
		}
		filename = "付款明细台账.xlsx"
		data, err = service.ExportStyledSheet("付款明细", headers, rows)

	case "receipts":
		var allowedProjIDs []uint
		middleware.ScopeProjects(s.DB.Model(&model.Project{}), u).Pluck("projects.id", &allowedProjIDs)
		var recs []model.ProjectReceipt
		q := s.DB.Preload("Project.Customer").Preload("Operator").Order("received_at DESC")
		if !u.IsFullAccess() && len(allowedProjIDs) > 0 {
			q = q.Where("project_id IN ?", allowedProjIDs)
		} else if !u.IsFullAccess() {
			q = q.Where("1 = 0")
		}
		q.Find(&recs)
		headers := []string{"项目编号", "项目名称", "客户", "回款金额", "收款日期", "收款方式", "开票状态", "发票号", "备注"}
		rows := make([][]any, 0, len(recs))
		for _, r := range recs {
			pCode, pName, cust := "", "", ""
			if r.Project != nil {
				pCode, pName = r.Project.ProjectCode, r.Project.Name
				if r.Project.Customer != nil {
					cust = r.Project.Customer.Name
				}
			}
			rows = append(rows, []any{
				pCode, pName, cust, r.Amount.InexactFloat64(), r.ReceivedAt.Format("2006-01-02"),
				r.ReceiptMethod, invoiceStatusCN(r.InvoiceStatus), r.InvoiceNo, r.Remark,
			})
		}
		filename = "回款明细台账.xlsx"
		data, err = service.ExportStyledSheet("回款明细", headers, rows)

	case "commissions_monthly", "commissions_quarterly":
		if !u.HasRole(domain.RoleHR, domain.RoleFinance, domain.RoleBoss) {
			c.JSON(http.StatusForbidden, gin.H{"error": "无权导出全员提成表"})
			return
		}
		bType := domain.BatchTypeMemberMonthly
		filename = "月度组员提成发放表.xlsx"
		if exportType == "commissions_quarterly" {
			bType = domain.BatchTypeLeaderQuarterly
			filename = "季度组长提成发放表.xlsx"
		}
		var batches []model.CommissionBatch
		q := s.DB.Preload("Items.User.Department").Preload("Items.Project").Where("batch_type = ?", bType)
		if pk := c.Query("period_key"); pk != "" {
			q = q.Where("period_key = ?", pk)
		}
		q.Order("period_key DESC").Find(&batches)
		headers := []string{"批次号", "结算周期", "所属小组", "员工姓名", "项目编号", "项目名称", "类型", "基数利润", "提成比例", "应发提成", "发放状态", "发放日期", "说明"}
		rows := make([][]any, 0)
		for _, b := range batches {
			for _, it := range b.Items {
				deptName, uName, pCode, pName, pd := "未分组", "", "", "", ""
				if it.User != nil {
					uName = it.User.RealName
					if it.User.Department != nil {
						deptName = it.User.Department.Name
					}
				}
				if it.Project != nil {
					pCode, pName = it.Project.ProjectCode, it.Project.Name
				}
				if it.PayoutDate != nil {
					pd = it.PayoutDate.Format("2006-01-02")
				}
				rows = append(rows, []any{
					b.BatchNo, b.PeriodKey, deptName, uName, pCode, pName, commItemTypeCN(it.ItemType),
					it.BaseProfit.InexactFloat64(), it.Rate.Mul(domain.Hundred).StringFixed(2) + "%",
					it.Amount.InexactFloat64(), payoutStatusCN(it.PayoutStatus), pd, it.Reason,
				})
			}
		}
		data, err = service.ExportStyledSheet("提成明细", headers, rows)

	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "不支持的导出类型"})
		return
	}

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成 Excel 失败"})
		return
	}

	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
}

// ==================== Settings & Admin ====================

func (s *Server) ListDepartments(c *gin.Context) {
	var list []model.Department
	s.DB.Order("id ASC").Find(&list)
	c.JSON(http.StatusOK, gin.H{"items": list})
}

func (s *Server) CreateDepartment(c *gin.Context) {
	var req struct {
		Name string `json:"name" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写小组名称"})
		return
	}
	d := model.Department{Name: strings.TrimSpace(req.Name), Status: "active"}
	if err := s.DB.Create(&d).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "小组名称已存在"})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"department": d})
}

func (s *Server) UpdateDepartment(c *gin.Context) {
	var req struct {
		Name   *string `json:"name"`
		Status *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.Name != nil {
		updates["name"] = strings.TrimSpace(*req.Name)
	}
	if req.Status != nil {
		updates["status"] = *req.Status
	}
	s.DB.Model(&model.Department{}).Where("id = ?", c.Param("id")).Updates(updates)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListUsers(c *gin.Context) {
	var users []model.User
	s.DB.Preload("Roles").Preload("Department").Order("id ASC").Find(&users)
	res := make([]gin.H, 0, len(users))
	for _, u := range users {
		roles := make([]string, 0, len(u.Roles))
		isSales, isLeader := false, false
		for _, r := range u.Roles {
			roles = append(roles, r.RoleCode)
			if r.RoleCode == domain.RoleSales {
				isSales = true
			}
			if r.RoleCode == domain.RoleLeader {
				isLeader = true
			}
		}
		unifiedRate := domain.Zero
		if isLeader {
			unifiedRate = u.LeaderCommissionRate
		} else if isSales {
			unifiedRate = u.MemberCommissionRate
		}
		res = append(res, gin.H{
			"id":                     u.ID,
			"username":               u.Username,
			"real_name":              u.RealName,
			"department_id":          u.DepartmentID,
			"department":             u.Department,
			"roles":                  roles,
			"commission_rate":        unifiedRate,
			"member_commission_rate": u.MemberCommissionRate,
			"leader_commission_rate": u.LeaderCommissionRate,
			"status":                 u.Status,
			"created_at":             u.CreatedAt,
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": res})
}

var usernamePattern = regexp.MustCompile(`^[A-Za-z0-9]{1,20}$`)

func (s *Server) CreateUser(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var req struct {
		Username             string   `json:"username" binding:"required"`
		Password             string   `json:"password" binding:"required,min=6"`
		RealName             string   `json:"real_name" binding:"required"`
		DepartmentID         *uint    `json:"department_id"`
		Roles                []string `json:"roles" binding:"required"`
		CommissionRate       string   `json:"commission_rate"`
		MemberCommissionRate string   `json:"member_commission_rate"`
		LeaderCommissionRate string   `json:"leader_commission_rate"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请完整填写用户名、至少 6 位密码、姓名与角色"})
		return
	}
	uname := strings.TrimSpace(req.Username)
	if !usernamePattern.MatchString(uname) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "登录用户名仅支持大小写字母、数字或手机号，且长度不超过 20 位"})
		return
	}
	// V2 Rule #10: Disallow creating admin (boss) accounts through UI/API
	hasSales, hasLeader := false, false
	cleanRoles := make([]string, 0, len(req.Roles))
	seenRole := make(map[string]bool)
	for _, rc := range req.Roles {
		rc = strings.TrimSpace(rc)
		if rc == "" || seenRole[rc] {
			continue
		}
		if rc == domain.RoleBoss {
			c.JSON(http.StatusForbidden, gin.H{"error": "不允许通过系统创建管理员（老板）账号，管理员账号须由技术人员在数据库中配置"})
			return
		}
		seenRole[rc] = true
		cleanRoles = append(cleanRoles, rc)
		if rc == domain.RoleSales {
			hasSales = true
		}
		if rc == domain.RoleLeader {
			hasLeader = true
		}
	}
	if len(cleanRoles) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请至少分配一个有效角色"})
		return
	}

	hash, _ := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	mRate := domain.Zero
	lRate := domain.Zero
	unifiedStr := strings.TrimSpace(req.CommissionRate)
	if hasSales {
		if unifiedStr != "" {
			mRate, _ = decimal.NewFromString(unifiedStr)
		} else {
			mRate, _ = decimal.NewFromString(strings.TrimSpace(req.MemberCommissionRate))
		}
	}
	if hasLeader {
		if unifiedStr != "" {
			lRate, _ = decimal.NewFromString(unifiedStr)
		} else {
			lRate, _ = decimal.NewFromString(strings.TrimSpace(req.LeaderCommissionRate))
		}
	}

	var u model.User
	err := s.DB.Transaction(func(tx *gorm.DB) error {
		u = model.User{
			Username:             strings.TrimSpace(req.Username),
			PasswordHash:         string(hash),
			RealName:             strings.TrimSpace(req.RealName),
			DepartmentID:         req.DepartmentID,
			MemberCommissionRate: mRate,
			LeaderCommissionRate: lRate,
			Status:               "active",
		}
		if err := tx.Create(&u).Error; err != nil {
			return err
		}
		for _, rc := range cleanRoles {
			if err := tx.Create(&model.UserRole{UserID: u.ID, RoleCode: rc}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "创建用户失败，用户名可能已存在"})
		return
	}
	service.WriteAudit(s.DB, op.ID, "user", "create", "user", u.ID, gin.H{"username": u.Username, "roles": cleanRoles}, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"user_id": u.ID})
}

func (s *Server) UpdateUser(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var u model.User
	if err := s.DB.Preload("Roles").First(&u, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "用户不存在"})
		return
	}
	var req struct {
		RealName             *string   `json:"real_name"`
		DepartmentID         *uint     `json:"department_id"`
		Roles                *[]string `json:"roles"`
		CommissionRate       *string   `json:"commission_rate"`
		MemberCommissionRate *string   `json:"member_commission_rate"`
		LeaderCommissionRate *string   `json:"leader_commission_rate"`
		Status               *string   `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}

	// Determine effective roles (existing or incoming)
	wasBoss := false
	effRoles := make(map[string]bool)
	for _, r := range u.Roles {
		effRoles[r.RoleCode] = true
		if r.RoleCode == domain.RoleBoss {
			wasBoss = true
		}
	}

	var nextRoles []string
	if op.HasRole(domain.RoleBoss) && req.Roles != nil {
		effRoles = make(map[string]bool)
		for _, rc := range *req.Roles {
			rc = strings.TrimSpace(rc)
			if rc == "" || effRoles[rc] {
				continue
			}
			// V2 Rule #10: Cannot newly grant boss role via API
			if rc == domain.RoleBoss && !wasBoss {
				c.JSON(http.StatusForbidden, gin.H{"error": "不允许通过页面分配管理员（老板）角色"})
				return
			}
			effRoles[rc] = true
			nextRoles = append(nextRoles, rc)
		}
		if wasBoss && !effRoles[domain.RoleBoss] {
			// Preserve existing DB-configured boss role unless modified directly in DB
			effRoles[domain.RoleBoss] = true
			nextRoles = append(nextRoles, domain.RoleBoss)
		}
		if len(nextRoles) == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "请至少保留一个有效角色"})
			return
		}
	}

	updates := map[string]any{}
	// Unified commission_rate maps to sales/leader rate according to effective role
	if req.CommissionRate != nil {
		if v, err := decimal.NewFromString(strings.TrimSpace(*req.CommissionRate)); err == nil {
			if effRoles[domain.RoleSales] {
				updates["member_commission_rate"] = v
			} else {
				updates["member_commission_rate"] = domain.Zero
			}
			if effRoles[domain.RoleLeader] {
				updates["leader_commission_rate"] = v
			} else {
				updates["leader_commission_rate"] = domain.Zero
			}
		}
	}
	// Backwards-compatible explicit fields: only store member rate for sales, leader rate for leader
	if req.MemberCommissionRate != nil {
		if effRoles[domain.RoleSales] {
			if v, err := decimal.NewFromString(strings.TrimSpace(*req.MemberCommissionRate)); err == nil {
				updates["member_commission_rate"] = v
			}
		} else {
			updates["member_commission_rate"] = domain.Zero
		}
	}
	if req.LeaderCommissionRate != nil {
		if effRoles[domain.RoleLeader] {
			if v, err := decimal.NewFromString(strings.TrimSpace(*req.LeaderCommissionRate)); err == nil {
				updates["leader_commission_rate"] = v
			}
		} else {
			updates["leader_commission_rate"] = domain.Zero
		}
	}
	if op.HasRole(domain.RoleBoss) {
		if req.RealName != nil && strings.TrimSpace(*req.RealName) != "" {
			updates["real_name"] = strings.TrimSpace(*req.RealName)
		}
		if req.DepartmentID != nil {
			if *req.DepartmentID == 0 {
				updates["department_id"] = nil
			} else {
				updates["department_id"] = *req.DepartmentID
			}
		}
		if req.Status != nil {
			updates["status"] = *req.Status
		}
	}

	_ = s.DB.Transaction(func(tx *gorm.DB) error {
		if len(updates) > 0 {
			tx.Model(&u).Updates(updates)
		}
		if op.HasRole(domain.RoleBoss) && req.Roles != nil {
			tx.Where("user_id = ?", u.ID).Delete(&model.UserRole{})
			for _, rc := range nextRoles {
				tx.Create(&model.UserRole{UserID: u.ID, RoleCode: rc})
			}
		}
		return nil
	})

	// Plan 3: Immediately revoke all Redis tokens if account is disabled
	if req.Status != nil && *req.Status != "active" && s.Tokens != nil {
		_ = s.Tokens.RevokeAllUserTokens(c.Request.Context(), u.ID)
	}

	service.WriteAudit(s.DB, op.ID, "user", "update", "user", u.ID, updates, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ResetUserPassword(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var req struct {
		NewPassword string `json:"new_password" binding:"required,min=6"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "新密码至少 6 位"})
		return
	}
	targetID := parseUintParam(c.Param("id"))
	hash, _ := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	s.DB.Model(&model.User{}).Where("id = ?", targetID).Update("password_hash", string(hash))

	// Plan 3: Immediately kick all active sessions of the user whose password was reset
	if s.Tokens != nil && targetID > 0 {
		_ = s.Tokens.RevokeAllUserTokens(c.Request.Context(), targetID)
	}

	service.WriteAudit(s.DB, op.ID, "user", "reset_password", "user", targetID, gin.H{"revoked_all_sessions": true}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListChannels(c *gin.Context) {
	var list []model.PaymentChannel
	s.DB.Order("sort_order ASC, id ASC").Find(&list)
	c.JSON(http.StatusOK, gin.H{"items": list})
}

func (s *Server) CreateChannel(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var req struct {
		Name             string `json:"name" binding:"required"`
		FeeRate          string `json:"fee_rate"`
		IsFlexEmployment bool   `json:"is_flex_employment"`
		SortOrder        int    `json:"sort_order"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写渠道名称"})
		return
	}
	rate := domain.Zero
	if req.IsFlexEmployment {
		rate, _ = decimal.NewFromString(strings.TrimSpace(req.FeeRate))
	}
	ch := model.PaymentChannel{
		Name: strings.TrimSpace(req.Name), FeeRate: rate, IsFlexEmployment: req.IsFlexEmployment,
		SortOrder: req.SortOrder, Status: "active",
	}
	if err := s.DB.Create(&ch).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "渠道名称已存在"})
		return
	}
	service.WriteAudit(s.DB, op.ID, "settings", "create_channel", "payment_channel", ch.ID, ch, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"channel": ch})
}

func (s *Server) UpdateChannel(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var req struct {
		Name             *string `json:"name"`
		FeeRate          *string `json:"fee_rate"`
		IsFlexEmployment *bool   `json:"is_flex_employment"`
		Status           *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.Name != nil {
		updates["name"] = strings.TrimSpace(*req.Name)
	}
	if req.IsFlexEmployment != nil {
		updates["is_flex_employment"] = *req.IsFlexEmployment
		if !*req.IsFlexEmployment {
			updates["fee_rate"] = domain.Zero
		}
	}
	if req.FeeRate != nil && (req.IsFlexEmployment == nil || *req.IsFlexEmployment) {
		if r, err := decimal.NewFromString(strings.TrimSpace(*req.FeeRate)); err == nil {
			updates["fee_rate"] = r
		}
	}
	if req.Status != nil {
		updates["status"] = *req.Status
	}
	s.DB.Model(&model.PaymentChannel{}).Where("id = ?", c.Param("id")).Updates(updates)
	service.WriteAudit(s.DB, op.ID, "settings", "update_channel", "payment_channel", parseUintParam(c.Param("id")), updates, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListTaxRules(c *gin.Context) {
	var list []model.TaxRule
	s.DB.Order("sort_order ASC, id ASC").Find(&list)
	c.JSON(http.StatusOK, gin.H{"items": list})
}

func (s *Server) CreateTaxRule(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var req struct {
		Name           string `json:"name" binding:"required"`
		TaxRate        string `json:"tax_rate" binding:"required"`
		BaseType       string `json:"base_type"`
		ChannelIDsJSON string `json:"channel_ids_json"`
		IsEnabled      bool   `json:"is_enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请完整填写税项名称与税率"})
		return
	}
	rate, err := decimal.NewFromString(strings.TrimSpace(req.TaxRate))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "税率格式错误"})
		return
	}
	// V2 Rule #5: Tax base is always paid cost (all_cost)
	rule := model.TaxRule{
		Name: strings.TrimSpace(req.Name), TaxRate: rate, BaseType: domain.TaxBaseAllCost,
		ChannelIDsJSON: defaultJSON(req.ChannelIDsJSON), IsEnabled: req.IsEnabled,
	}
	s.DB.Create(&rule)
	service.WriteAudit(s.DB, op.ID, "settings", "create_tax_rule", "tax_rule", rule.ID, rule, c.ClientIP())
	c.JSON(http.StatusCreated, gin.H{"tax_rule": rule})
}

func (s *Server) UpdateTaxRule(c *gin.Context) {
	op := middleware.CurrentUser(c)
	var req struct {
		Name           *string `json:"name"`
		TaxRate        *string `json:"tax_rate"`
		BaseType       *string `json:"base_type"`
		ChannelIDsJSON *string `json:"channel_ids_json"`
		IsEnabled      *bool   `json:"is_enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{
		"base_type": domain.TaxBaseAllCost,
	}
	if req.Name != nil {
		updates["name"] = strings.TrimSpace(*req.Name)
	}
	if req.TaxRate != nil {
		if r, err := decimal.NewFromString(strings.TrimSpace(*req.TaxRate)); err == nil {
			updates["tax_rate"] = r
		}
	}
	if req.ChannelIDsJSON != nil {
		updates["channel_ids_json"] = *req.ChannelIDsJSON
	}
	if req.IsEnabled != nil {
		updates["is_enabled"] = *req.IsEnabled
	}
	s.DB.Model(&model.TaxRule{}).Where("id = ?", c.Param("id")).Updates(updates)
	service.WriteAudit(s.DB, op.ID, "settings", "update_tax_rule", "tax_rule", parseUintParam(c.Param("id")), updates, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) DeleteTaxRule(c *gin.Context) {
	op := middleware.CurrentUser(c)
	s.DB.Delete(&model.TaxRule{}, c.Param("id"))
	service.WriteAudit(s.DB, op.ID, "settings", "delete_tax_rule", "tax_rule", parseUintParam(c.Param("id")), gin.H{}, c.ClientIP())
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListReceiptMethods(c *gin.Context) {
	var list []model.ReceiptMethod
	s.DB.Order("sort_order ASC, id ASC").Find(&list)
	c.JSON(http.StatusOK, gin.H{"items": list})
}

func (s *Server) CreateReceiptMethod(c *gin.Context) {
	var req struct {
		Name string `json:"name" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写收款方式名称"})
		return
	}
	m := model.ReceiptMethod{Name: strings.TrimSpace(req.Name), Status: "active"}
	if err := s.DB.Create(&m).Error; err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "名称已存在"})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"method": m})
}

func (s *Server) UpdateReceiptMethod(c *gin.Context) {
	var req struct {
		Name   *string `json:"name"`
		Status *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	updates := map[string]any{}
	if req.Name != nil {
		updates["name"] = strings.TrimSpace(*req.Name)
	}
	if req.Status != nil {
		updates["status"] = *req.Status
	}
	s.DB.Model(&model.ReceiptMethod{}).Where("id = ?", c.Param("id")).Updates(updates)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListWebhooks(c *gin.Context) {
	var list []model.WebhookConfig
	s.DB.Order("id ASC").Find(&list)
	c.JSON(http.StatusOK, gin.H{"items": list})
}

func (s *Server) SaveWebhook(c *gin.Context) {
	var req struct {
		ID         uint   `json:"id"`
		Name       string `json:"name" binding:"required"`
		Provider   string `json:"provider" binding:"required"`
		WebhookURL string `json:"webhook_url" binding:"required"`
		EventsJSON string `json:"events_json"`
		IsEnabled  bool   `json:"is_enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请填写 Webhook 名称与地址"})
		return
	}
	wh := model.WebhookConfig{
		ID: req.ID, Name: req.Name, Provider: req.Provider,
		WebhookURL: req.WebhookURL, EventsJSON: defaultJSON(req.EventsJSON), IsEnabled: req.IsEnabled,
	}
	if wh.ID > 0 {
		s.DB.Save(&wh)
	} else {
		s.DB.Create(&wh)
	}
	c.JSON(http.StatusOK, gin.H{"webhook": wh})
}

func (s *Server) TestWebhook(c *gin.Context) {
	var wh model.WebhookConfig
	if err := s.DB.First(&wh, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "配置不存在"})
		return
	}
	if err := service.SendTestWebhook(wh.Provider, wh.WebhookURL); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "发送失败: " + err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) ListAuditLogs(c *gin.Context) {
	var logs []model.AuditLog
	q := s.DB.Preload("Operator").Order("id DESC").Limit(100)
	if mod := c.Query("module"); mod != "" && mod != "all" {
		q = q.Where("module = ?", mod)
	}
	q.Find(&logs)
	c.JSON(http.StatusOK, gin.H{"items": logs})
}

func projectStatusCN(s string) string {
	switch s {
	case domain.ProjectStatusActive:
		return "执行中"
	case domain.ProjectStatusCompleted:
		return "已完成"
	case domain.ProjectStatusCancelled:
		return "已取消"
	default:
		return s
	}
}

func receiptStatusCN(s string) string {
	switch s {
	case domain.ReceiptStatusUnpaid:
		return "未回款"
	case domain.ReceiptStatusPartial:
		return "部分回款"
	case domain.ReceiptStatusFull:
		return "已全额回款"
	default:
		return s
	}
}

func paymentStatusCN(s string) string {
	switch s {
	case domain.PaymentStatusDraft:
		return "待提交"
	case domain.PaymentStatusPendingReview:
		return "待审核"
	case domain.PaymentStatusPendingPayment:
		return "待付款"
	case domain.PaymentStatusPaid:
		return "已付款"
	case domain.PaymentStatusVoid:
		return "已作废"
	default:
		return s
	}
}

func invoiceStatusCN(s string) string {
	switch s {
	case "unbilled":
		return "未开票"
	case "special_vat":
		return "已开专票"
	case "normal_vat":
		return "已开普票"
	default:
		return s
	}
}

func commItemTypeCN(s string) string {
	switch s {
	case domain.CommissionItemTypeAuto:
		return "项目自动计提"
	case domain.CommissionItemTypeManual:
		return "手工补扣"
	default:
		return s
	}
}

func payoutStatusCN(s string) string {
	switch s {
	case domain.PayoutStatusUnpaid:
		return "待发放"
	case domain.PayoutStatusPaid:
		return "已发放"
	default:
		return s
	}
}
