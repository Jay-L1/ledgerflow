package domain

import (
	"crypto/rand"
	"math/big"
	"time"

	"github.com/shopspring/decimal"
)

const (
	RoleSales   = "sales"
	RoleLeader  = "leader"
	RoleFinance = "finance"
	RoleHR      = "hr"
	RoleBoss    = "boss"

	ProjectStatusActive    = "active"
	ProjectStatusCompleted = "completed"
	ProjectStatusCancelled = "cancelled"

	PaymentStatusDraft          = "draft"
	PaymentStatusPendingReview  = "pending_review"
	PaymentStatusPendingPayment = "pending_payment"
	PaymentStatusPaid           = "paid"
	PaymentStatusVoid           = "void"

	ReceiptStatusUnpaid  = "unpaid"
	ReceiptStatusPartial = "partial"
	ReceiptStatusFull    = "full"

	TaxBaseAllCost     = "all_cost"
	TaxBaseQuote       = "quote"
	TaxBaseChannelCost = "channel_cost"

	BatchTypeMemberMonthly   = "member_monthly"
	BatchTypeLeaderQuarterly = "leader_quarterly"

	BatchStatusDraft       = "draft"
	BatchStatusPartialPaid = "partial_paid"
	BatchStatusPaid        = "paid"

	CommissionItemTypeAuto   = "project_auto"
	CommissionItemTypeManual = "manual_adjustment"

	PayoutStatusUnpaid = "unpaid"
	PayoutStatusPaid   = "paid"
)

var (
	Zero    = decimal.Zero
	Hundred = decimal.NewFromInt(100)
	// Ambiguity-free uppercase alphanumeric alphabet (excludes 0, O, 1, I)
	codeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
)

// GenerateProjectCode produces YYYYMMDD + 8-char random uppercase alphanumeric code.
func GenerateProjectCode(now time.Time) (string, error) {
	prefix := now.Format("20060102")
	buf := make([]byte, 8)
	max := big.NewInt(int64(len(codeAlphabet)))
	for i := range buf {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		buf[i] = codeAlphabet[n.Int64()]
	}
	return prefix + string(buf), nil
}

// RoundMoney rounds a decimal to 2 decimal places using standard HALF_UP rounding.
func RoundMoney(v decimal.Decimal) decimal.Decimal {
	return v.Round(2)
}

type PaymentInput struct {
	Amount          decimal.Decimal
	ChannelID       uint
	ChannelFeeRate  decimal.Decimal // e.g. 0.0580 for 5.8%
	Status          string
}

type FeeAdjustmentInput struct {
	Amount decimal.Decimal
}

type TaxRuleInput struct {
	ID         uint
	Name       string
	TaxRate    decimal.Decimal // e.g. 0.0600 for 6%
	BaseType   string          // all_cost | quote | channel_cost
	ChannelIDs []uint
	IsEnabled  bool
}

type MemberInput struct {
	UserID   uint
	RealName string
	Rate     decimal.Decimal // e.g. 0.1000 for 10%
}

type ProjectCalcInput struct {
	Quote          decimal.Decimal
	Payments       []PaymentInput
	FeeAdjustments []FeeAdjustmentInput
	TaxRules       []TaxRuleInput
	HrCostTotal    decimal.Decimal
	Members        []MemberInput
	LeaderID       uint
	LeaderName     string
	LeaderRate     decimal.Decimal
	ReceivedTotal  decimal.Decimal
}

type MemberCommissionResult struct {
	UserID     uint            `json:"user_id"`
	RealName   string          `json:"real_name"`
	Rate       decimal.Decimal `json:"rate"`
	BaseProfit decimal.Decimal `json:"base_profit"`
	Amount     decimal.Decimal `json:"amount"`
}

type TaxDetailResult struct {
	RuleID     uint            `json:"rule_id"`
	Name       string          `json:"name"`
	BaseType   string          `json:"base_type"`
	BaseAmount decimal.Decimal `json:"base_amount"`
	TaxRate    decimal.Decimal `json:"tax_rate"`
	Amount     decimal.Decimal `json:"amount"`
}

