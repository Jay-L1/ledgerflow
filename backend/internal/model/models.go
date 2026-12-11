package model

import (
	"time"

	"github.com/shopspring/decimal"
)

type Department struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	Name      string    `gorm:"size:64;uniqueIndex;not null" json:"name"`
	Status    string    `gorm:"size:16;not null;default:active" json:"status"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type User struct {
	ID                   uint            `gorm:"primaryKey" json:"id"`
	Username             string          `gorm:"size:64;uniqueIndex;not null" json:"username"`
	PasswordHash         string          `gorm:"size:255;not null" json:"-"`
	RealName             string          `gorm:"size:64;not null" json:"real_name"`
	DepartmentID         *uint           `gorm:"index" json:"department_id"`
	Department           *Department     `gorm:"foreignKey:DepartmentID" json:"department,omitempty"`
	MemberCommissionRate decimal.Decimal `gorm:"type:decimal(6,4);not null;default:0.1000" json:"member_commission_rate"`
	LeaderCommissionRate decimal.Decimal `gorm:"type:decimal(6,4);not null;default:0.1500" json:"leader_commission_rate"`
	Status               string          `gorm:"size:16;not null;default:active" json:"status"` // active | disabled
	Roles                []UserRole      `gorm:"foreignKey:UserID" json:"roles,omitempty"`
	CreatedAt            time.Time       `json:"created_at"`
	UpdatedAt            time.Time       `json:"updated_at"`
}

type UserRole struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	UserID    uint      `gorm:"uniqueIndex:idx_user_role;not null" json:"user_id"`
	RoleCode  string    `gorm:"size:32;uniqueIndex:idx_user_role;not null" json:"role_code"` // sales|leader|finance|hr|boss
	CreatedAt time.Time `json:"created_at"`
}

type Customer struct {
	ID          uint      `gorm:"primaryKey" json:"id"`
	Name        string    `gorm:"size:128;uniqueIndex;not null" json:"name"`
	CompanyName string    `gorm:"size:160" json:"company_name"`
	ContactInfo string    `gorm:"size:160" json:"contact_info"`
	Remark      string    `gorm:"type:text" json:"remark"`
	Status      string    `gorm:"size:16;not null;default:active" json:"status"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type Supplier struct {
	ID               uint            `gorm:"primaryKey" json:"id"`
	Name             string          `gorm:"size:128;uniqueIndex;not null" json:"name"`
	Category         string          `gorm:"size:64" json:"category"`
	DefaultChannelID *uint           `json:"default_channel_id"`
	DefaultChannel   *PaymentChannel `gorm:"foreignKey:DefaultChannelID" json:"default_channel,omitempty"`
	AccountInfo      string          `gorm:"type:text" json:"account_info"`
	QRAttachments    string          `gorm:"type:text;default:'[]'" json:"qr_attachments"`
	Remark           string          `gorm:"type:text" json:"remark"`
	Status           string          `gorm:"size:16;not null;default:active" json:"status"`
	CreatedAt        time.Time       `json:"created_at"`
	UpdatedAt        time.Time       `json:"updated_at"`
}

type PaymentChannel struct {
	ID               uint            `gorm:"primaryKey" json:"id"`
	Name             string          `gorm:"size:64;uniqueIndex;not null" json:"name"`
	FeeRate          decimal.Decimal `gorm:"type:decimal(6,4);not null;default:0" json:"fee_rate"`
	IsFlexEmployment bool            `gorm:"not null;default:false" json:"is_flex_employment"`
	SortOrder        int             `gorm:"not null;default:0" json:"sort_order"`
	Status           string          `gorm:"size:16;not null;default:active" json:"status"`
	CreatedAt        time.Time       `json:"created_at"`
	UpdatedAt        time.Time       `json:"updated_at"`
}

type TaxRule struct {
	ID             uint            `gorm:"primaryKey" json:"id"`
	Name           string          `gorm:"size:64;not null" json:"name"`
	TaxRate        decimal.Decimal `gorm:"type:decimal(6,4);not null;default:0" json:"tax_rate"`
	BaseType       string          `gorm:"size:32;not null;default:all_cost" json:"base_type"` // all_cost|quote|channel_cost
	ChannelIDsJSON string          `gorm:"type:text;default:'[]'" json:"channel_ids_json"`
	IsEnabled      bool            `gorm:"not null;default:true" json:"is_enabled"`
	SortOrder      int             `gorm:"not null;default:0" json:"sort_order"`
	CreatedAt      time.Time       `json:"created_at"`
	UpdatedAt      time.Time       `json:"updated_at"`
}

