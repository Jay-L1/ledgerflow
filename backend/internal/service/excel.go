package service

import (
	"bytes"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"
	"gorm.io/gorm"
)

type ImportIssue struct {
	Sheet   string `json:"sheet"`
	Row     int    `json:"row"`
	Level   string `json:"level"` // error | warning
	Message string `json:"message"`
}

type ImportDryRunResult struct {
	ProjectRowsFound   int           `json:"project_rows_found"`
	ProjectRowsValid   int           `json:"project_rows_valid"`
	PaymentRowsFound   int           `json:"payment_rows_found"`
	PaymentRowsValid   int           `json:"payment_rows_valid"`
	NewCustomersFound  []string      `json:"new_customers_found"`
	Issues             []ImportIssue `json:"issues"`
	CanCommit          bool          `json:"can_commit"`
	ImportedProjects   int           `json:"imported_projects,omitempty"`
	ImportedPayments   int           `json:"imported_payments,omitempty"`
}

func ParseAndImportLedgerExcel(gdb *gorm.DB, r io.Reader, commit bool, operatorID uint, defaultDeptID uint) (*ImportDryRunResult, error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, fmt.Errorf("无法解析 Excel 文件: %w", err)
	}
	defer f.Close()

	res := &ImportDryRunResult{
		NewCustomersFound: []string{},
		Issues:            []ImportIssue{},
	}

	// Build lookup maps
	var existingCustomers []model.Customer
	gdb.Find(&existingCustomers)
	custMap := make(map[string]*model.Customer)
	for i := range existingCustomers {
		custMap[strings.TrimSpace(existingCustomers[i].Name)] = &existingCustomers[i]
	}

	var users []model.User
	gdb.Find(&users)
	userByName := make(map[string]*model.User)
	for i := range users {
		userByName[strings.TrimSpace(users[i].RealName)] = &users[i]
	}

	var channels []model.PaymentChannel
	gdb.Find(&channels)
	chByName := make(map[string]*model.PaymentChannel)
	for i := range channels {
		chByName[strings.TrimSpace(channels[i].Name)] = &channels[i]
	}

	var existingProjects []model.Project
	gdb.Find(&existingProjects)
	legacyProjMap := make(map[string]*model.Project)
	for i := range existingProjects {
		if existingProjects[i].LegacyCode != "" {
			legacyProjMap[existingProjects[i].LegacyCode] = &existingProjects[i]
		}
		legacyProjMap[existingProjects[i].ProjectCode] = &existingProjects[i]
	}

	sheets := f.GetSheetList()
	projectSheet := ""
	paymentSheet := ""
	for _, s := range sheets {
		if strings.Contains(s, "项目主台账") || strings.Contains(s, "项目") && projectSheet == "" && !strings.Contains(s, "汇总") {
			projectSheet = s
		}
		if strings.Contains(s, "付款") {
			paymentSheet = s
		}
	}
	if projectSheet == "" && len(sheets) > 0 {
		projectSheet = sheets[0]
	}

	type parsedProj struct {
		LegacyCode string
		Name       string
		OwnerName  string
		CustName   string
		Status     string
		Quote      decimal.Decimal
		Date       time.Time
		GroupChat  string
		Row        int
	}
	var validProjs []parsedProj
	seenLegacy := make(map[string]int)
	newCustSet := make(map[string]bool)

	if projectSheet != "" {
		rows, err := f.GetRows(projectSheet)
		if err != nil {
			return nil, err
		}
		for idx, row := range rows {
			if idx == 0 {
				continue // header
			}
			get := func(i int) string {
				if i < len(row) {
					return strings.TrimSpace(row[i])
				}
				return ""
			}
			code := get(0)
			name := get(1)
			if code == "" && name == "" {
				continue
			}
			res.ProjectRowsFound++
			rowNum := idx + 1
			if name == "" {
				res.Issues = append(res.Issues, ImportIssue{Sheet: projectSheet, Row: rowNum, Level: "error", Message: "项目名称为空，跳过该行"})
				continue
			}
			if code != "" {
				if firstRow, dup := seenLegacy[code]; dup {
					res.Issues = append(res.Issues, ImportIssue{Sheet: projectSheet, Row: rowNum, Level: "warning", Message: fmt.Sprintf("原项目编号「%s」与第 %d 行重复，导入时系统将自动分配唯一新编号", code, firstRow)})
				} else {
					seenLegacy[code] = rowNum
				}
			}
			custName := get(3)
			if custName == "" {
				custName = "未命名客户"
				res.Issues = append(res.Issues, ImportIssue{Sheet: projectSheet, Row: rowNum, Level: "warning", Message: "客户名称为空，默认归类至「未命名客户」"})
			}
			if _, ok := custMap[custName]; !ok && !newCustSet[custName] {
				newCustSet[custName] = true
				res.NewCustomersFound = append(res.NewCustomersFound, custName)
			}
			quoteStr := get(5)
			quote := decimal.Zero
			if quoteStr == "" {
				res.Issues = append(res.Issues, ImportIssue{Sheet: projectSheet, Row: rowNum, Level: "warning", Message: "报价为空，将默认导入为 0.00"})
			} else {
				q, err := decimal.NewFromString(strings.ReplaceAll(quoteStr, ",", ""))
				if err != nil {
					res.Issues = append(res.Issues, ImportIssue{Sheet: projectSheet, Row: rowNum, Level: "error", Message: fmt.Sprintf("报价「%s」不是合法数字", quoteStr)})
					continue
				}
				quote = q.Round(2)
			}

			status := domain.ProjectStatusActive
			if get(4) == "已完成" {
				status = domain.ProjectStatusCompleted
			}
			pDate := parseFlexibleDate(get(9))
			validProjs = append(validProjs, parsedProj{
				LegacyCode: code,
				Name:       name,
				OwnerName:  get(2),
				CustName:   custName,
				Status:     status,
				Quote:      quote,
				Date:       pDate,
				GroupChat:  get(12),
				Row:        rowNum,
			})
		}
	}
	res.ProjectRowsValid = len(validProjs)

	type parsedPay struct {
		PayDate      time.Time
		LegacyCode   string
		Amount       decimal.Decimal
		SupplierName string
		ChannelName  string
		Applicant    string
		Remark       string
		Row          int
	}
	var validPays []parsedPay

	if paymentSheet != "" {
		rows, err := f.GetRows(paymentSheet)
		if err == nil {
			for idx, row := range rows {
				if idx == 0 {
					continue
				}
				get := func(i int) string {
					if i < len(row) {
						return strings.TrimSpace(row[i])
					}
					return ""
				}
				projCode := get(2)
				amtStr := get(3)
				if projCode == "" && amtStr == "" {
					continue
				}
				res.PaymentRowsFound++
				rowNum := idx + 1
				amt, err := decimal.NewFromString(strings.ReplaceAll(amtStr, ",", ""))
				if err != nil || amt.LessThanOrEqual(decimal.Zero) {
					res.Issues = append(res.Issues, ImportIssue{Sheet: paymentSheet, Row: rowNum, Level: "error", Message: fmt.Sprintf("付款金额「%s」无效", amtStr)})
					continue
				}
				chName := get(6)
				if strings.ContainsAny(chName, "+/、") {
					res.Issues = append(res.Issues, ImportIssue{Sheet: paymentSheet, Row: rowNum, Level: "error", Message: fmt.Sprintf("付款方式「%s」为多渠道混写，请拆分为单渠道后再导入以准确计算手续费", chName)})
					continue
				}
				if chName == "" {
					chName = "其他对私渠道"
					res.Issues = append(res.Issues, ImportIssue{Sheet: paymentSheet, Row: rowNum, Level: "warning", Message: "付款方式为空，默认映射为「其他对私渠道」"})
				}
				switch chName {
				case "云平台":
					chName = "云账户"
				case "对公", "对公开票":
					chName = "对公转账"
				case "对私":
					chName = "其他对私渠道"
				}
				if _, ok := chByName[chName]; !ok {
					res.Issues = append(res.Issues, ImportIssue{Sheet: paymentSheet, Row: rowNum, Level: "warning", Message: fmt.Sprintf("未匹配付款渠道「%s」，将映射为「其他对私渠道」", chName)})
					chName = "其他对私渠道"
				}
				supName := get(4)
				if supName == "" {
					supName = "历史供应商"
				}
				validPays = append(validPays, parsedPay{
					PayDate:      parseFlexibleDate(get(1)),
					LegacyCode:   projCode,
					Amount:       amt.Round(2),
					SupplierName: supName,
					ChannelName:  chName,
					Applicant:    get(7),
					Remark:       get(10),
					Row:          rowNum,
				})
			}
		}
	}
	res.PaymentRowsValid = len(validPays)
	res.CanCommit = res.ProjectRowsValid > 0 || res.PaymentRowsValid > 0

	if !commit || !res.CanCommit {
		return res, nil
	}

	err = gdb.Transaction(func(tx *gorm.DB) error {
		// Create new customers
		for cname := range newCustSet {
			c := model.Customer{Name: cname, Status: "active"}
			if err := tx.Create(&c).Error; err != nil {
				return err
			}
			custMap[cname] = &c
		}

		// Import projects
		for _, pp := range validProjs {
			code, err := domain.GenerateProjectCode(pp.Date)
			if err != nil {
				return err
			}
			ownerID := operatorID
			deptID := defaultDeptID
			if u, ok := userByName[pp.OwnerName]; ok {
				ownerID = u.ID
				if u.DepartmentID != nil {
					deptID = *u.DepartmentID
				}
			}
			proj := model.Project{
				ProjectCode:   code,
				LegacyCode:    pp.LegacyCode,
				Name:          pp.Name,
				DepartmentID:  deptID,
				OwnerID:       ownerID,
				CustomerID:    custMap[pp.CustName].ID,
				GroupChatName: pp.GroupChat,
				ProjectDate:   pp.Date,
				CurrentQuote:  pp.Quote,
				Status:        pp.Status,
			}
			if pp.Status == domain.ProjectStatusCompleted {
				now := time.Now()
				proj.CompletedAt = &now
				proj.CompletedBy = &operatorID
			}
			if err := tx.Create(&proj).Error; err != nil {
				return err
			}
			if pp.LegacyCode != "" {
				legacyProjMap[pp.LegacyCode] = &proj
			}
			res.ImportedProjects++
		}

		// Import historical paid payments
		for idx, pay := range validPays {
			proj, ok := legacyProjMap[pay.LegacyCode]
			if !ok {
				continue
			}
			ch := chByName[pay.ChannelName]
			if ch == nil {
				continue
			}
			acc := model.ProjectPaymentAccount{
				ProjectID:    proj.ID,
				SupplierName: pay.SupplierName,
				ChannelID:    ch.ID,
				Status:       "active",
			}
			_ = tx.Where("project_id = ? AND supplier_name = ? AND channel_id = ?", proj.ID, pay.SupplierName, ch.ID).FirstOrCreate(&acc).Error

			appID := operatorID
			if u, ok := userByName[pay.Applicant]; ok {
				appID = u.ID
			}
			fee := domain.RoundMoney(pay.Amount.Mul(ch.FeeRate))
			pd := pay.PayDate
			req := model.PaymentRequest{
				RequestNo:              fmt.Sprintf("IMP-%s-%04d", time.Now().Format("20060102150405"), idx+1),
				ProjectID:              proj.ID,
				PaymentAccountID:       acc.ID,
				SupplierNameSnapshot:   pay.SupplierName,
				ChannelID:              ch.ID,
				ChannelNameSnapshot:    ch.Name,
				ChannelFeeRateSnapshot: ch.FeeRate,
				Purpose:                "历史台账导入付款",
				Amount:                 pay.Amount,
				FlexFeeAmount:          fee,
				Remark:                 pay.Remark,
				Status:                 domain.PaymentStatusPaid,
				ApplicantID:            appID,
				SubmittedAt:            &pd,
				PaidDate:               &pd,
				PaidBy:                 &operatorID,
			}
			if err := tx.Create(&req).Error; err != nil {
				return err
			}
			res.ImportedPayments++
		}
		return nil
	})
	return res, err
}

