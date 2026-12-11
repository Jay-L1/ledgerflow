package handler

import (
	"net/http"

	"github.com/Jay-L1/ledgerflow/backend/internal/config"
	"github.com/Jay-L1/ledgerflow/backend/internal/domain"
	"github.com/Jay-L1/ledgerflow/backend/internal/middleware"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Server struct {
	DB  *gorm.DB
	Cfg *config.Config
}

func NewServer(gdb *gorm.DB, cfg *config.Config) *Server {
	return &Server{DB: gdb, Cfg: cfg}
}

func (s *Server) Router() *gin.Engine {
	if s.Cfg.Env == "test" || s.Cfg.Env == "production" {
		gin.SetMode(gin.ReleaseMode)
	}
	r := gin.New()
	r.Use(gin.Recovery())
	if s.Cfg.Env != "test" {
		r.Use(gin.Logger())
	}
	r.Use(middleware.CORS(s.Cfg.CORSOrigin))

	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "ledgerflow-api"})
	})

	// Public Auth
	r.POST("/api/auth/login", s.Login)
	r.POST("/api/auth/logout", s.Logout)

	// Authenticated routes
	api := r.Group("/api", middleware.AuthRequired(s.DB, s.Cfg.JWTSecret))
	{
		api.GET("/auth/me", s.Me)
		api.POST("/auth/password", s.ChangePassword)

		// Notifications
		api.GET("/notifications", s.ListNotifications)
		api.POST("/notifications/:id/read", s.MarkNotificationRead)
		api.POST("/notifications/read-all", s.MarkAllNotificationsRead)

		// Files (authenticated upload & download)
		api.POST("/files/upload", s.UploadFile)
		api.GET("/files/:uuid", s.DownloadFile)

		// Lookups usable by all authenticated users
		api.GET("/meta/options", s.GetMetaOptions)

		// Dashboard
		api.GET("/dashboard/overview", s.DashboardOverview)

		// Projects
		api.GET("/projects", s.ListProjects)
		api.POST("/projects", middleware.RequireRoles(domain.RoleLeader, domain.RoleBoss), s.CreateProject)
		api.GET("/projects/:id", s.GetProjectDetail)
		api.PUT("/projects/:id", middleware.RequireRoles(domain.RoleLeader, domain.RoleBoss), s.UpdateProject)
		api.POST("/projects/:id/quote-adjust", middleware.RequireRoles(domain.RoleLeader, domain.RoleBoss), s.AdjustProjectQuote)
		api.POST("/projects/:id/payment-accounts", middleware.RequireRoles(domain.RoleLeader, domain.RoleBoss), s.CreateProjectPaymentAccount)
		api.PUT("/projects/:id/payment-accounts/:accId", middleware.RequireRoles(domain.RoleLeader, domain.RoleBoss), s.UpdateProjectPaymentAccount)
		api.DELETE("/projects/:id/payment-accounts/:accId", middleware.RequireRoles(domain.RoleLeader, domain.RoleBoss), s.DeleteOrArchiveProjectPaymentAccount)
		api.POST("/projects/:id/hr-costs", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.AddProjectHrCost)
		api.DELETE("/projects/:id/hr-costs/:costId", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.DeleteProjectHrCost)
		api.POST("/projects/:id/fee-adjustments", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.AddFeeAdjustment)
		api.DELETE("/projects/:id/fee-adjustments/:adjId", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.DeleteFeeAdjustment)
		api.POST("/projects/:id/complete", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.CompleteProject)
		api.POST("/projects/:id/reopen", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.ReopenProject)

		// Payments
		api.GET("/payments", s.ListPayments)
		api.POST("/payments", middleware.RequireRoles(domain.RoleSales, domain.RoleLeader, domain.RoleBoss), s.CreatePayment)
		api.PUT("/payments/:id", middleware.RequireRoles(domain.RoleSales, domain.RoleLeader, domain.RoleBoss), s.UpdatePayment)
		api.POST("/payments/:id/submit", middleware.RequireRoles(domain.RoleSales, domain.RoleLeader, domain.RoleBoss), s.SubmitPayment)
		api.POST("/payments/:id/withdraw", middleware.RequireRoles(domain.RoleSales, domain.RoleLeader, domain.RoleBoss), s.WithdrawPayment)
		api.POST("/payments/:id/approve", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.ApprovePayment)
		api.POST("/payments/:id/reject", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.RejectPayment)
		api.POST("/payments/:id/mark-paid", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.MarkPaymentPaid)
		api.POST("/payments/:id/void", middleware.RequireRoles(domain.RoleSales, domain.RoleLeader, domain.RoleFinance, domain.RoleBoss), s.VoidPayment)

		// Receipts
		api.GET("/receipts", s.ListReceipts)
		api.POST("/receipts", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.CreateReceipt)
		api.PUT("/receipts/:id", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.UpdateReceipt)
		api.DELETE("/receipts/:id", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.DeleteReceipt)

		// Commissions
		api.GET("/commissions/my", s.MyCommissions)
		api.GET("/commissions/batches", middleware.RequireRoles(domain.RoleHR, domain.RoleFinance, domain.RoleBoss), s.ListCommissionBatches)
		api.POST("/commissions/batches/generate", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.GenerateCommissionBatch)
		api.POST("/commissions/batches/:id/adjustments", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.AddCommissionAdjustment)
		api.DELETE("/commissions/items/:itemId", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.DeleteCommissionItem)
		api.POST("/commissions/items/:itemId/pay", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.MarkCommissionItemPaid)
		api.POST("/commissions/batches/:id/pay-all", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.MarkCommissionBatchPaid)

		// Directory (Customers & Suppliers)
		api.GET("/customers", s.ListCustomers)
		api.POST("/customers", middleware.RequireRoles(domain.RoleLeader, domain.RoleFinance, domain.RoleBoss), s.CreateCustomer)
		api.PUT("/customers/:id", middleware.RequireRoles(domain.RoleLeader, domain.RoleFinance, domain.RoleBoss), s.UpdateCustomer)

		api.GET("/suppliers", s.ListSuppliers)
		api.POST("/suppliers", middleware.RequireRoles(domain.RoleLeader, domain.RoleFinance, domain.RoleBoss), s.CreateSupplier)
		api.PUT("/suppliers/:id", middleware.RequireRoles(domain.RoleLeader, domain.RoleFinance, domain.RoleBoss), s.UpdateSupplier)

		// Excel Import & Export
		api.POST("/excel/import", middleware.RequireRoles(domain.RoleFinance, domain.RoleBoss), s.ImportLedgerExcel)
		api.GET("/excel/export/:type", s.ExportExcel)

		// Settings & Admin
		api.GET("/settings/departments", s.ListDepartments)
		api.POST("/settings/departments", middleware.RequireRoles(domain.RoleBoss), s.CreateDepartment)
		api.PUT("/settings/departments/:id", middleware.RequireRoles(domain.RoleBoss), s.UpdateDepartment)

		api.GET("/settings/users", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss, domain.RoleFinance, domain.RoleLeader), s.ListUsers)
		api.POST("/settings/users", middleware.RequireRoles(domain.RoleBoss), s.CreateUser)
		api.PUT("/settings/users/:id", middleware.RequireRoles(domain.RoleHR, domain.RoleBoss), s.UpdateUser)
		api.POST("/settings/users/:id/reset-password", middleware.RequireRoles(domain.RoleBoss), s.ResetUserPassword)

		api.GET("/settings/channels", s.ListChannels)
		api.POST("/settings/channels", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.CreateChannel)
		api.PUT("/settings/channels/:id", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.UpdateChannel)

		api.GET("/settings/tax-rules", s.ListTaxRules)
		api.POST("/settings/tax-rules", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.CreateTaxRule)
		api.PUT("/settings/tax-rules/:id", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.UpdateTaxRule)
		api.DELETE("/settings/tax-rules/:id", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.DeleteTaxRule)

		api.GET("/settings/receipt-methods", s.ListReceiptMethods)
		api.POST("/settings/receipt-methods", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.CreateReceiptMethod)
		api.PUT("/settings/receipt-methods/:id", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance), s.UpdateReceiptMethod)

		api.GET("/settings/webhooks", middleware.RequireRoles(domain.RoleBoss), s.ListWebhooks)
		api.POST("/settings/webhooks", middleware.RequireRoles(domain.RoleBoss), s.SaveWebhook)
		api.POST("/settings/webhooks/:id/test", middleware.RequireRoles(domain.RoleBoss), s.TestWebhook)

		api.GET("/settings/audit-logs", middleware.RequireRoles(domain.RoleBoss, domain.RoleFinance, domain.RoleHR), s.ListAuditLogs)
	}

	return r
}
