package db

import (
	"fmt"

	"github.com/Jay-L1/ledgerflow/backend/internal/config"
	"github.com/Jay-L1/ledgerflow/backend/internal/model"
	"github.com/glebarez/sqlite"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func Open(cfg *config.Config) (*gorm.DB, error) {
	var dialector gorm.Dialector
	switch cfg.DBDriver {
	case "postgres":
		dialector = postgres.Open(cfg.DBDSN)
	default:
		dialector = sqlite.Open(cfg.DBDSN)
	}

	logLevel := logger.Warn
	if cfg.Env == "test" {
		logLevel = logger.Silent
	}

	gdb, err := gorm.Open(dialector, &gorm.Config{
		Logger: logger.Default.LogMode(logLevel),
	})
	if err != nil {
		return nil, fmt.Errorf("open db: %w", err)
	}

	if cfg.DBDriver == "sqlite" {
		gdb.Exec("PRAGMA foreign_keys = ON;")
		gdb.Exec("PRAGMA journal_mode = WAL;")
	}

	if err := AutoMigrate(gdb); err != nil {
		return nil, err
	}
	return gdb, nil
}

func AutoMigrate(gdb *gorm.DB) error {
	if err := gdb.AutoMigrate(
		&model.Department{},
		&model.User{},
		&model.UserRole{},
		&model.Customer{},
		&model.Supplier{},
		&model.PaymentChannel{},
		&model.TaxRule{},
		&model.ReceiptMethod{},
		&model.WebhookConfig{},
		&model.Project{},
		&model.ProjectMember{},
		&model.ProjectQuoteLog{},
		&model.ProjectPaymentAccount{},
		&model.PaymentRequest{},
		&model.PaymentApprovalLog{},
		&model.FeeAdjustment{},
		&model.ProjectReceipt{},
		&model.ProjectHrCost{},
		&model.ProjectSettlementSnapshot{},
		&model.CommissionBatch{},
		&model.CommissionItem{},
		&model.Attachment{},
		&model.Notification{},
		&model.AuditLog{},
	); err != nil {
		return err
	}
	if gdb.Migrator().HasColumn(&model.Project{}, "group_chat_name") {
		_ = gdb.Migrator().DropColumn(&model.Project{}, "group_chat_name")
	}
	return nil
}