type ReceiptMethod struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	Name      string    `gorm:"size:64;uniqueIndex;not null" json:"name"`
	SortOrder int       `gorm:"not null;default:0" json:"sort_order"`
	Status    string    `gorm:"size:16;not null;default:active" json:"status"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type WebhookConfig struct {
	ID         uint      `gorm:"primaryKey" json:"id"`
	Name       string    `gorm:"size:64;not null" json:"name"`
	Provider   string    `gorm:"size:32;not null;default:feishu" json:"provider"` // feishu | wecom
	WebhookURL string    `gorm:"size:512;not null" json:"webhook_url"`
	EventsJSON string    `gorm:"type:text;default:'[]'" json:"events_json"`
	IsEnabled  bool      `gorm:"not null;default:false" json:"is_enabled"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type Project struct {
	ID                   uint            `gorm:"primaryKey" json:"id"`
	ProjectCode          string          `gorm:"size:32;uniqueIndex;not null" json:"project_code"`
	LegacyCode           string          `gorm:"size:64;index" json:"legacy_code"`
	Name                 string          `gorm:"size:160;not null" json:"name"`
	DepartmentID         uint            `gorm:"index;not null" json:"department_id"`
	Department           *Department     `gorm:"foreignKey:DepartmentID" json:"department,omitempty"`
	OwnerID              uint            `gorm:"index;not null" json:"owner_id"`
	Owner                *User           `gorm:"foreignKey:OwnerID" json:"owner,omitempty"`
	CustomerID           uint            `gorm:"index;not null" json:"customer_id"`
	Customer             *Customer       `gorm:"foreignKey:CustomerID" json:"customer,omitempty"`
	GroupChatName        string          `gorm:"size:160" json:"group_chat_name"`
	ProjectDate          time.Time       `gorm:"index;not null" json:"project_date"`
	CurrentQuote         decimal.Decimal `gorm:"type:decimal(14,2);not null;default:0" json:"current_quote"`
	Status               string          `gorm:"size:24;index;not null;default:active" json:"status"` // active|completed|cancelled
	CompletedAt          *time.Time      `gorm:"index" json:"completed_at"`
	CompletedBy          *uint           `json:"completed_by"`
	UnpaidCompleteReason string          `gorm:"type:text" json:"unpaid_complete_reason"`
	AttachmentsJSON      string          `gorm:"type:text;default:'[]'" json:"attachments_json"`
	DocLinksJSON         string          `gorm:"type:text;default:'[]'" json:"doc_links_json"`
	Remark               string          `gorm:"type:text" json:"remark"`
	Members              []ProjectMember `gorm:"foreignKey:ProjectID" json:"members,omitempty"`
	CreatedAt            time.Time       `json:"created_at"`
	UpdatedAt            time.Time       `json:"updated_at"`
}

type ProjectMember struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	ProjectID uint      `gorm:"uniqueIndex:idx_proj_member;not null" json:"project_id"`
	UserID    uint      `gorm:"uniqueIndex:idx_proj_member;not null" json:"user_id"`
	User      *User     `gorm:"foreignKey:UserID" json:"user,omitempty"`
	CreatedAt time.Time `json:"created_at"`
}

