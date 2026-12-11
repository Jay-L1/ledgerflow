export type RoleCode = 'sales' | 'leader' | 'finance' | 'hr' | 'boss';

export interface Department {
  id: number;
  name: string;
  status: string;
}

export interface UserInfo {
  id: number;
  username: string;
  real_name: string;
  department_id?: number | null;
  department?: Department | null;
  roles: RoleCode[];
  member_commission_rate?: string;
  leader_commission_rate?: string;
  status?: string;
}

export interface Customer {
  id: number;
  name: string;
  company_name: string;
  contact_info: string;
  remark: string;
  status: string;
  project_count?: number;
  total_quote?: string;
  total_received?: string;
}

export interface PaymentChannel {
  id: number;
  name: string;
  fee_rate: string;
  is_flex_employment: boolean;
  sort_order: number;
  status: string;
}

export interface Supplier {
  id: number;
  name: string;
  category: string;
  default_channel_id?: number | null;
  default_channel?: PaymentChannel | null;
  account_info: string;
  qr_attachments: string;
  remark: string;
  status: string;
  paid_count?: number;
  total_paid?: string;
}

export interface TaxRule {
  id: number;
  name: string;
  tax_rate: string;
  base_type: 'all_cost' | 'quote' | 'channel_cost';
  channel_ids_json: string;
  is_enabled: boolean;
  sort_order: number;
}

export interface ReceiptMethod {
  id: number;
  name: string;
  status: string;
}

export interface FileItem {
  uuid: string;
  original_name: string;
  url: string;
  download_url?: string;
  object_key?: string;
  mime_type?: string;
  size_bytes?: number;
}

export interface DocLink {
  title: string;
  url: string;
}

export interface MemberCommission {
  user_id: number;
  real_name: string;
  rate: string;
  base_profit: string;
  amount: string;
}

export interface TaxDetail {
  rule_id: number;
  name: string;
  base_type: string;
  base_amount: string;
  tax_rate: string;
  amount: string;
}

export interface ProjectFinancials {
  quote: string;
  paid_cost: string;
  pending_cost: string;
  flex_fee_auto: string;
  flex_fee_adj: string;
  flex_fee_total: string;
  gross_profit: string;
  gross_margin_rate: string | null;
  member_commissions: MemberCommission[];
  member_commission_total: string;
  tax_details: TaxDetail[];
  tax_total: string;
  hr_cost_total: string;
  net_profit: string;
  net_margin_rate: string | null;
  leader_id: number;
  leader_name: string;
  leader_rate: string;
  leader_commission: string;
  received_total: string;
  unpaid_amount: string;
  over_received_amount: string;
  receipt_rate: string | null;
  receipt_status: 'unpaid' | 'partial' | 'full';
  is_over_received: boolean;
}

export interface Project {
  id: number;
  project_code: string;
  legacy_code: string;
  name: string;
  department_id: number;
  department?: Department;
  owner_id: number;
  owner?: { id: number; real_name: string; username: string };
  customer_id: number;
  customer?: Customer;
  project_date: string;
  current_quote: string;
  status: 'active' | 'completed' | 'cancelled';
  completed_at?: string | null;
  unpaid_complete_reason?: string;
  attachments_json: string;
  doc_links_json: string;
  remark: string;
  members?: { id: number; user_id: number; user?: { id: number; real_name: string } }[];
  financials: ProjectFinancials;
  is_snapshot_locked?: boolean;
}

export interface ProjectPaymentAccount {
  id: number;
  project_id: number;
  supplier_id?: number | null;
  supplier_name: string;
  channel_id: number;
  channel?: PaymentChannel;
  bank_name?: string;
  bank_account_no?: string;
  payee_name?: string;
  account_info: string;
  qr_attachments: string;
  remark: string;
  status: string;
}

export interface PaymentApprovalLog {
  id: number;
  action: string;
  operator_id: number;
  operator?: { real_name: string };
  comment: string;
  created_at: string;
}

export interface PaymentRequest {
  id: number;
  request_no: string;
  project_id: number;
  project?: { id: number; project_code: string; name: string; current_quote: string; customer?: { name: string } };
  payment_account_id: number;
  payment_account?: ProjectPaymentAccount;
  supplier_name_snapshot: string;
  account_info_snapshot: string;
  channel_id: number;
  channel_name_snapshot: string;
  channel_fee_rate_snapshot: string;
  purpose: string;
  amount: string;
  flex_fee_amount: string;
  remark: string;
  apply_attachments_json: string;
  doc_links_json: string;
  status: 'draft' | 'pending_review' | 'pending_payment' | 'paid' | 'void';
  reject_reason: string;
  applicant_id: number;
  applicant?: { id: number; real_name: string };
  submitted_at?: string | null;
  paid_date?: string | null;
  voucher_attachments_json: string;
  pay_remark: string;
  approval_logs?: PaymentApprovalLog[];
  project_quote?: string;
  project_paid_cost?: string;
  created_at: string;
}

export interface ProjectReceipt {
  id: number;
  project_id: number;
  project?: {
    id: number;
    project_code: string;
    name: string;
    customer?: { name: string; company_name?: string };
  };
  amount: string;
  received_at: string;
  receipt_method: string;
  voucher_attachments_json: string;
  invoice_status: 'unbilled' | 'special_vat' | 'normal_vat';
  invoice_no: string;
  invoice_attachments_json: string;
  remark: string;
  operator?: { real_name: string };
  created_at?: string;
}

export interface CommissionItem {
  id: number;
  batch_id: number;
  user_id: number;
  user?: { id: number; real_name: string; department_id?: number | null; department?: Department | null };
  item_type: 'project_auto' | 'manual_adjustment';
  project_id?: number | null;
  project?: { id: number; project_code: string; name: string; department_id?: number; department?: Department | null };
  base_profit: string;
  rate: string;
  amount: string;
  reason: string;
  payout_status: 'unpaid' | 'paid';
  payout_date?: string | null;
  payout_remark: string;
  batch_no?: string;
  batch_type?: string;
  period_key?: string;
}

export interface CommissionBatch {
  id: number;
  batch_no: string;
  batch_type: 'member_monthly' | 'leader_quarterly';
  period_key: string;
  status: 'draft' | 'partial_paid' | 'paid';
  total_amount: string;
  paid_at?: string | null;
  items: CommissionItem[];
}

export interface NotificationItem {
  id: number;
  title: string;
  content: string;
  link_path: string;
  is_read: boolean;
  created_at: string;
}
