package domain

import (
	"regexp"
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

func d(s string) decimal.Decimal {
	v, err := decimal.NewFromString(s)
	if err != nil {
		panic(err)
	}
	return v
}

func TestAC04StandardCalculation(t *testing.T) {
	res := CalculateProjectFinancials(ProjectCalcInput{
		Quote: d("40000.00"),
		Payments: []PaymentInput{
			{Amount: d("10000.00"), ChannelID: 1, ChannelFeeRate: d("0.0580"), Status: PaymentStatusPaid},
			{Amount: d("10000.00"), ChannelID: 2, ChannelFeeRate: d("0.0000"), Status: PaymentStatusPaid},
			// Pending payments should only count as PendingCost, NOT PaidCost
			{Amount: d("5000.00"), ChannelID: 1, ChannelFeeRate: d("0.0580"), Status: PaymentStatusPendingPayment},
			{Amount: d("3000.00"), ChannelID: 2, ChannelFeeRate: d("0.0000"), Status: PaymentStatusPendingReview},
			{Amount: d("9999.00"), ChannelID: 1, ChannelFeeRate: d("0.0580"), Status: PaymentStatusDraft},
		},
		TaxRules: []TaxRuleInput{
			{ID: 1, Name: "专票增值税", TaxRate: d("0.0600"), BaseType: TaxBaseAllCost, IsEnabled: true},
			{ID: 2, Name: "附加税", TaxRate: d("0.0600"), BaseType: TaxBaseAllCost, IsEnabled: true},
		},
		HrCostTotal: d("1000.00"),
		Members: []MemberInput{
			{UserID: 10, RealName: "晓晓", Rate: d("0.1000")},
		},
		LeaderID:      2,
		LeaderName:    "暮色",
		LeaderRate:    d("0.1500"),
		ReceivedTotal: d("25000.00"),
	})

	assertEq(t, "PaidCost", res.PaidCost, "20000.00")
	assertEq(t, "PendingCost", res.PendingCost, "8000.00")
	assertEq(t, "FlexFeeAuto", res.FlexFeeAuto, "580.00")
	assertEq(t, "FlexFeeTotal", res.FlexFeeTotal, "580.00")
	assertEq(t, "GrossProfit", res.GrossProfit, "19420.00")
	assertEq(t, "MemberCommissionTotal", res.MemberCommissionTotal, "1942.00")
	assertEq(t, "TaxTotal", res.TaxTotal, "2400.00")
	assertEq(t, "NetProfit", res.NetProfit, "14078.00")
	assertEq(t, "LeaderCommission", res.LeaderCommission, "2111.70")
	assertEq(t, "UnpaidAmount", res.UnpaidAmount, "15000.00")
	if res.ReceiptStatus != ReceiptStatusPartial {
		t.Fatalf("expected partial receipt status, got %s", res.ReceiptStatus)
	}
}

func TestAC05LossProjectFloorZero(t *testing.T) {
	// E1: GrossProfit < 0 => member & leader commission both 0
	res := CalculateProjectFinancials(ProjectCalcInput{
		Quote: d("910.50"),
		Payments: []PaymentInput{
			{Amount: d("1591.70"), ChannelID: 1, ChannelFeeRate: d("0.0580"), Status: PaymentStatusPaid},
		},
		TaxRules: []TaxRuleInput{
			{ID: 1, Name: "专票增值税", TaxRate: d("0.0600"), BaseType: TaxBaseAllCost, IsEnabled: true},
		},
		HrCostTotal: d("300.00"),
		Members:     []MemberInput{{UserID: 10, RealName: "柚子", Rate: d("0.1000")}},
		LeaderID:    3,
		LeaderRate:  d("0.1500"),
	})

	if !res.GrossProfit.LessThan(Zero) {
		t.Fatalf("expected negative gross profit, got %s", res.GrossProfit)
	}
	assertEq(t, "MemberCommissionTotal", res.MemberCommissionTotal, "0.00")
	assertEq(t, "LeaderCommission", res.LeaderCommission, "0.00")
}

func TestE2PositiveGrossNegativeNet(t *testing.T) {
	// E2: GrossProfit > 0, NetProfit < 0 => member still gets commission, leader gets 0
	res := CalculateProjectFinancials(ProjectCalcInput{
		Quote: d("10000.00"),
		Payments: []PaymentInput{
			{Amount: d("8000.00"), ChannelID: 2, ChannelFeeRate: d("0"), Status: PaymentStatusPaid},
		},
		TaxRules: []TaxRuleInput{
			{ID: 1, Name: "综合税", TaxRate: d("0.1200"), BaseType: TaxBaseAllCost, IsEnabled: true},
		},
		HrCostTotal: d("1500.00"),
		Members:     []MemberInput{{UserID: 10, RealName: "A", Rate: d("0.1000")}},
		LeaderRate:  d("0.1500"),
	})

	assertEq(t, "GrossProfit", res.GrossProfit, "2000.00")
	assertEq(t, "MemberCommissionTotal", res.MemberCommissionTotal, "200.00")
	assertEq(t, "TaxTotal", res.TaxTotal, "960.00")
	assertEq(t, "NetProfit", res.NetProfit, "-660.00")
	assertEq(t, "LeaderCommission", res.LeaderCommission, "0.00")
}

func TestMultiMembersAndDynamicTaxBasesAndFeeAdjustment(t *testing.T) {
	res := CalculateProjectFinancials(ProjectCalcInput{
		Quote: d("50000.00"),
		Payments: []PaymentInput{
			{Amount: d("10000.00"), ChannelID: 1, ChannelFeeRate: d("0.0580"), Status: PaymentStatusPaid},
			{Amount: d("5000.00"), ChannelID: 3, ChannelFeeRate: d("0.0000"), Status: PaymentStatusPaid},
		},
		FeeAdjustments: []FeeAdjustmentInput{
			{Amount: d("-80.00")}, // platform rebate
		},
		TaxRules: []TaxRuleInput{
			{ID: 1, Name: "按报价税", TaxRate: d("0.0300"), BaseType: TaxBaseQuote, IsEnabled: true},
			{ID: 2, Name: "指定渠道税", TaxRate: d("0.0600"), BaseType: TaxBaseChannelCost, ChannelIDs: []uint{3}, IsEnabled: true},
			{ID: 3, Name: "停用税项", TaxRate: d("0.1000"), BaseType: TaxBaseAllCost, IsEnabled: false},
		},
		HrCostTotal: d("0.00"),
		Members: []MemberInput{
			{UserID: 1, RealName: "成员甲", Rate: d("0.0800")},
			{UserID: 2, RealName: "成员乙", Rate: d("0.1200")},
		},
		LeaderRate:    d("0.1000"),
		ReceivedTotal: d("52000.00"),
	})

	// FlexFee = 580 - 80 = 500; Gross = 50000 - 15000 - 500 = 34500
	assertEq(t, "FlexFeeTotal", res.FlexFeeTotal, "500.00")
	assertEq(t, "GrossProfit", res.GrossProfit, "34500.00")
	// Members: 34500 * 0.08 = 2760, 34500 * 0.12 = 4140 => sum = 6900
	assertEq(t, "MemberCommissionTotal", res.MemberCommissionTotal, "6900.00")
	// Taxes: 50000*0.03=1500 + 5000*0.06=300 => 1800
	assertEq(t, "TaxTotal", res.TaxTotal, "1800.00")
	// Net = 34500 - 6900 - 1800 = 25800; Leader = 2580
	assertEq(t, "NetProfit", res.NetProfit, "25800.00")
	assertEq(t, "LeaderCommission", res.LeaderCommission, "2580.00")
	if !res.IsOverReceived || !res.OverReceivedAmount.Equal(d("2000.00")) {
		t.Fatalf("expected over received 2000.00, got %v %s", res.IsOverReceived, res.OverReceivedAmount)
	}
}

func TestGenerateProjectCodeFormat(t *testing.T) {
	now := time.Date(2026, 12, 11, 15, 0, 0, 0, time.UTC)
	code, err := GenerateProjectCode(now)
	if err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile(`^20261211[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$`)
	if !re.MatchString(code) {
		t.Fatalf("invalid project code format: %s", code)
	}
}

func assertEq(t *testing.T, name string, got decimal.Decimal, want string) {
	t.Helper()
	if !got.Equal(d(want)) {
		t.Fatalf("%s mismatch: got %s, want %s", name, got.StringFixed(2), want)
	}
}