type ProjectQuoteLog struct {
	ID          uint            `gorm:"primaryKey" json:"id"`
	ProjectID   uint            `gorm:"index;not null" json:"project_id"`
	OldQuote    decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"old_quote"`
	NewQuote    decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"new_quote"`
	DeltaAmount decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"delta_amount"`
	Reason      string          `gorm:"type:text;not null" json:"reason"`
	OperatorID  uint            `gorm:"not null" json:"operator_id"`
	Operator    *User           `gorm:"foreignKey:OperatorID" json:"operator,omitempty"`
	CreatedAt   time.Time       `json:"created_at"`
}

type ProjectPaymentAccount struct {
	ID            uint            `gorm:"primaryKey" json:"id"`
	ProjectID     uint            `gorm:"index;not null" json:"project_id"`
	SupplierID    *uint           `gorm:"index" json:"supplier_id"`
	SupplierName  string          `gorm:"size:128;not null" json:"supplier_name"`
	ChannelID     uint            `gorm:"index;not null" json:"channel_id"`
	Channel       *PaymentChannel `gorm:"foreignKey:ChannelID" json:"channel,omitempty"`
	BankName      string          `gorm:"size:128" json:"bank_name"`
	BankAccountNo string          `gorm:"size:64" json:"bank_account_no"`
	PayeeName     string          `gorm:"size:128" json:"payee_name"`
	AccountInfo   string          `gorm:"type:text" json:"account_info"`
	QRAttachments string          `gorm:"type:text;default:'[]'" json:"qr_attachments"`
	Remark        string          `gorm:"type:text" json:"remark"`
	Status        string          `gorm:"size:16;not null;default:active" json:"status"` // active|archived
	CreatedAt     time.Time       `json:"created_at"`
	UpdatedAt     time.Time       `json:"updated_at"`
}

type PaymentRequest struct {
	ID                     uint                   `gorm:"primaryKey" json:"id"`
	RequestNo              string                 `gorm:"size:40;uniqueIndex;not null" json:"request_no"`
	ProjectID              uint                   `gorm:"index;not null" json:"project_id"`
	Project                *Project               `gorm:"foreignKey:ProjectID" json:"project,omitempty"`
	PaymentAccountID       uint                   `gorm:"index;not null" json:"payment_account_id"`
	PaymentAccount         *ProjectPaymentAccount `gorm:"foreignKey:PaymentAccountID" json:"payment_account,omitempty"`
	SupplierNameSnapshot   string                 `gorm:"size:128;not null" json:"supplier_name_snapshot"`
	AccountInfoSnapshot    string                 `gorm:"type:text" json:"account_info_snapshot"`
	ChannelID              uint                   `gorm:"index;not null" json:"channel_id"`
	ChannelNameSnapshot    string                 `gorm:"size:64;not null" json:"channel_name_snapshot"`
	ChannelFeeRateSnapshot decimal.Decimal        `gorm:"type:decimal(6,4);not null;default:0" json:"channel_fee_rate_snapshot"`
	Purpose                string                 `gorm:"size:255;not null" json:"purpose"`
	Amount                 decimal.Decimal        `gorm:"type:decimal(14,2);not null" json:"amount"`
	FlexFeeAmount          decimal.Decimal        `gorm:"type:decimal(14,2);not null;default:0" json:"flex_fee_amount"`
	Remark                 string                 `gorm:"type:text" json:"remark"`
	ApplyAttachmentsJSON   string                 `gorm:"type:text;default:'[]'" json:"apply_attachments_json"`
	DocLinksJSON           string                 `gorm:"type:text;default:'[]'" json:"doc_links_json"`
	Status                 string                 `gorm:"size:24;index;not null;default:draft" json:"status"`
	RejectReason           string                 `gorm:"type:text" json:"reject_reason"`
	ApplicantID            uint                   `gorm:"index;not null" json:"applicant_id"`
	Applicant              *User                  `gorm:"foreignKey:ApplicantID" json:"applicant,omitempty"`
	SubmittedAt            *time.Time             `json:"submitted_at"`
	PaidDate               *time.Time             `gorm:"index" json:"paid_date"`
	PaidBy                 *uint                  `json:"paid_by"`
	VoucherAttachmentsJSON string                 `gorm:"type:text;default:'[]'" json:"voucher_attachments_json"`
	PayRemark              string                 `gorm:"type:text" json:"pay_remark"`
	ApprovalLogs           []PaymentApprovalLog   `gorm:"foreignKey:PaymentRequestID" json:"approval_logs,omitempty"`
	CreatedAt              time.Time              `json:"created_at"`
	UpdatedAt              time.Time              `json:"updated_at"`
}

type PaymentApprovalLog struct {
	ID               uint      `gorm:"primaryKey" json:"id"`
	PaymentRequestID uint      `gorm:"index;not null" json:"payment_request_id"`
	Action           string    `gorm:"size:24;not null" json:"action"` // submit|withdraw|approve|reject|mark_paid|void
	OperatorID       uint      `gorm:"not null" json:"operator_id"`
	Operator         *User     `gorm:"foreignKey:OperatorID" json:"operator,omitempty"`
	Comment          string    `gorm:"type:text" json:"comment"`
	CreatedAt        time.Time `json:"created_at"`
}

type FeeAdjustment struct {
	ID           uint            `gorm:"primaryKey" json:"id"`
	ProjectID    uint            `gorm:"index;not null" json:"project_id"`
	Amount       decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"amount"`
	OccurredDate time.Time       `gorm:"not null" json:"occurred_date"`
	Reason       string          `gorm:"type:text;not null" json:"reason"`
	OperatorID   uint            `gorm:"not null" json:"operator_id"`
	Operator     *User           `gorm:"foreignKey:OperatorID" json:"operator,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
}

type ProjectReceipt struct {
	ID                     uint            `gorm:"primaryKey" json:"id"`
	ProjectID              uint            `gorm:"index;not null" json:"project_id"`
	Project                *Project        `gorm:"foreignKey:ProjectID" json:"project,omitempty"`
	Amount                 decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"amount"`
	ReceivedAt             time.Time       `gorm:"index;not null" json:"received_at"`
	ReceiptMethod          string          `gorm:"size:64;not null" json:"receipt_method"`
	VoucherAttachmentsJSON string          `gorm:"type:text;default:'[]'" json:"voucher_attachments_json"`
	InvoiceStatus          string          `gorm:"size:32;not null;default:unbilled" json:"invoice_status"` // unbilled|special_vat|normal_vat
	InvoiceNo              string          `gorm:"size:64" json:"invoice_no"`
	InvoiceAttachmentsJSON string          `gorm:"type:text;default:'[]'" json:"invoice_attachments_json"`
	Remark                 string          `gorm:"type:text" json:"remark"`
	OperatorID             uint            `gorm:"not null" json:"operator_id"`
	Operator               *User           `gorm:"foreignKey:OperatorID" json:"operator,omitempty"`
	CreatedAt              time.Time       `json:"created_at"`
	UpdatedAt              time.Time       `json:"updated_at"`
}

