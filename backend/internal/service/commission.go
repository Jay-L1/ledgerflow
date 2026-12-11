package service

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// ParsePeriodRange parses YYYY-MM (member_monthly) or YYYY-Q1..Q4 (leader_quarterly) into [start, end).
func ParsePeriodRange(batchType, periodKey string) (time.Time, time.Time, error) {
	if batchType == domain.BatchTypeMemberMonthly {
		t, err := time.ParseInLocation("2006-01", periodKey, time.Local)
		if err != nil {
			return time.Time{}, time.Time{}, errors.New("月度周期格式应为 YYYY-MM，例如 2026-11")
		}
		return t, t.AddDate(0, 1, 0), nil
	}
	if batchType == domain.BatchTypeLeaderQuarterly {
		parts := strings.Split(periodKey, "-Q")
		if len(parts) != 2 {
			return time.Time{}, time.Time{}, errors.New("季度周期格式应为 YYYY-Q1~Q4，例如 2026-Q3")
		}
		year, err1 := strconv.Atoi(parts[0])
		q, err2 := strconv.Atoi(parts[1])
		if err1 != nil || err2 != nil || q < 1 || q > 4 {
			return time.Time{}, time.Time{}, errors.New("季度周期格式应为 YYYY-Q1~Q4")
		}
		startMonth := time.Month((q-1)*3 + 1)
		start := time.Date(year, startMonth, 1, 0, 0, 0, 0, time.Local)
		return start, start.AddDate(0, 3, 0), nil
	}
	return time.Time{}, time.Time{}, errors.New("无效的提成批次类型")
}

// GenerateOrRefreshCommissionBatch generates or updates unpaid auto items for a period from locked snapshots.
func GenerateOrRefreshCommissionBatch(gdb *gorm.DB, batchType, periodKey string, operatorID uint) (*model.CommissionBatch, error) {
	start, end, err := ParsePeriodRange(batchType, periodKey)
	if err != nil {
		return nil, err
	}

	var batch model.CommissionBatch
	err = gdb.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("batch_type = ? AND period_key = ?", batchType, periodKey).First(&batch).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				prefix := "CM"
				if batchType == domain.BatchTypeLeaderQuarterly {
					prefix = "CQ"
				}
				batch = model.CommissionBatch{
					BatchNo:   fmt.Sprintf("%s-%s", prefix, strings.ReplaceAll(periodKey, "-", "")),
					BatchType: batchType,
					PeriodKey: periodKey,
					Status:    domain.BatchStatusDraft,
					CreatedBy: operatorID,
				}
				if err := tx.Create(&batch).Error; err != nil {
					return err
				}
			} else {
				return err
			}
		}

		if batch.Status == domain.BatchStatusPaid {
			return errors.New("该提成批次已全部发放并锁定，无法重新生成")
		}

		// Delete only UNPAID auto items so paid items & manual adjustments remain untouched
		if err := tx.Where("batch_id = ? AND item_type = ? AND payout_status = ?",
			batch.ID, domain.CommissionItemTypeAuto, domain.PayoutStatusUnpaid).
			Delete(&model.CommissionItem{}).Error; err != nil {
			return err
		}

		// Find already paid project+user pairs in this batch to avoid duplicating them
		var existingPaid []model.CommissionItem
		tx.Where("batch_id = ? AND item_type = ? AND payout_status = ?",
			batch.ID, domain.CommissionItemTypeAuto, domain.PayoutStatusPaid).Find(&existingPaid)
		paidKey := make(map[string]bool)
		for _, it := range existingPaid {
			if it.ProjectID != nil {
				paidKey[fmt.Sprintf("%d:%d", *it.ProjectID, it.UserID)] = true
			}
		}

		// Find all completed projects whose completed_at falls in [start, end)
		var projects []model.Project
		if err := tx.Where("status = ? AND completed_at >= ? AND completed_at < ?",
			domain.ProjectStatusCompleted, start, end).Find(&projects).Error; err != nil {
			return err
		}

		for _, p := range projects {
			var snap model.ProjectSettlementSnapshot
			if err := tx.Where("project_id = ? AND is_active = ?", p.ID, true).First(&snap).Error; err != nil {
				continue
			}
			pid := p.ID
			if batchType == domain.BatchTypeMemberMonthly {
				var mComms []domain.MemberCommissionResult
				_ = json.Unmarshal([]byte(snap.MemberCommissionsJSON), &mComms)
				for _, mc := range mComms {
					if paidKey[fmt.Sprintf("%d:%d", p.ID, mc.UserID)] {
						continue
					}
					item := model.CommissionItem{
						BatchID:      batch.ID,
						UserID:       mc.UserID,
						ItemType:     domain.CommissionItemTypeAuto,
						ProjectID:    &pid,
						BaseProfit:   snap.GrossProfit,
						Rate:         mc.Rate,
						Amount:       mc.Amount,
						Reason:       fmt.Sprintf("项目 %s 完结自动计提（总利润）", p.ProjectCode),
						PayoutStatus: domain.PayoutStatusUnpaid,
					}
					if err := tx.Create(&item).Error; err != nil {
						return err
					}
				}
			} else {
				if paidKey[fmt.Sprintf("%d:%d", p.ID, snap.LeaderID)] {
					continue
				}
				item := model.CommissionItem{
					BatchID:      batch.ID,
					UserID:       snap.LeaderID,
					ItemType:     domain.CommissionItemTypeAuto,
					ProjectID:    &pid,
					BaseProfit:   snap.NetProfit,
					Rate:         snap.LeaderRate,
					Amount:       snap.LeaderCommission,
					Reason:       fmt.Sprintf("项目 %s 完结自动计提（净利润）", p.ProjectCode),
					PayoutStatus: domain.PayoutStatusUnpaid,
				}
				if err := tx.Create(&item).Error; err != nil {
					return err
				}
			}
		}

		return RecalculateBatchTotals(tx, batch.ID)
	})
	if err != nil {
		return nil, err
	}

	gdb.Preload("Items.User.Department").Preload("Items.Project.Department").First(&batch, batch.ID)
	return &batch, nil
}

func RecalculateBatchTotals(tx *gorm.DB, batchID uint) error {
	var items []model.CommissionItem
	if err := tx.Where("batch_id = ?", batchID).Find(&items).Error; err != nil {
		return err
	}
	total := decimal.Zero
	paidCount := 0
	for _, it := range items {
		total = total.Add(it.Amount)
		if it.PayoutStatus == domain.PayoutStatusPaid {
			paidCount++
		}
	}
	status := domain.BatchStatusDraft
	var paidAt *time.Time
	if len(items) > 0 && paidCount == len(items) {
		status = domain.BatchStatusPaid
		now := time.Now()
		paidAt = &now
	} else if paidCount > 0 {
		status = domain.BatchStatusPartialPaid
	}
	return tx.Model(&model.CommissionBatch{}).Where("id = ?", batchID).Updates(map[string]any{
		"total_amount": domain.RoundMoney(total),
		"status":       status,
		"paid_at":      paidAt,
	}).Error
}