type ProjectCalcResult struct {
	Quote                 decimal.Decimal          `json:"quote"`
	PaidCost              decimal.Decimal          `json:"paid_cost"`
	PendingCost           decimal.Decimal          `json:"pending_cost"`
	FlexFeeAuto           decimal.Decimal          `json:"flex_fee_auto"`
	FlexFeeAdj            decimal.Decimal          `json:"flex_fee_adj"`
	FlexFeeTotal          decimal.Decimal          `json:"flex_fee_total"`
	GrossProfit           decimal.Decimal          `json:"gross_profit"`
	GrossMarginRate       *decimal.Decimal         `json:"gross_margin_rate"` // percentage e.g. 48.55, nil when quote == 0
	MemberCommissions     []MemberCommissionResult `json:"member_commissions"`
	MemberCommissionTotal decimal.Decimal          `json:"member_commission_total"`
	TaxDetails            []TaxDetailResult        `json:"tax_details"`
	TaxTotal              decimal.Decimal          `json:"tax_total"`
	HrCostTotal           decimal.Decimal          `json:"hr_cost_total"`
	NetProfit             decimal.Decimal          `json:"net_profit"`
	NetMarginRate         *decimal.Decimal         `json:"net_margin_rate"`
	LeaderID              uint                     `json:"leader_id"`
	LeaderName            string                   `json:"leader_name"`
	LeaderRate            decimal.Decimal          `json:"leader_rate"`
	LeaderCommission      decimal.Decimal          `json:"leader_commission"`
	ReceivedTotal         decimal.Decimal          `json:"received_total"`
	UnpaidAmount          decimal.Decimal          `json:"unpaid_amount"`
	OverReceivedAmount    decimal.Decimal          `json:"over_received_amount"`
	ReceiptRate           *decimal.Decimal         `json:"receipt_rate"`
	ReceiptStatus         string                   `json:"receipt_status"`
	IsOverReceived        bool                     `json:"is_over_received"`
}