type ProjectHrCost struct {
	ID         uint            `gorm:"primaryKey" json:"id"`
	ProjectID  uint            `gorm:"index;not null" json:"project_id"`
	MemberName string          `gorm:"size:64;not null" json:"member_name"`
	RoleDesc   string          `gorm:"size:64" json:"role_desc"`
	Amount     decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"amount"`
	IsLumpSum  bool            `gorm:"not null;default:false" json:"is_lump_sum"`
	Remark     string          `gorm:"type:text" json:"remark"`
	OperatorID uint            `gorm:"not null" json:"operator_id"`
	Operator   *User           `gorm:"foreignKey:OperatorID" json:"operator,omitempty"`
	CreatedAt  time.Time       `json:"created_at"`
	UpdatedAt  time.Time       `json:"updated_at"`
}

type ProjectSettlementSnapshot struct {
	ID                    uint            `gorm:"primaryKey" json:"id"`
	ProjectID             uint            `gorm:"index;not null" json:"project_id"`
	Quote                 decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"quote"`
	PaidCost              decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"paid_cost"`
	FlexFeeAuto           decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"flex_fee_auto"`
	FlexFeeAdj            decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"flex_fee_adj"`
	FlexFeeTotal          decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"flex_fee_total"`
	GrossProfit           decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"gross_profit"`
	TaxDetailJSON         string          `gorm:"type:text;default:'[]'" json:"tax_detail_json"`
	TaxTotal              decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"tax_total"`
	HrCostTotal           decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"hr_cost_total"`
	MemberCommissionsJSON string          `gorm:"type:text;default:'[]'" json:"member_commissions_json"`
	MemberCommissionTotal decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"member_commission_total"`
	NetProfit             decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"net_profit"`
	LeaderID              uint            `gorm:"not null" json:"leader_id"`
	LeaderName            string          `gorm:"size:64;not null" json:"leader_name"`
	LeaderRate            decimal.Decimal `gorm:"type:decimal(6,4);not null" json:"leader_rate"`
	LeaderCommission      decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"leader_commission"`
	IsActive              bool            `gorm:"index;not null;default:true" json:"is_active"`
	CreatedBy             uint            `gorm:"not null" json:"created_by"`
	CreatedAt             time.Time       `json:"created_at"`
}

