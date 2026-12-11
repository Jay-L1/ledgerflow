package service

import (
	"encoding/json"

	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// ComputeProjectFinancials loads live data or returns the locked settlement snapshot for completed projects.
func ComputeProjectFinancials(gdb *gorm.DB, project *model.Project) (domain.ProjectCalcResult, bool, error) {
	// Always sum latest receipts so late tail collections after completion update receipt status cleanly.
	var receipts []model.ProjectReceipt
	gdb.Where("project_id = ?", project.ID).Find(&receipts)
	receivedTotal := domain.Zero
	for _, r := range receipts {
		receivedTotal = receivedTotal.Add(r.Amount)
	}

	// If project is completed and has an active immutable snapshot, read directly from snapshot!
	if project.Status == domain.ProjectStatusCompleted {
		var snap model.ProjectSettlementSnapshot
		if err := gdb.Where("project_id = ? AND is_active = ?", project.ID, true).First(&snap).Error; err == nil {
			var taxDetails []domain.TaxDetailResult
			var memberComms []domain.MemberCommissionResult
			_ = json.Unmarshal([]byte(snap.TaxDetailJSON), &taxDetails)
			_ = json.Unmarshal([]byte(snap.MemberCommissionsJSON), &memberComms)
			if taxDetails == nil {
				taxDetails = []domain.TaxDetailResult{}
			}
			if memberComms == nil {
				memberComms = []domain.MemberCommissionResult{}
			}

			res := domain.ProjectCalcResult{
				Quote:                 snap.Quote,
				PaidCost:              snap.PaidCost,
				PendingCost:           domain.Zero,
				FlexFeeAuto:           snap.FlexFeeAuto,
				FlexFeeAdj:            snap.FlexFeeAdj,
				FlexFeeTotal:          snap.FlexFeeTotal,
				GrossProfit:           snap.GrossProfit,
				MemberCommissions:     memberComms,
				MemberCommissionTotal: snap.MemberCommissionTotal,
				TaxDetails:            taxDetails,
				TaxTotal:              snap.TaxTotal,
				HrCostTotal:           snap.HrCostTotal,
				NetProfit:             snap.NetProfit,
				LeaderID:              snap.LeaderID,
				LeaderName:            snap.LeaderName,
				LeaderRate:            snap.LeaderRate,
				LeaderCommission:      snap.LeaderCommission,
				ReceivedTotal:         domain.RoundMoney(receivedTotal),
				UnpaidAmount:          domain.Zero,
				OverReceivedAmount:    domain.Zero,
				ReceiptStatus:         domain.ReceiptStatusUnpaid,
			}
			if snap.Quote.GreaterThan(domain.Zero) {
				gm := snap.GrossProfit.Div(snap.Quote).Mul(domain.Hundred).Round(2)
				nm := snap.NetProfit.Div(snap.Quote).Mul(domain.Hundred).Round(2)
				rr := res.ReceivedTotal.Div(snap.Quote).Mul(domain.Hundred).Round(2)
				res.GrossMarginRate = &gm
				res.NetMarginRate = &nm
				res.ReceiptRate = &rr
				if res.ReceivedTotal.GreaterThanOrEqual(snap.Quote) {
					res.ReceiptStatus = domain.ReceiptStatusFull
					if res.ReceivedTotal.GreaterThan(snap.Quote) {
						res.IsOverReceived = true
						res.OverReceivedAmount = domain.RoundMoney(res.ReceivedTotal.Sub(snap.Quote))
					}
				} else if res.ReceivedTotal.GreaterThan(domain.Zero) {
					res.ReceiptStatus = domain.ReceiptStatusPartial
					res.UnpaidAmount = domain.RoundMoney(snap.Quote.Sub(res.ReceivedTotal))
				} else {
					res.UnpaidAmount = snap.Quote
				}
			} else if res.ReceivedTotal.GreaterThan(domain.Zero) {
				res.ReceiptStatus = domain.ReceiptStatusPartial
				res.IsOverReceived = true
				res.OverReceivedAmount = res.ReceivedTotal
			}
			return res, true, nil
		}
	}

	// Dynamic live calculation for active projects
	var payments []model.PaymentRequest
	gdb.Where("project_id = ?", project.ID).Find(&payments)
	payInputs := make([]domain.PaymentInput, 0, len(payments))
	for _, p := range payments {
		payInputs = append(payInputs, domain.PaymentInput{
			Amount:         p.Amount,
			ChannelID:      p.ChannelID,
			ChannelFeeRate: p.ChannelFeeRateSnapshot,
			Status:         p.Status,
		})
	}

	var adjs []model.FeeAdjustment
	gdb.Where("project_id = ?", project.ID).Find(&adjs)
	adjInputs := make([]domain.FeeAdjustmentInput, 0, len(adjs))
	for _, a := range adjs {
		adjInputs = append(adjInputs, domain.FeeAdjustmentInput{Amount: a.Amount})
	}

	var taxRules []model.TaxRule
	gdb.Order("sort_order ASC, id ASC").Find(&taxRules)
	taxInputs := make([]domain.TaxRuleInput, 0, len(taxRules))
	for _, r := range taxRules {
		var cids []uint
		_ = json.Unmarshal([]byte(r.ChannelIDsJSON), &cids)
		taxInputs = append(taxInputs, domain.TaxRuleInput{
			ID:         r.ID,
			Name:       r.Name,
			TaxRate:    r.TaxRate,
			BaseType:   r.BaseType,
			ChannelIDs: cids,
			IsEnabled:  r.IsEnabled,
		})
	}

	var hrCosts []model.ProjectHrCost
	gdb.Where("project_id = ?", project.ID).Find(&hrCosts)
	hrTotal := domain.Zero
	for _, h := range hrCosts {
		hrTotal = hrTotal.Add(h.Amount)
	}

	var members []model.ProjectMember
	gdb.Preload("User").Where("project_id = ?", project.ID).Find(&members)
	memInputs := make([]domain.MemberInput, 0, len(members))
	for _, m := range members {
		if m.User == nil {
			continue
		}
		memInputs = append(memInputs, domain.MemberInput{
			UserID:   m.UserID,
			RealName: m.User.RealName,
			Rate:     m.User.MemberCommissionRate,
		})
	}

	var owner model.User
	leaderName := ""
	leaderRate := decimal.Zero
	if err := gdb.First(&owner, project.OwnerID).Error; err == nil {
		leaderName = owner.RealName
		leaderRate = owner.LeaderCommissionRate
	}

	res := domain.CalculateProjectFinancials(domain.ProjectCalcInput{
		Quote:          project.CurrentQuote,
		Payments:       payInputs,
		FeeAdjustments: adjInputs,
		TaxRules:       taxInputs,
		HrCostTotal:    hrTotal,
		Members:        memInputs,
		LeaderID:       project.OwnerID,
		LeaderName:     leaderName,
		LeaderRate:     leaderRate,
		ReceivedTotal:  receivedTotal,
	})
	return res, false, nil
}