// CalculateProjectFinancials computes all project financial & commission metrics strictly with Decimal HALF_UP arithmetic.
func CalculateProjectFinancials(in ProjectCalcInput) ProjectCalcResult {
	quote := RoundMoney(in.Quote)
	paidCost := Zero
	pendingCost := Zero
	flexFeeAuto := Zero
	channelPaidCost := make(map[uint]decimal.Decimal)

	for _, p := range in.Payments {
		amt := RoundMoney(p.Amount)
		switch p.Status {
		case PaymentStatusPaid:
			paidCost = paidCost.Add(amt)
			fee := RoundMoney(amt.Mul(p.ChannelFeeRate))
			flexFeeAuto = flexFeeAuto.Add(fee)
			channelPaidCost[p.ChannelID] = channelPaidCost[p.ChannelID].Add(amt)
		case PaymentStatusPendingReview, PaymentStatusPendingPayment:
			pendingCost = pendingCost.Add(amt)
		}
	}

	flexFeeAdj := Zero
	for _, adj := range in.FeeAdjustments {
		flexFeeAdj = flexFeeAdj.Add(RoundMoney(adj.Amount))
	}
	flexFeeTotal := RoundMoney(flexFeeAuto.Add(flexFeeAdj))

	// Gross profit = Quote - PaidCost - FlexFeeTotal
	grossProfit := RoundMoney(quote.Sub(paidCost).Sub(flexFeeTotal))

	// Member commissions: each member gets round(max(0, grossProfit) * memberRate, 2)
	memberBase := grossProfit
	if memberBase.LessThan(Zero) {
		memberBase = Zero
	}
	memberCommissions := make([]MemberCommissionResult, 0, len(in.Members))
	memberCommissionTotal := Zero
	for _, m := range in.Members {
		amt := RoundMoney(memberBase.Mul(m.Rate))
		memberCommissions = append(memberCommissions, MemberCommissionResult{
			UserID:     m.UserID,
			RealName:   m.RealName,
			Rate:       m.Rate,
			BaseProfit: grossProfit,
			Amount:     amt,
		})
		memberCommissionTotal = memberCommissionTotal.Add(amt)
	}
	memberCommissionTotal = RoundMoney(memberCommissionTotal)

	// Taxes: per enabled rule
	taxDetails := make([]TaxDetailResult, 0, len(in.TaxRules))
	taxTotal := Zero
	for _, r := range in.TaxRules {
		if !r.IsEnabled {
			continue
		}
		var base decimal.Decimal
		switch r.BaseType {
		case TaxBaseQuote:
			base = quote
		case TaxBaseChannelCost:
			sum := Zero
			for _, cid := range r.ChannelIDs {
				sum = sum.Add(channelPaidCost[cid])
			}
			base = sum
		default: // TaxBaseAllCost
			base = paidCost
		}
		taxAmt := RoundMoney(base.Mul(r.TaxRate))
		taxDetails = append(taxDetails, TaxDetailResult{
			RuleID:     r.ID,
			Name:       r.Name,
			BaseType:   r.BaseType,
			BaseAmount: RoundMoney(base),
			TaxRate:    r.TaxRate,
			Amount:     taxAmt,
		})
		taxTotal = taxTotal.Add(taxAmt)
	}
	taxTotal = RoundMoney(taxTotal)

	hrCostTotal := RoundMoney(in.HrCostTotal)

	// Net profit = GrossProfit - MemberCommissionTotal - TaxTotal - HrCostTotal
	netProfit := RoundMoney(grossProfit.Sub(memberCommissionTotal).Sub(taxTotal).Sub(hrCostTotal))

	// Leader commission = round(max(0, netProfit) * leaderRate, 2)
	leaderBase := netProfit
	if leaderBase.LessThan(Zero) {
		leaderBase = Zero
	}
	leaderCommission := RoundMoney(leaderBase.Mul(in.LeaderRate))

	// Margins & Receipt status
	var grossMarginRate, netMarginRate, receiptRate *decimal.Decimal
	receivedTotal := RoundMoney(in.ReceivedTotal)
	unpaidAmount := Zero
	overReceivedAmount := Zero
	isOverReceived := false
	receiptStatus := ReceiptStatusUnpaid

	if quote.GreaterThan(Zero) {
		gm := grossProfit.Div(quote).Mul(Hundred).Round(2)
		nm := netProfit.Div(quote).Mul(Hundred).Round(2)
		rr := receivedTotal.Div(quote).Mul(Hundred).Round(2)
		grossMarginRate = &gm
		netMarginRate = &nm
		receiptRate = &rr

		if receivedTotal.GreaterThanOrEqual(quote) {
			receiptStatus = ReceiptStatusFull
			if receivedTotal.GreaterThan(quote) {
				isOverReceived = true
				overReceivedAmount = RoundMoney(receivedTotal.Sub(quote))
			}
		} else if receivedTotal.GreaterThan(Zero) {
			receiptStatus = ReceiptStatusPartial
			unpaidAmount = RoundMoney(quote.Sub(receivedTotal))
		} else {
			receiptStatus = ReceiptStatusUnpaid
			unpaidAmount = quote
		}
	} else {
		if receivedTotal.GreaterThan(Zero) {
			receiptStatus = ReceiptStatusPartial
			isOverReceived = true
			overReceivedAmount = receivedTotal
		}
	}

	return ProjectCalcResult{
		Quote:                 quote,
		PaidCost:              RoundMoney(paidCost),
		PendingCost:           RoundMoney(pendingCost),
		FlexFeeAuto:           RoundMoney(flexFeeAuto),
		FlexFeeAdj:            RoundMoney(flexFeeAdj),
		FlexFeeTotal:          flexFeeTotal,
		GrossProfit:           grossProfit,
		GrossMarginRate:       grossMarginRate,
		MemberCommissions:     memberCommissions,
		MemberCommissionTotal: memberCommissionTotal,
		TaxDetails:            taxDetails,
		TaxTotal:              taxTotal,
		HrCostTotal:           hrCostTotal,
		NetProfit:             netProfit,
		NetMarginRate:         netMarginRate,
		LeaderID:              in.LeaderID,
		LeaderName:            in.LeaderName,
		LeaderRate:            in.LeaderRate,
		LeaderCommission:      leaderCommission,
		ReceivedTotal:         receivedTotal,
		UnpaidAmount:          unpaidAmount,
		OverReceivedAmount:    overReceivedAmount,
		ReceiptRate:           receiptRate,
		ReceiptStatus:         receiptStatus,
		IsOverReceived:        isOverReceived,
	}
}