func parseFlexibleDate(s string) time.Time {
	s = strings.TrimSpace(s)
	layouts := []string{"2006-01-02", "2006/01/02", "2006-1-2", "2006/1/2", "2006-01-02 15:04:05", "01-02-06"}
	for _, l := range layouts {
		if t, err := time.ParseInLocation(l, s, time.Local); err == nil {
			return t
		}
	}
	return time.Now()
}

// ExportStyledSheet builds an Excel workbook from headers & rows cleanly.
func ExportStyledSheet(sheetName string, headers []string, rows [][]any) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	defaultSheet := f.GetSheetName(0)
	_ = f.SetSheetName(defaultSheet, sheetName)

	headerStyle, _ := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "#18202C", Size: 11},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"#EEF4FB"}, Pattern: 1},
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"},
		Border: []excelize.Border{
			{Type: "bottom", Color: "#CBD5E1", Style: 1},
		},
	})

	for i, h := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		_ = f.SetCellValue(sheetName, cell, h)
		_ = f.SetCellStyle(sheetName, cell, cell, headerStyle)
		colName, _ := excelize.ColumnNumberToName(i + 1)
		_ = f.SetColWidth(sheetName, colName, colName, 16)
	}
	_ = f.SetRowHeight(sheetName, 1, 24)

	for rIdx, row := range rows {
		for cIdx, val := range row {
			cell, _ := excelize.CoordinatesToCellName(cIdx+1, rIdx+2)
			_ = f.SetCellValue(sheetName, cell, val)
		}
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
