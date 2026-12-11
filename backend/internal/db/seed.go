package db

import (
	"encoding/json"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/shopspring/decimal"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

func dec(s string) decimal.Decimal {
	v, _ := decimal.NewFromString(s)
	return v
}

// migrateLegacyChannels smoothly migrates older channel names (对公/对公开票/对私)
// to the canonical 5-channel set without breaking existing foreign keys.
func migrateLegacyChannels(gdb *gorm.DB) error {
	mergeOrRename := func(oldName, newName string) error {
		var oldCh model.PaymentChannel
		if err := gdb.Where("name = ?", oldName).First(&oldCh).Error; err != nil {
			return nil // legacy channel does not exist
		}
		var newCh model.PaymentChannel
		if err := gdb.Where("name = ?", newName).First(&newCh).Error; err == gorm.ErrRecordNotFound {
			if err := gdb.Model(&oldCh).Update("name", newName).Error; err != nil {
				return err
			}
			gdb.Model(&model.PaymentRequest{}).Where("channel_id = ?", oldCh.ID).Update("channel_name_snapshot", newName)
			return nil
		} else if err != nil {
			return err
		}
		// Both exist: reassign all references from oldCh -> newCh and delete oldCh
		gdb.Model(&model.ProjectPaymentAccount{}).Where("channel_id = ?", oldCh.ID).Update("channel_id", newCh.ID)
		gdb.Model(&model.PaymentRequest{}).Where("channel_id = ?", oldCh.ID).Updates(map[string]any{
			"channel_id":            newCh.ID,
			"channel_name_snapshot": newName,
		})
		gdb.Model(&model.Supplier{}).Where("default_channel_id = ?", oldCh.ID).Update("default_channel_id", newCh.ID)
		return gdb.Delete(&oldCh).Error
	}

	if err := mergeOrRename("对公", "对公转账"); err != nil {
		return err
	}
	if err := mergeOrRename("对公开票", "对公转账"); err != nil {
		return err
	}
	if err := mergeOrRename("对私", "其他对私渠道"); err != nil {
		return err
	}
	return nil
}

// SeedDefaults ensures core lookup dictionaries (payment channels, tax rules, receipt methods) exist.
func SeedDefaults(gdb *gorm.DB) error {
	if err := migrateLegacyChannels(gdb); err != nil {
		return err
	}

	channels := []model.PaymentChannel{
		{Name: "对公转账", FeeRate: dec("0.0000"), IsFlexEmployment: false, SortOrder: 1, Status: "active"},
		{Name: "云账户", FeeRate: dec("0.0580"), IsFlexEmployment: true, SortOrder: 2, Status: "active"},
		{Name: "支付宝", FeeRate: dec("0.0000"), IsFlexEmployment: false, SortOrder: 3, Status: "active"},
		{Name: "微信", FeeRate: dec("0.0000"), IsFlexEmployment: false, SortOrder: 4, Status: "active"},
		{Name: "其他对私渠道", FeeRate: dec("0.0000"), IsFlexEmployment: false, SortOrder: 5, Status: "active"},
	}
	for _, ch := range channels {
		var existing model.PaymentChannel
		if err := gdb.Where("name = ?", ch.Name).First(&existing).Error; err == gorm.ErrRecordNotFound {
			if err := gdb.Create(&ch).Error; err != nil {
				return err
			}
		} else if err == nil && existing.SortOrder != ch.SortOrder {
			gdb.Model(&existing).Update("sort_order", ch.SortOrder)
		}
	}

	var taxCount int64
	gdb.Model(&model.TaxRule{}).Count(&taxCount)
	if taxCount == 0 {
		rules := []model.TaxRule{
			{Name: "专票增值税", TaxRate: dec("0.0600"), BaseType: domain.TaxBaseAllCost, ChannelIDsJSON: "[]", IsEnabled: true, SortOrder: 1},
			{Name: "附加税", TaxRate: dec("0.0600"), BaseType: domain.TaxBaseAllCost, ChannelIDsJSON: "[]", IsEnabled: true, SortOrder: 2},
		}
		if err := gdb.Create(&rules).Error; err != nil {
			return err
		}
	}

	methods := []model.ReceiptMethod{
		{Name: "对公转账", SortOrder: 1, Status: "active"},
		{Name: "银行转账", SortOrder: 2, Status: "active"},
		{Name: "支付宝", SortOrder: 3, Status: "active"},
		{Name: "微信", SortOrder: 4, Status: "active"},
	}
	for _, m := range methods {
		var existing model.ReceiptMethod
		if err := gdb.Where("name = ?", m.Name).First(&existing).Error; err == gorm.ErrRecordNotFound {
			if err := gdb.Create(&m).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

// SeedDemoData populates 5 role accounts and realistic sample ledger data if no users exist yet.
func SeedDemoData(gdb *gorm.DB) error {
	if err := SeedDefaults(gdb); err != nil {
		return err
	}
	var userCount int64
	gdb.Model(&model.User{}).Count(&userCount)
	if userCount > 0 {
		return nil
	}

	pwHashBytes, err := bcrypt.GenerateFromPassword([]byte("123456"), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	pwHash := string(pwHashBytes)

	dept1 := model.Department{Name: "业务一组", Status: "active"}
	dept2 := model.Department{Name: "业务二组", Status: "active"}
	gdb.Create(&dept1)
	gdb.Create(&dept2)

	createUser := func(username, realName string, deptID *uint, mRate, lRate string, roles ...string) model.User {
		u := model.User{
			Username:             username,
			PasswordHash:         pwHash,
			RealName:             realName,
			DepartmentID:         deptID,
			MemberCommissionRate: dec(mRate),
			LeaderCommissionRate: dec(lRate),
			Status:               "active",
		}
		gdb.Create(&u)
		for _, r := range roles {
			gdb.Create(&model.UserRole{UserID: u.ID, RoleCode: r})
		}
		return u
	}

	boss := createUser("boss", "成老师", nil, "0.0000", "0.0000", domain.RoleBoss, domain.RoleFinance)
	finance := createUser("finance", "林财务", nil, "0.0000", "0.0000", domain.RoleFinance)
	hr := createUser("hr", "陈人事", nil, "0.0000", "0.0000", domain.RoleHR)
	leader1 := createUser("leader", "暮色", &dept1.ID, "0.1000", "0.1500", domain.RoleLeader)
	leader2 := createUser("leader2", "橙子", &dept2.ID, "0.1000", "0.1500", domain.RoleLeader)
	sales1 := createUser("sales", "晓晓", &dept1.ID, "0.1000", "0.0000", domain.RoleSales)
	sales2 := createUser("sales2", "百万", &dept1.ID, "0.0800", "0.0000", domain.RoleSales)
	sales3 := createUser("sales3", "柚子", &dept2.ID, "0.1000", "0.0000", domain.RoleSales)

	var chCloud, chCorp, chAlipay model.PaymentChannel
	gdb.Where("name = ?", "云账户").First(&chCloud)
	gdb.Where("name = ?", "对公转账").First(&chCorp)
	gdb.Where("name = ?", "支付宝").First(&chAlipay)

	custHeyi := model.Customer{Name: "合屹", CompanyName: "上海合屹动漫文化有限公司", ContactInfo: "商务对接群"}
	custAide := model.Customer{Name: "爱德", CompanyName: "爱德传媒有限公司", ContactInfo: "爱德@慎才思"}
	custWeimeng := model.Customer{Name: "微梦", CompanyName: "微梦互动传媒有限公司", ContactInfo: "阿杜内容加热"}
	custXinghe := model.Customer{Name: "星河文化", CompanyName: "北京星河文化传媒有限公司"}
	custZhongxing := model.Customer{Name: "众行", CompanyName: "众行营销有限公司"}
	custNiannian := model.Customer{Name: "年年有娱", CompanyName: "年年有娱文化传播有限公司"}
	gdb.Create(&custHeyi)
	gdb.Create(&custAide)
	gdb.Create(&custWeimeng)
	gdb.Create(&custXinghe)
	gdb.Create(&custZhongxing)
	gdb.Create(&custNiannian)

	supBlogger := model.Supplier{Name: "博主批量结款", Category: "博主", DefaultChannelID: &chCloud.ID, AccountInfo: "云账户批量发放"}
	supWumao := model.Supplier{Name: "五毛一锤", Category: "渠道", DefaultChannelID: &chCloud.ID, AccountInfo: "云账户签约主体"}
	supHanbao := model.Supplier{Name: "汉堡（顺栗文化工作室）", Category: "渠道", DefaultChannelID: &chCorp.ID, AccountInfo: "佛山市三水区顺栗文化传媒工作室（个人独资） · 招行佛山支行"}
	supLaoxu := model.Supplier{Name: "老徐", Category: "渠道", DefaultChannelID: &chCorp.ID, AccountInfo: "老徐视频号对公账户"}
	gdb.Create(&supBlogger)
	gdb.Create(&supWumao)
	gdb.Create(&supHanbao)
	gdb.Create(&supLaoxu)

	// Project 1: Active, partial receipt, pending payment + paid payments
	p1 := model.Project{
		ProjectCode:   "20261004A8K2M9P1",
		LegacyCode:    "0173mq2",
		Name:          "《迷墙》视频号征稿",
		DepartmentID:  dept1.ID,
		OwnerID:       leader1.ID,
		CustomerID:    custHeyi.ID,
		GroupChatName: "慎才思*合屹",
		ProjectDate:   time.Date(2026, 10, 4, 0, 0, 0, 0, time.Local),
		CurrentQuote:  dec("40000.00"),
		Status:        domain.ProjectStatusActive,
		DocLinksJSON:  `[{"title":"《迷墙》第二期执行表（腾讯文档）","url":"https://docs.qq.com/sheet/example-miqiang"}]`,
	}
	gdb.Create(&p1)
	gdb.Create(&model.ProjectMember{ProjectID: p1.ID, UserID: sales1.ID})
	acc1Cloud := model.ProjectPaymentAccount{ProjectID: p1.ID, SupplierID: &supBlogger.ID, SupplierName: supBlogger.Name, ChannelID: chCloud.ID, AccountInfo: "云账户批量结算"}
	acc1Ali := model.ProjectPaymentAccount{ProjectID: p1.ID, SupplierID: &supBlogger.ID, SupplierName: "博主支付宝结款", ChannelID: chAlipay.ID, AccountInfo: "支付宝批量结款名单"}
	acc1Wumao := model.ProjectPaymentAccount{
		ProjectID: p1.ID, SupplierID: &supWumao.ID, SupplierName: supWumao.Name, ChannelID: chCorp.ID,
		PayeeName: "上海五毛一锤文化传媒有限公司", BankName: "招商银行上海徐家汇支行", BankAccountNo: "121908765410802",
		AccountInfo: "收款人：上海五毛一锤文化传媒有限公司 | 开户行：招商银行上海徐家汇支行 | 账号：121908765410802",
	}
	gdb.Create(&acc1Cloud)
	gdb.Create(&acc1Ali)
	gdb.Create(&acc1Wumao)

	tOct13 := time.Date(2026, 10, 13, 14, 0, 0, 0, time.Local)
	tNov14 := time.Date(2026, 11, 14, 10, 0, 0, 0, time.Local)
	tDec11 := time.Date(2026, 12, 11, 9, 24, 0, 0, time.Local)
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261013-001", ProjectID: p1.ID, PaymentAccountID: acc1Cloud.ID,
		SupplierNameSnapshot: acc1Cloud.SupplierName, ChannelID: chCloud.ID, ChannelNameSnapshot: chCloud.Name, ChannelFeeRateSnapshot: chCloud.FeeRate,
		Purpose: "迷墙第一批博主云账户结算", Amount: dec("5950.00"), FlexFeeAmount: dec("345.10"),
		Status: domain.PaymentStatusPaid, ApplicantID: sales1.ID, SubmittedAt: &tOct13, PaidDate: &tOct13, PaidBy: &finance.ID,
		DocLinksJSON: `[{"title":"迷墙云账户结算明细","url":"https://docs.qq.com/sheet/example-1"}]`,
	})
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261013-002", ProjectID: p1.ID, PaymentAccountID: acc1Ali.ID,
		SupplierNameSnapshot: acc1Ali.SupplierName, ChannelID: chAlipay.ID, ChannelNameSnapshot: chAlipay.Name, ChannelFeeRateSnapshot: chAlipay.FeeRate,
		Purpose: "迷墙素人支付宝结款", Amount: dec("1950.00"), FlexFeeAmount: dec("0.00"),
		Status: domain.PaymentStatusPaid, ApplicantID: sales1.ID, SubmittedAt: &tOct13, PaidDate: &tOct13, PaidBy: &finance.ID,
	})
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261114-003", ProjectID: p1.ID, PaymentAccountID: acc1Wumao.ID,
		SupplierNameSnapshot: acc1Wumao.SupplierName, ChannelID: chCorp.ID, ChannelNameSnapshot: chCorp.Name, ChannelFeeRateSnapshot: chCorp.FeeRate,
		Purpose: "五毛一锤数据结算款", Amount: dec("15480.82"), FlexFeeAmount: dec("0.00"),
		Status: domain.PaymentStatusPaid, ApplicantID: leader1.ID, SubmittedAt: &tNov14, PaidDate: &tNov14, PaidBy: &finance.ID,
	})
	// Pending review payment for finance demo
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261211-001", ProjectID: p1.ID, PaymentAccountID: acc1Cloud.ID,
		SupplierNameSnapshot: acc1Cloud.SupplierName, ChannelID: chCloud.ID, ChannelNameSnapshot: chCloud.Name, ChannelFeeRateSnapshot: chCloud.FeeRate,
		Purpose: "迷墙追加博主数据激励结款", Amount: dec("6750.00"), FlexFeeAmount: dec("391.50"),
		Status: domain.PaymentStatusPendingReview, ApplicantID: sales1.ID, SubmittedAt: &tDec11,
		DocLinksJSON: `[{"title":"迷墙一锤砸碎中年困境结算信息","url":"https://docs.qq.com/sheet/example-pending"}]`,
	})
	gdb.Create(&model.ProjectReceipt{
		ProjectID: p1.ID, Amount: dec("20000.00"), ReceivedAt: tNov14, ReceiptMethod: "对公转账",
		InvoiceStatus: "special_vat", InvoiceNo: "FP20261114001", Remark: "首笔 50% 进度回款", OperatorID: finance.ID,
	})
	gdb.Create(&model.ProjectHrCost{ProjectID: p1.ID, MemberName: "晓晓", RoleDesc: "执行统筹", Amount: dec("1200.00"), OperatorID: hr.ID})

	// Project 2: Active, full receipt, pending payment
	p2 := model.Project{
		ProjectCode:   "20261102B5R7N3W4",
		Name:          "完美世界第四期征稿",
		DepartmentID:  dept1.ID,
		OwnerID:       leader1.ID,
		CustomerID:    custAide.ID,
		GroupChatName: "爱德@慎才思-征稿需求",
		ProjectDate:   time.Date(2026, 11, 2, 0, 0, 0, 0, time.Local),
		CurrentQuote:  dec("35000.00"),
		Status:        domain.ProjectStatusActive,
	}
	gdb.Create(&p2)
	gdb.Create(&model.ProjectMember{ProjectID: p2.ID, UserID: sales2.ID})
	acc2Wumao := model.ProjectPaymentAccount{ProjectID: p2.ID, SupplierID: &supWumao.ID, SupplierName: supWumao.Name, ChannelID: chCloud.ID, AccountInfo: "云账户发放"}
	acc2Hanbao := model.ProjectPaymentAccount{
		ProjectID: p2.ID, SupplierID: &supHanbao.ID, SupplierName: supHanbao.Name, ChannelID: chCorp.ID,
		PayeeName: "佛山市三水区顺栗文化传媒工作室（个人独资）", BankName: "招商银行佛山三水支行", BankAccountNo: "757904128810901",
		AccountInfo: "收款人：佛山市三水区顺栗文化传媒工作室（个人独资） | 开户行：招商银行佛山三水支行 | 账号：757904128810901",
	}
	gdb.Create(&acc2Wumao)
	gdb.Create(&acc2Hanbao)
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261120-001", ProjectID: p2.ID, PaymentAccountID: acc2Hanbao.ID,
		SupplierNameSnapshot: acc2Hanbao.SupplierName, ChannelID: chCorp.ID, ChannelNameSnapshot: chCorp.Name, ChannelFeeRateSnapshot: chCorp.FeeRate,
		Purpose: "汉堡渠道执行结款（已开专票）", Amount: dec("4680.00"), FlexFeeAmount: dec("0.00"),
		Status: domain.PaymentStatusPaid, ApplicantID: sales2.ID, SubmittedAt: &tNov14, PaidDate: &tNov14, PaidBy: &finance.ID,
	})
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261211-002", ProjectID: p2.ID, PaymentAccountID: acc2Wumao.ID,
		SupplierNameSnapshot: acc2Wumao.SupplierName, ChannelID: chCloud.ID, ChannelNameSnapshot: chCloud.Name, ChannelFeeRateSnapshot: chCloud.FeeRate,
		Purpose: "古二录音-完美世界-五毛一锤结款", Amount: dec("14720.00"), FlexFeeAmount: dec("853.76"),
		Status: domain.PaymentStatusPendingPayment, ApplicantID: leader1.ID, SubmittedAt: &tDec11,
	})
	gdb.Create(&model.ProjectReceipt{
		ProjectID: p2.ID, Amount: dec("35000.00"), ReceivedAt: tNov14, ReceiptMethod: "对公转账",
		InvoiceStatus: "special_vat", Remark: "全款结清", OperatorID: finance.ID,
	})

	// Project 3: Completed in November 2026 (ready for Dec 10 monthly member & Q4 leader commission)
	tCompNov := time.Date(2026, 11, 25, 16, 30, 0, 0, time.Local)
	p3 := model.Project{
		ProjectCode:   "20260915C9T4V2X6",
		Name:          "莫离第十三轮征稿",
		DepartmentID:  dept1.ID,
		OwnerID:       leader1.ID,
		CustomerID:    custWeimeng.ID,
		GroupChatName: "阿杜内容加热&微梦",
		ProjectDate:   time.Date(2026, 9, 15, 0, 0, 0, 0, time.Local),
		CurrentQuote:  dec("43000.00"),
		Status:        domain.ProjectStatusCompleted,
		CompletedAt:   &tCompNov,
		CompletedBy:   &hr.ID,
	}
	gdb.Create(&p3)
	gdb.Create(&model.ProjectMember{ProjectID: p3.ID, UserID: sales1.ID})
	gdb.Create(&model.ProjectMember{ProjectID: p3.ID, UserID: sales2.ID})
	acc3Cloud := model.ProjectPaymentAccount{ProjectID: p3.ID, SupplierID: &supBlogger.ID, SupplierName: supBlogger.Name, ChannelID: chCloud.ID}
	acc3Corp := model.ProjectPaymentAccount{ProjectID: p3.ID, SupplierID: &supLaoxu.ID, SupplierName: supLaoxu.Name, ChannelID: chCorp.ID}
	gdb.Create(&acc3Cloud)
	gdb.Create(&acc3Corp)
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261010-001", ProjectID: p3.ID, PaymentAccountID: acc3Cloud.ID,
		SupplierNameSnapshot: acc3Cloud.SupplierName, ChannelID: chCloud.ID, ChannelNameSnapshot: chCloud.Name, ChannelFeeRateSnapshot: chCloud.FeeRate,
		Purpose: "莫离第十三轮博主云账户结算", Amount: dec("10000.00"), FlexFeeAmount: dec("580.00"),
		Status: domain.PaymentStatusPaid, ApplicantID: sales1.ID, SubmittedAt: &tOct13, PaidDate: &tOct13, PaidBy: &finance.ID,
	})
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261015-002", ProjectID: p3.ID, PaymentAccountID: acc3Corp.ID,
		SupplierNameSnapshot: acc3Corp.SupplierName, ChannelID: chCorp.ID, ChannelNameSnapshot: chCorp.Name, ChannelFeeRateSnapshot: chCorp.FeeRate,
		Purpose: "老徐视频号渠道对公结款", Amount: dec("10000.00"), FlexFeeAmount: dec("0.00"),
		Status: domain.PaymentStatusPaid, ApplicantID: leader1.ID, SubmittedAt: &tOct13, PaidDate: &tOct13, PaidBy: &finance.ID,
	})
	gdb.Create(&model.ProjectReceipt{
		ProjectID: p3.ID, Amount: dec("43000.00"), ReceivedAt: tNov14, ReceiptMethod: "对公转账",
		InvoiceStatus: "special_vat", OperatorID: finance.ID,
	})
	gdb.Create(&model.ProjectHrCost{ProjectID: p3.ID, MemberName: "项目整体人员投入", RoleDesc: "整体核算", Amount: dec("1500.00"), IsLumpSum: true, OperatorID: hr.ID})

	// Create active settlement snapshot for Project 3
	calc3 := domain.CalculateProjectFinancials(domain.ProjectCalcInput{
		Quote: dec("43000.00"),
		Payments: []domain.PaymentInput{
			{Amount: dec("10000.00"), ChannelID: chCloud.ID, ChannelFeeRate: chCloud.FeeRate, Status: domain.PaymentStatusPaid},
			{Amount: dec("10000.00"), ChannelID: chCorp.ID, ChannelFeeRate: chCorp.FeeRate, Status: domain.PaymentStatusPaid},
		},
		TaxRules: []domain.TaxRuleInput{
			{ID: 1, Name: "专票增值税", TaxRate: dec("0.0600"), BaseType: domain.TaxBaseAllCost, IsEnabled: true},
			{ID: 2, Name: "附加税", TaxRate: dec("0.0600"), BaseType: domain.TaxBaseAllCost, IsEnabled: true},
		},
		HrCostTotal: dec("1500.00"),
		Members: []domain.MemberInput{
			{UserID: sales1.ID, RealName: sales1.RealName, Rate: sales1.MemberCommissionRate},
			{UserID: sales2.ID, RealName: sales2.RealName, Rate: sales2.MemberCommissionRate},
		},
		LeaderID:      leader1.ID,
		LeaderName:    leader1.RealName,
		LeaderRate:    leader1.LeaderCommissionRate,
		ReceivedTotal: dec("43000.00"),
	})
	taxJSON3, _ := json.Marshal(calc3.TaxDetails)
	memJSON3, _ := json.Marshal(calc3.MemberCommissions)
	gdb.Create(&model.ProjectSettlementSnapshot{
		ProjectID: p3.ID, Quote: calc3.Quote, PaidCost: calc3.PaidCost,
		FlexFeeAuto: calc3.FlexFeeAuto, FlexFeeAdj: calc3.FlexFeeAdj, FlexFeeTotal: calc3.FlexFeeTotal,
		GrossProfit: calc3.GrossProfit, TaxDetailJSON: string(taxJSON3), TaxTotal: calc3.TaxTotal,
		HrCostTotal: calc3.HrCostTotal, MemberCommissionsJSON: string(memJSON3), MemberCommissionTotal: calc3.MemberCommissionTotal,
		NetProfit: calc3.NetProfit, LeaderID: leader1.ID, LeaderName: leader1.RealName,
		LeaderRate: leader1.LeaderCommissionRate, LeaderCommission: calc3.LeaderCommission,
		IsActive: true, CreatedBy: hr.ID,
	})

	// Project 4: Completed in November 2026 (Dept 2)
	p4 := model.Project{
		ProjectCode:   "20261018E7M3Q8K5",
		Name:          "《大唐迷雾》第二期征稿",
		DepartmentID:  dept2.ID,
		OwnerID:       leader2.ID,
		CustomerID:    custXinghe.ID,
		GroupChatName: "星河文化对接群",
		ProjectDate:   time.Date(2026, 10, 18, 0, 0, 0, 0, time.Local),
		CurrentQuote:  dec("50000.00"),
		Status:        domain.ProjectStatusCompleted,
		CompletedAt:   &tCompNov,
		CompletedBy:   &hr.ID,
	}
	gdb.Create(&p4)
	gdb.Create(&model.ProjectMember{ProjectID: p4.ID, UserID: sales3.ID})
	acc4Cloud := model.ProjectPaymentAccount{ProjectID: p4.ID, SupplierID: &supBlogger.ID, SupplierName: supBlogger.Name, ChannelID: chCloud.ID}
	gdb.Create(&acc4Cloud)
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261025-001", ProjectID: p4.ID, PaymentAccountID: acc4Cloud.ID,
		SupplierNameSnapshot: acc4Cloud.SupplierName, ChannelID: chCloud.ID, ChannelNameSnapshot: chCloud.Name, ChannelFeeRateSnapshot: chCloud.FeeRate,
		Purpose: "大唐迷雾解说征稿结款", Amount: dec("9735.00"), FlexFeeAmount: dec("564.63"),
		Status: domain.PaymentStatusPaid, ApplicantID: sales3.ID, SubmittedAt: &tOct13, PaidDate: &tOct13, PaidBy: &finance.ID,
	})
	gdb.Create(&model.ProjectReceipt{
		ProjectID: p4.ID, Amount: dec("50000.00"), ReceivedAt: tNov14, ReceiptMethod: "对公转账",
		InvoiceStatus: "special_vat", OperatorID: finance.ID,
	})
	gdb.Create(&model.ProjectHrCost{ProjectID: p4.ID, MemberName: "柚子", RoleDesc: "执行", Amount: dec("1800.00"), OperatorID: hr.ID})
	calc4 := domain.CalculateProjectFinancials(domain.ProjectCalcInput{
		Quote: dec("50000.00"),
		Payments: []domain.PaymentInput{
			{Amount: dec("9735.00"), ChannelID: chCloud.ID, ChannelFeeRate: chCloud.FeeRate, Status: domain.PaymentStatusPaid},
		},
		TaxRules: []domain.TaxRuleInput{
			{ID: 1, Name: "专票增值税", TaxRate: dec("0.0600"), BaseType: domain.TaxBaseAllCost, IsEnabled: true},
			{ID: 2, Name: "附加税", TaxRate: dec("0.0600"), BaseType: domain.TaxBaseAllCost, IsEnabled: true},
		},
		HrCostTotal:   dec("1800.00"),
		Members:       []domain.MemberInput{{UserID: sales3.ID, RealName: sales3.RealName, Rate: sales3.MemberCommissionRate}},
		LeaderID:      leader2.ID,
		LeaderName:    leader2.RealName,
		LeaderRate:    leader2.LeaderCommissionRate,
		ReceivedTotal: dec("50000.00"),
	})
	taxJSON4, _ := json.Marshal(calc4.TaxDetails)
	memJSON4, _ := json.Marshal(calc4.MemberCommissions)
	gdb.Create(&model.ProjectSettlementSnapshot{
		ProjectID: p4.ID, Quote: calc4.Quote, PaidCost: calc4.PaidCost,
		FlexFeeAuto: calc4.FlexFeeAuto, FlexFeeAdj: calc4.FlexFeeAdj, FlexFeeTotal: calc4.FlexFeeTotal,
		GrossProfit: calc4.GrossProfit, TaxDetailJSON: string(taxJSON4), TaxTotal: calc4.TaxTotal,
		HrCostTotal: calc4.HrCostTotal, MemberCommissionsJSON: string(memJSON4), MemberCommissionTotal: calc4.MemberCommissionTotal,
		NetProfit: calc4.NetProfit, LeaderID: leader2.ID, LeaderName: leader2.RealName,
		LeaderRate: leader2.LeaderCommissionRate, LeaderCommission: calc4.LeaderCommission,
		IsActive: true, CreatedBy: hr.ID,
	})

	// Project 5: Loss project for risk alert showcase (Dept 2)
	p5 := model.Project{
		ProjectCode:   "20261105D3H6L8Y2",
		LegacyCode:    "zh0713",
		Name:          "众行内容维护项目",
		DepartmentID:  dept2.ID,
		OwnerID:       leader2.ID,
		CustomerID:    custZhongxing.ID,
		GroupChatName: "众行对接群",
		ProjectDate:   time.Date(2026, 11, 5, 0, 0, 0, 0, time.Local),
		CurrentQuote:  dec("910.50"),
		Status:        domain.ProjectStatusActive,
	}
	gdb.Create(&p5)
	gdb.Create(&model.ProjectMember{ProjectID: p5.ID, UserID: sales3.ID})
	acc5Cloud := model.ProjectPaymentAccount{ProjectID: p5.ID, SupplierID: &supBlogger.ID, SupplierName: "素人博主", ChannelID: chCloud.ID}
	gdb.Create(&acc5Cloud)
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261110-001", ProjectID: p5.ID, PaymentAccountID: acc5Cloud.ID,
		SupplierNameSnapshot: acc5Cloud.SupplierName, ChannelID: chCloud.ID, ChannelNameSnapshot: chCloud.Name, ChannelFeeRateSnapshot: chCloud.FeeRate,
		Purpose: "众行补量达人结款", Amount: dec("1591.70"), FlexFeeAmount: dec("92.32"),
		Status: domain.PaymentStatusPaid, ApplicantID: sales3.ID, SubmittedAt: &tNov14, PaidDate: &tNov14, PaidBy: &finance.ID,
	})

	// Project 6: Active high-value project
	p6 := model.Project{
		ProjectCode:   "20261118F2P9J4R8",
		Name:          "《藏锋》视频号征稿",
		DepartmentID:  dept1.ID,
		OwnerID:       leader1.ID,
		CustomerID:    custNiannian.ID,
		GroupChatName: "慎才思&年年有娱",
		ProjectDate:   time.Date(2026, 11, 18, 0, 0, 0, 0, time.Local),
		CurrentQuote:  dec("70000.00"),
		Status:        domain.ProjectStatusActive,
	}
	gdb.Create(&p6)
	gdb.Create(&model.ProjectMember{ProjectID: p6.ID, UserID: sales1.ID})
	acc6Hanbao := model.ProjectPaymentAccount{
		ProjectID: p6.ID, SupplierID: &supHanbao.ID, SupplierName: supHanbao.Name, ChannelID: chCorp.ID,
		PayeeName: "佛山市三水区顺栗文化传媒工作室（个人独资）", BankName: "招商银行佛山三水支行", BankAccountNo: "757904128810901",
		AccountInfo: "收款人：佛山市三水区顺栗文化传媒工作室（个人独资） | 开户行：招商银行佛山三水支行 | 账号：757904128810901",
	}
	gdb.Create(&acc6Hanbao)
	gdb.Create(&model.PaymentRequest{
		RequestNo: "PAY-20261211-003", ProjectID: p6.ID, PaymentAccountID: acc6Hanbao.ID,
		SupplierNameSnapshot: acc6Hanbao.SupplierName, ChannelID: chCorp.ID, ChannelNameSnapshot: chCorp.Name, ChannelFeeRateSnapshot: chCorp.FeeRate,
		Purpose: "藏锋渠道执行尾款（已收专票）", Amount: dec("7400.00"), FlexFeeAmount: dec("0.00"),
		Status: domain.PaymentStatusPendingReview, ApplicantID: sales1.ID, SubmittedAt: &tDec11,
	})
	gdb.Create(&model.ProjectReceipt{
		ProjectID: p6.ID, Amount: dec("35000.00"), ReceivedAt: tDec11, ReceiptMethod: "对公转账",
		InvoiceStatus: "unbilled", Remark: "预付款 50%", OperatorID: finance.ID,
	})

	// Seed initial notification for finance & boss
	gdb.Create(&model.Notification{UserID: finance.ID, Title: "有 2 笔付款申请待审核", Content: "《迷墙》视频号征稿（¥6,750.00）等单据已提交，请及时审核。", LinkPath: "/payments"})
	gdb.Create(&model.Notification{UserID: boss.ID, Title: "经营预警：众行内容维护项目已亏损", Content: "该项目已付成本超过当前报价，请核查是否遗漏报价调整。", LinkPath: "/projects"})
	gdb.Create(&model.Notification{UserID: hr.ID, Title: "11 月已完成项目可生成提成单", Content: "上月共完结 2 个项目，可前往提成结算页生成 2026-11 月度组员提成单。", LinkPath: "/commissions"})

	return nil
}