type CommissionBatch struct {
	ID          uint             `gorm:"primaryKey" json:"id"`
	BatchNo     string           `gorm:"size:40;uniqueIndex;not null" json:"batch_no"`
	BatchType   string           `gorm:"size:32;uniqueIndex:idx_batch_period;not null" json:"batch_type"` // member_monthly|leader_quarterly
	PeriodKey   string           `gorm:"size:16;uniqueIndex:idx_batch_period;not null" json:"period_key"` // 2026-11 | 2026-Q3
	Status      string           `gorm:"size:24;not null;default:draft" json:"status"`                   // draft|partial_paid|paid
	TotalAmount decimal.Decimal  `gorm:"type:decimal(14,2);not null;default:0" json:"total_amount"`
	CreatedBy   uint             `gorm:"not null" json:"created_by"`
	PaidAt      *time.Time       `json:"paid_at"`
	Items       []CommissionItem `gorm:"foreignKey:BatchID" json:"items,omitempty"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
}

type CommissionItem struct {
	ID           uint            `gorm:"primaryKey" json:"id"`
	BatchID      uint            `gorm:"index;not null" json:"batch_id"`
	UserID       uint            `gorm:"index;not null" json:"user_id"`
	User         *User           `gorm:"foreignKey:UserID" json:"user,omitempty"`
	ItemType     string          `gorm:"size:32;not null" json:"item_type"` // project_auto|manual_adjustment
	ProjectID    *uint           `gorm:"index" json:"project_id"`
	Project      *Project        `gorm:"foreignKey:ProjectID" json:"project,omitempty"`
	BaseProfit   decimal.Decimal `gorm:"type:decimal(14,2);not null;default:0" json:"base_profit"`
	Rate         decimal.Decimal `gorm:"type:decimal(6,4);not null;default:0" json:"rate"`
	Amount       decimal.Decimal `gorm:"type:decimal(14,2);not null" json:"amount"`
	Reason       string          `gorm:"type:text" json:"reason"`
	PayoutStatus string          `gorm:"size:16;not null;default:unpaid" json:"payout_status"` // unpaid|paid
	PayoutDate   *time.Time      `json:"payout_date"`
	PayoutRemark string          `gorm:"type:text" json:"payout_remark"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

type Attachment struct {
	ID           uint      `gorm:"primaryKey" json:"id"`
	UUID         string    `gorm:"size:64;uniqueIndex;not null" json:"uuid"`
	OriginalName string    `gorm:"size:255;not null" json:"original_name"`
	StoredPath   string    `gorm:"size:512;not null" json:"-"`
	MimeType     string    `gorm:"size:128;not null" json:"mime_type"`
	SizeBytes    int64     `gorm:"not null" json:"size_bytes"`
	UploadedBy   uint      `gorm:"not null" json:"uploaded_by"`
	CreatedAt    time.Time `json:"created_at"`
}

type Notification struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	UserID    uint      `gorm:"index;not null" json:"user_id"`
	Title     string    `gorm:"size:160;not null" json:"title"`
	Content   string    `gorm:"type:text;not null" json:"content"`
	LinkPath  string    `gorm:"size:255" json:"link_path"`
	IsRead    bool      `gorm:"index;not null;default:false" json:"is_read"`
	CreatedAt time.Time `json:"created_at"`
}

type AuditLog struct {
	ID         uint      `gorm:"primaryKey" json:"id"`
	OperatorID uint      `gorm:"index;not null" json:"operator_id"`
	Operator   *User     `gorm:"foreignKey:OperatorID" json:"operator,omitempty"`
	Module     string    `gorm:"size:40;index;not null" json:"module"`
	Action     string    `gorm:"size:40;not null" json:"action"`
	TargetType string    `gorm:"size:40;not null" json:"target_type"`
	TargetID   uint      `gorm:"index;not null" json:"target_id"`
	DetailJSON string    `gorm:"type:text" json:"detail_json"`
	IP         string    `gorm:"size:64" json:"ip"`
	CreatedAt  time.Time `json:"created_at"`
}
