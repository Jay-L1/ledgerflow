package handler_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Jay-L1/ledgerflow/backend/internal/auth"
	"github.com/Jay-L1/ledgerflow/backend/internal/config"
	"github.com/Jay-L1/ledgerflow/backend/internal/db"
	"github.com/Jay-L1/ledgerflow/backend/internal/handler"
	"github.com/Jay-L1/ledgerflow/backend/internal/storage"
	"github.com/alicebob/miniredis/v2"
	"github.com/gin-gonic/gin"
	"github.com/xuri/excelize/v2"
)

type testEnv struct {
	router  *gin.Engine
	srv     *handler.Server
	mr      *miniredis.Miniredis
	storage *storage.MemoryProvider
}

func setupTestEnv(t *testing.T) *testEnv {
	t.Helper()
	tmpDir := t.TempDir()
	mr := miniredis.RunT(t)
	tokenStore := auth.NewRedisTokenStore(mr.Addr(), "", 0)
	t.Cleanup(func() { _ = tokenStore.Close() })
	memStore := storage.NewMemoryProvider()

	cfg := &config.Config{
		Port:              "0",
		Env:               "test",
		JWTSecret:         "test-secret-key",
		DBDriver:          "sqlite",
		DBDSN:             tmpDir + "/test.db",
		RedisAddr:         mr.Addr(),
		TokenTTLHours:     24,
		OSSPrefix:         "ledgerflow-test/",
		OSSSignTTLSeconds: 900,
		SeedDemoData:      true,
	}
	gdb, err := db.Open(cfg)
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	if err := db.SeedDemoData(gdb); err != nil {
		t.Fatalf("seed demo data: %v", err)
	}
	srv := handler.NewServer(gdb, cfg, tokenStore, memStore)
	return &testEnv{router: srv.Router(), srv: srv, mr: mr, storage: memStore}
}

func (e *testEnv) login(t *testing.T, username string) []*http.Cookie {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"username": username, "password": "123456"})
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	e.router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("login %s failed: code=%d body=%s", username, w.Code, w.Body.String())
	}
	return w.Result().Cookies()
}

func (e *testEnv) doJSON(t *testing.T, cookies []*http.Cookie, method, path string, payload any) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, _ := json.Marshal(payload)
		reader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, reader)
	req.Header.Set("Content-Type", "application/json")
	for _, ck := range cookies {
		req.AddCookie(ck)
	}
	w := httptest.NewRecorder()
	e.router.ServeHTTP(w, req)
	return w
}

func TestEndToEndBusinessLifecycleAndSnapshotIsolation(t *testing.T) {
	env := setupTestEnv(t)

	leaderCookies := env.login(t, "leader")   // 暮色 (dept1, leaderRate 15%)
	salesCookies := env.login(t, "sales")     // 晓晓 (dept1, memberRate 10%)
	sales3Cookies := env.login(t, "sales3")   // 柚子 (dept2, unrelated to dept1 project)
	financeCookies := env.login(t, "finance") // 林财务
	hrCookies := env.login(t, "hr")           // 陈人事
	bossCookies := env.login(t, "boss")       // 成老师

	// Look up meta options to get channel IDs & sales user ID
	metaRes := env.doJSON(t, leaderCookies, http.MethodGet, "/api/meta/options", nil)
	if metaRes.Code != http.StatusOK {
		t.Fatalf("meta options failed: %d", metaRes.Code)
	}
	var meta struct {
		Channels []struct {
			ID   uint   `json:"id"`
			Name string `json:"name"`
		} `json:"channels"`
		Users []struct {
			ID       uint   `json:"id"`
			Username string `json:"username"`
		} `json:"users"`
	}
	_ = json.Unmarshal(metaRes.Body.Bytes(), &meta)

	var cloudChID, corpChID, salesID, leaderID uint
	for _, ch := range meta.Channels {
		if ch.Name == "云账户" {
			cloudChID = ch.ID
		}
		if ch.Name == "对公转账" {
			corpChID = ch.ID
		}
	}
	for _, u := range meta.Users {
		if u.Username == "sales" {
			salesID = u.ID
		}
		if u.Username == "leader" {
			leaderID = u.ID
		}
	}

	// AC-01 & Rule #1: Owner cannot simultaneously be member
	badCreate := env.doJSON(t, leaderCookies, http.MethodPost, "/api/projects", map[string]any{
		"name":              "测试双角色拦截",
		"owner_id":          leaderID,
		"member_ids":        []uint{leaderID},
		"new_customer_name": "测试客户A",
		"project_date":      "2026-12-01",
		"initial_quote":     "40000.00",
	})
	if badCreate.Code != http.StatusBadRequest {
		t.Fatalf("expected owner-as-member to be rejected, got %d", badCreate.Code)
	}

	// Create valid AC-04 project (initial quote 35000, then adjust to 40000)
	createRes := env.doJSON(t, leaderCookies, http.MethodPost, "/api/projects", map[string]any{
		"name":              "AC04 标准验收项目",
		"owner_id":          leaderID,
		"member_ids":        []uint{salesID},
		"new_customer_name": "验收大客户",
		"project_date":      "2026-12-01",
		"initial_quote":     "35000.00",
		"payment_accounts": []map[string]any{
			{"supplier_name": "云账户达人", "channel_id": cloudChID, "account_info": "云账户批次"},
			{"supplier_name": "对公供应商", "channel_id": corpChID, "payee_name": "测试对公有限公司", "bank_name": "招商银行上海分行", "bank_account_no": "6225888812345678"},
		},
	})
	if createRes.Code != http.StatusCreated {
		t.Fatalf("create project failed: %d %s", createRes.Code, createRes.Body.String())
	}
	var created struct {
		Project struct {
			ID          uint   `json:"id"`
			ProjectCode string `json:"project_code"`
		} `json:"project"`
	}
	_ = json.Unmarshal(createRes.Body.Bytes(), &created)
	projID := created.Project.ID
	if len(created.Project.ProjectCode) != 16 {
		t.Fatalf("expected 16-char auto project code, got %q", created.Project.ProjectCode)
	}

	// RBAC check: unrelated sales3 must be forbidden from viewing projID
	forbidRes := env.doJSON(t, sales3Cookies, http.MethodGet, fmt.Sprintf("/api/projects/%d", projID), nil)
	if forbidRes.Code != http.StatusForbidden {
		t.Fatalf("expected sales3 to get 403 on unrelated project, got %d", forbidRes.Code)
	}

	// AC-02: Quote adjustment requires reason & logs history
	adjRes := env.doJSON(t, leaderCookies, http.MethodPost, fmt.Sprintf("/api/projects/%d/quote-adjust", projID), map[string]any{
		"new_quote": "40000.00",
		"reason":    "客户追加二期分发预算 +5000",
	})
	if adjRes.Code != http.StatusOK {
		t.Fatalf("quote adjust failed: %d %s", adjRes.Code, adjRes.Body.String())
	}

	// Load detail to get payment account IDs
	detailRes := env.doJSON(t, leaderCookies, http.MethodGet, fmt.Sprintf("/api/projects/%d", projID), nil)
	var detail struct {
		PaymentAccounts []struct {
			ID        uint `json:"id"`
			ChannelID uint `json:"channel_id"`
		} `json:"payment_accounts"`
	}
	_ = json.Unmarshal(detailRes.Body.Bytes(), &detail)
	var cloudAccID, corpAccID uint
	for _, a := range detail.PaymentAccounts {
		if a.ChannelID == cloudChID {
			cloudAccID = a.ID
		}
		if a.ChannelID == corpChID {
			corpAccID = a.ID
		}
	}

	// AC-03: Sales creates payment 1 (cloud 10000), submits, withdraws, resubmits, Finance rejects, Sales resubmits, Finance approves, tries completing project (must BLOCK!), then marks paid!
	p1Res := env.doJSON(t, salesCookies, http.MethodPost, "/api/payments", map[string]any{
		"project_id":         projID,
		"payment_account_id": cloudAccID,
		"purpose":            "云账户达人结算",
		"amount":             "10000.00",
		"submit_immediately": true,
	})
	if p1Res.Code != http.StatusCreated {
		t.Fatalf("create payment 1 failed: %d %s", p1Res.Code, p1Res.Body.String())
	}
	var p1 struct {
		Payment struct {
			ID uint `json:"id"`
		} `json:"payment"`
	}
	_ = json.Unmarshal(p1Res.Body.Bytes(), &p1)
	p1ID := p1.Payment.ID

	// Withdraw -> resubmit -> reject -> resubmit -> approve
	if w := env.doJSON(t, salesCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/withdraw", p1ID), nil); w.Code != http.StatusOK {
		t.Fatalf("withdraw failed: %d %s", w.Code, w.Body.String())
	}
	if w := env.doJSON(t, salesCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/submit", p1ID), nil); w.Code != http.StatusOK {
		t.Fatalf("resubmit failed: %d %s", w.Code, w.Body.String())
	}
	if w := env.doJSON(t, financeCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/reject", p1ID), map[string]any{"reason": "缺少结款明细表"}); w.Code != http.StatusOK {
		t.Fatalf("reject failed: %d %s", w.Code, w.Body.String())
	}
	if w := env.doJSON(t, salesCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/submit", p1ID), nil); w.Code != http.StatusOK {
		t.Fatalf("resubmit after reject failed: %d %s", w.Code, w.Body.String())
	}
	if w := env.doJSON(t, financeCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/approve", p1ID), nil); w.Code != http.StatusOK {
		t.Fatalf("approve failed: %d %s", w.Code, w.Body.String())
	}

	// Rule #2: HR attempting to complete while payment 1 is still pending_payment MUST be blocked!
	blockComp := env.doJSON(t, hrCookies, http.MethodPost, fmt.Sprintf("/api/projects/%d/complete", projID), map[string]any{
		"unpaid_complete_reason": "测试强行完结",
	})
	if blockComp.Code != http.StatusBadRequest {
		t.Fatalf("expected completion to be blocked by pending payment, got %d", blockComp.Code)
	}

	// Mark payment 1 paid (must fail without voucher, succeed with voucher)
	noVoucher := env.doJSON(t, financeCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/mark-paid", p1ID), map[string]any{
		"paid_date":                "2026-12-05",
		"voucher_attachments_json": "[]",
	})
	if noVoucher.Code != http.StatusBadRequest {
		t.Fatalf("expected mark-paid without voucher to fail, got %d", noVoucher.Code)
	}
	paid1 := env.doJSON(t, financeCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/mark-paid", p1ID), map[string]any{
		"paid_date":                "2026-12-05",
		"voucher_attachments_json": `[{"uuid":"v1","original_name":"回单1.png","url":"/api/files/v1"}]`,
	})
	if paid1.Code != http.StatusOK {
		t.Fatalf("mark-paid 1 failed: %d %s", paid1.Code, paid1.Body.String())
	}

	// Payment 2: Corp 10000 -> approve -> paid
	p2Res := env.doJSON(t, leaderCookies, http.MethodPost, "/api/payments", map[string]any{
		"project_id":         projID,
		"payment_account_id": corpAccID,
		"purpose":            "对公渠道结算",
		"amount":             "10000.00",
		"submit_immediately": true,
	})
	var p2 struct {
		Payment struct {
			ID uint `json:"id"`
		} `json:"payment"`
	}
	_ = json.Unmarshal(p2Res.Body.Bytes(), &p2)
	env.doJSON(t, financeCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/approve", p2.Payment.ID), nil)
	env.doJSON(t, financeCookies, http.MethodPost, fmt.Sprintf("/api/payments/%d/mark-paid", p2.Payment.ID), map[string]any{
		"paid_date":                "2026-12-06",
		"voucher_attachments_json": `[{"uuid":"v2","original_name":"回单2.png","url":"/api/files/v2"}]`,
	})

	// Add HR cost 1000.00
	if w := env.doJSON(t, hrCookies, http.MethodPost, fmt.Sprintf("/api/projects/%d/hr-costs", projID), map[string]any{
		"member_name": "项目整体人员成本",
		"amount":      "1000.00",
		"is_lump_sum": true,
	}); w.Code != http.StatusCreated {
		t.Fatalf("add hr cost failed: %d %s", w.Code, w.Body.String())
	}

	// Verify AC-04 numbers AND sales field sanitization (sales must NOT see leader commission!)
	salesDetail := env.doJSON(t, salesCookies, http.MethodGet, fmt.Sprintf("/api/projects/%d", projID), nil)
	var sd struct {
		Financials struct {
			GrossProfit           string `json:"gross_profit"`
			NetProfit             string `json:"net_profit"`
			MemberCommissionTotal string `json:"member_commission_total"`
			LeaderCommission      string `json:"leader_commission"`
		} `json:"financials"`
	}
	_ = json.Unmarshal(salesDetail.Body.Bytes(), &sd)
	if sd.Financials.GrossProfit != "19420" && sd.Financials.GrossProfit != "19420.00" {
		t.Fatalf("AC-04 gross profit mismatch: %s", sd.Financials.GrossProfit)
	}
	if sd.Financials.NetProfit != "14078" && sd.Financials.NetProfit != "14078.00" {
		t.Fatalf("AC-04 net profit mismatch: %s", sd.Financials.NetProfit)
	}
	if sd.Financials.LeaderCommission != "0" {
		t.Fatalf("expected sales-only user to have sanitized leader_commission=0, got %s", sd.Financials.LeaderCommission)
	}

	// Complete project without receipt -> must require unpaid_complete_reason
	unpaidFail := env.doJSON(t, hrCookies, http.MethodPost, fmt.Sprintf("/api/projects/%d/complete", projID), map[string]any{})
	if unpaidFail.Code != http.StatusBadRequest {
		t.Fatalf("expected completion without full receipt & reason to fail, got %d", unpaidFail.Code)
	}

	// Complete with unpaid_complete_reason & completed_at = 2026-12-08
	compOK := env.doJSON(t, hrCookies, http.MethodPost, fmt.Sprintf("/api/projects/%d/complete", projID), map[string]any{
		"unpaid_complete_reason": "大客户账期60天，老板特批先完结",
		"completed_at":           "2026-12-08",
	})
	if compOK.Code != http.StatusOK {
		t.Fatalf("complete project failed: %d %s", compOK.Code, compOK.Body.String())
	}

	// Rule #3: Late tail receipt after completion must succeed without changing locked snapshot
	lateReceipt := env.doJSON(t, financeCookies, http.MethodPost, "/api/receipts", map[string]any{
		"project_id":     projID,
		"amount":         "40000.00",
		"received_at":    "2026-12-10",
		"receipt_method": "对公转账",
	})
	if lateReceipt.Code != http.StatusCreated {
		t.Fatalf("late receipt after completion failed: %d %s", lateReceipt.Code, lateReceipt.Body.String())
	}

	// AC-06: Change sales commission rate from 10% -> 20% AFTER completion; completed project snapshot must remain 1942.00!
	env.doJSON(t, bossCookies, http.MethodPut, fmt.Sprintf("/api/settings/users/%d", salesID), map[string]any{
		"member_commission_rate": "0.2000",
	})

	afterRateChange := env.doJSON(t, bossCookies, http.MethodGet, fmt.Sprintf("/api/projects/%d", projID), nil)
	var ad struct {
		IsSnapshotLocked bool `json:"is_snapshot_locked"`
		Financials       struct {
			MemberCommissionTotal string `json:"member_commission_total"`
			LeaderCommission      string `json:"leader_commission"`
			ReceiptStatus         string `json:"receipt_status"`
		} `json:"financials"`
	}
	_ = json.Unmarshal(afterRateChange.Body.Bytes(), &ad)
	if !ad.IsSnapshotLocked {
		t.Fatalf("expected completed project to be snapshot locked")
	}
	if ad.Financials.MemberCommissionTotal != "1942" && ad.Financials.MemberCommissionTotal != "1942.00" {
		t.Fatalf("AC-06 snapshot broken! expected 1942, got %s", ad.Financials.MemberCommissionTotal)
	}
	if ad.Financials.LeaderCommission != "2111.7" && ad.Financials.LeaderCommission != "2111.70" {
		t.Fatalf("AC-06 leader commission mismatch! expected 2111.7, got %s", ad.Financials.LeaderCommission)
	}
	if ad.Financials.ReceiptStatus != "full" {
		t.Fatalf("expected late receipt to update receipt_status=full, got %s", ad.Financials.ReceiptStatus)
	}

	// AC-07: Generate 2026-12 monthly member batch and 2026-Q4 quarterly leader batch
	mBatchRes := env.doJSON(t, hrCookies, http.MethodPost, "/api/commissions/batches/generate", map[string]any{
		"batch_type": "member_monthly",
		"period_key": "2026-12",
	})
	if mBatchRes.Code != http.StatusOK {
		t.Fatalf("generate monthly batch failed: %d %s", mBatchRes.Code, mBatchRes.Body.String())
	}
	var mBatch struct {
		Batch struct {
			ID          uint   `json:"id"`
			TotalAmount string `json:"total_amount"`
		} `json:"batch"`
	}
	_ = json.Unmarshal(mBatchRes.Body.Bytes(), &mBatch)
	if mBatch.Batch.TotalAmount != "1942" && mBatch.Batch.TotalAmount != "1942.00" {
		t.Fatalf("expected monthly batch total 1942, got %s", mBatch.Batch.TotalAmount)
	}

	// Mark batch paid -> subsequent ReopenProject MUST be blocked!
	payBatch := env.doJSON(t, hrCookies, http.MethodPost, fmt.Sprintf("/api/commissions/batches/%d/pay-all", mBatch.Batch.ID), map[string]any{
		"payout_date":   "2027-01-10",
		"payout_remark": "1月10日发放",
	})
	if payBatch.Code != http.StatusOK {
		t.Fatalf("pay batch failed: %d %s", payBatch.Code, payBatch.Body.String())
	}

	reopenBlocked := env.doJSON(t, bossCookies, http.MethodPost, fmt.Sprintf("/api/projects/%d/reopen", projID), map[string]any{
		"reason": "尝试重开已发提成项目",
	})
	if reopenBlocked.Code != http.StatusBadRequest {
		t.Fatalf("expected reopen of paid-commission project to be blocked, got %d", reopenBlocked.Code)
	}

	// AC-08: Excel Export & Dry-Run Import
	expRes := env.doJSON(t, financeCookies, http.MethodGet, "/api/excel/export/projects", nil)
	if expRes.Code != http.StatusOK {
		t.Fatalf("excel export projects failed: %d", expRes.Code)
	}
	if _, err := excelize.OpenReader(bytes.NewReader(expRes.Body.Bytes())); err != nil {
		t.Fatalf("exported excel is not readable: %v", err)
	}

	// Dry-run import test with mixed channel error detection
	f := excelize.NewFile()
	_ = f.SetSheetName(f.GetSheetName(0), "项目主台账")
	_ = f.SetSheetRow("项目主台账", "A1", &[]any{"项目编号", "项目名称", "项目对接人", "客户名称", "项目状态", "最终报价", "成本", "毛利", "毛利率", "立项日期"})
	_ = f.SetSheetRow("项目主台账", "A2", &[]any{"old001", "历史导入测试项目", "暮色", "历史客户", "执行中", "12000", "0", "0", "0", "2026-08-01"})
	_, _ = f.NewSheet("付款明细台账")
	_ = f.SetSheetRow("付款明细台账", "A1", &[]any{"序号", "付款日期", "关联项目编号", "付款金额", "供应商", "项目名称", "付款方式", "经办人"})
	_ = f.SetSheetRow("付款明细台账", "A2", &[]any{"1", "2026-08-05", "old001", "3000", "博主", "历史导入测试项目", "云账户+对私", "晓晓"})
	var xlsxBuf bytes.Buffer
	_ = f.Write(&xlsxBuf)

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, _ := mw.CreateFormFile("file", "legacy.xlsx")
	_, _ = part.Write(xlsxBuf.Bytes())
	_ = mw.WriteField("commit", "false")
	_ = mw.Close()

	impReq := httptest.NewRequest(http.MethodPost, "/api/excel/import", &body)
	impReq.Header.Set("Content-Type", mw.FormDataContentType())
	for _, ck := range financeCookies {
		impReq.AddCookie(ck)
	}
	impW := httptest.NewRecorder()
	env.router.ServeHTTP(impW, impReq)
	if impW.Code != http.StatusOK {
		t.Fatalf("excel dry-run import failed: %d %s", impW.Code, impW.Body.String())
	}
	var impOut struct {
		ProjectRowsValid int `json:"project_rows_valid"`
		PaymentRowsValid int `json:"payment_rows_valid"`
		Issues           []struct {
			Level string `json:"level"`
		} `json:"issues"`
	}
	_ = json.Unmarshal(impW.Body.Bytes(), &impOut)
	if impOut.ProjectRowsValid != 1 || impOut.PaymentRowsValid != 0 || len(impOut.Issues) == 0 {
		t.Fatalf("expected dry-run to validate 1 project and reject mixed-channel payment, got %+v", impOut)
	}
}

func TestV2SecurityRedisOSSAndBusinessRules(t *testing.T) {
	env := setupTestEnv(t)

	bossCookies := env.login(t, "boss")
	hrCookies := env.login(t, "hr")
	financeCookies := env.login(t, "finance")
	leaderCookies := env.login(t, "leader")
	salesCookies := env.login(t, "sales")

	// 1. Redis Whitelist Auth Plan 3: Logout immediately revokes token
	if w := env.doJSON(t, salesCookies, http.MethodGet, "/api/auth/me", nil); w.Code != http.StatusOK {
		t.Fatalf("expected /auth/me 200 before logout, got %d", w.Code)
	}
	if w := env.doJSON(t, salesCookies, http.MethodPost, "/api/auth/logout", nil); w.Code != http.StatusOK {
		t.Fatalf("logout failed: %d", w.Code)
	}
	if w := env.doJSON(t, salesCookies, http.MethodGet, "/api/auth/me", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("expected /auth/me 401 after Redis token revocation, got %d", w.Code)
	}

	// Re-login sales and verify admin ResetUserPassword immediately revokes active sessions
	salesCookies2 := env.login(t, "sales")
	metaRes := env.doJSON(t, bossCookies, http.MethodGet, "/api/meta/options", nil)
	var meta struct {
		Channels []struct {
			ID   uint   `json:"id"`
			Name string `json:"name"`
		} `json:"channels"`
		Users []struct {
			ID       uint   `json:"id"`
			Username string `json:"username"`
		} `json:"users"`
	}
	_ = json.Unmarshal(metaRes.Body.Bytes(), &meta)
	var salesID, hrID, bossID, leaderID, corpChID uint
	for _, u := range meta.Users {
		switch u.Username {
		case "sales":
			salesID = u.ID
		case "hr":
			hrID = u.ID
		case "boss":
			bossID = u.ID
		case "leader":
			leaderID = u.ID
		}
	}
	for _, ch := range meta.Channels {
		if ch.Name == "对公转账" {
			corpChID = ch.ID
		}
	}

	if w := env.doJSON(t, bossCookies, http.MethodPost, fmt.Sprintf("/api/settings/users/%d/reset-password", salesID), map[string]string{
		"new_password": "newpassword123",
	}); w.Code != http.StatusOK {
		t.Fatalf("reset password failed: %d", w.Code)
	}
	if w := env.doJSON(t, salesCookies2, http.MethodGet, "/api/auth/me", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("expected sales session revoked after password reset, got %d", w.Code)
	}

	// 2. OSS Upload & Signed URL Redirect (zero local storage)
	var upBuf bytes.Buffer
	mw := multipart.NewWriter(&upBuf)
	fw, _ := mw.CreateFormFile("file", "回单.png")
	_, _ = fw.Write([]byte("fake-png-content"))
	_ = mw.Close()
	upReq := httptest.NewRequest(http.MethodPost, "/api/files/upload", &upBuf)
	upReq.Header.Set("Content-Type", mw.FormDataContentType())
	for _, ck := range financeCookies {
		upReq.AddCookie(ck)
	}
	upW := httptest.NewRecorder()
	env.router.ServeHTTP(upW, upReq)
	if upW.Code != http.StatusOK {
		t.Fatalf("OSS upload failed: %d %s", upW.Code, upW.Body.String())
	}
	var upResp struct {
		UUID        string `json:"uuid"`
		URL         string `json:"url"`
		DownloadURL string `json:"download_url"`
	}
	_ = json.Unmarshal(upW.Body.Bytes(), &upResp)
	if !strings.HasPrefix(upResp.URL, "https://mock-oss.example.com/ledgerflow-test/") {
		t.Fatalf("expected upload response url to be direct signed OSS URL, got %q", upResp.URL)
	}
	if !strings.HasPrefix(upResp.DownloadURL, "https://mock-oss.example.com/ledgerflow-test/") {
		t.Fatalf("expected upload response download_url to be direct signed OSS URL, got %q", upResp.DownloadURL)
	}
	dlW := env.doJSON(t, financeCookies, http.MethodGet, "/api/files/"+upResp.UUID+"?download=1", nil)
	if dlW.Code != http.StatusFound || !strings.HasPrefix(dlW.Header().Get("Location"), "https://mock-oss.example.com/ledgerflow-test/") {
		t.Fatalf("expected 302 redirect to signed OSS URL, got code=%d loc=%q", dlW.Code, dlW.Header().Get("Location"))
	}

	// 3. System Settings restricted exclusively to boss
	for _, nonBoss := range [][]*http.Cookie{hrCookies, financeCookies, leaderCookies} {
		if w := env.doJSON(t, nonBoss, http.MethodGet, "/api/settings/users", nil); w.Code != http.StatusForbidden {
			t.Fatalf("expected /api/settings/users 403 for non-boss, got %d", w.Code)
		}
		if w := env.doJSON(t, nonBoss, http.MethodGet, "/api/settings/channels", nil); w.Code != http.StatusForbidden {
			t.Fatalf("expected /api/settings/channels 403 for non-boss, got %d", w.Code)
		}
	}

	// 4. Disallow creating boss user via API
	badAdmin := env.doJSON(t, bossCookies, http.MethodPost, "/api/settings/users", map[string]any{
		"username":  "evilboss",
		"password":  "123456",
		"real_name": "非法管理员",
		"roles":     []string{"boss"},
	})
	if badAdmin.Code != http.StatusForbidden {
		t.Fatalf("expected creating boss user to be forbidden (403), got %d", badAdmin.Code)
	}

	// 5. /api/commissions/my restricted to sales & leader only
	if w := env.doJSON(t, hrCookies, http.MethodGet, "/api/commissions/my", nil); w.Code != http.StatusForbidden {
		t.Fatalf("expected HR to get 403 on /api/commissions/my, got %d", w.Code)
	}
	if w := env.doJSON(t, leaderCookies, http.MethodGet, "/api/commissions/my", nil); w.Code != http.StatusOK {
		t.Fatalf("expected leader to get 200 on /api/commissions/my, got %d", w.Code)
	}

	// 6. Project Owner must be leader, Member must be sales, Corporate account requires 3 fields
	badOwner := env.doJSON(t, bossCookies, http.MethodPost, "/api/projects", map[string]any{
		"name":              "非法负责人测试",
		"owner_id":          bossID, // not leader
		"new_customer_name": "客户X",
		"project_date":      "2026-12-01",
		"initial_quote":     "1000.00",
	})
	if badOwner.Code != http.StatusBadRequest {
		t.Fatalf("expected non-leader owner rejected, got %d", badOwner.Code)
	}
	badMember := env.doJSON(t, leaderCookies, http.MethodPost, "/api/projects", map[string]any{
		"name":              "非法参与业务员测试",
		"owner_id":          leaderID,
		"member_ids":        []uint{hrID}, // not sales
		"new_customer_name": "客户X",
		"project_date":      "2026-12-01",
		"initial_quote":     "1000.00",
	})
	if badMember.Code != http.StatusBadRequest {
		t.Fatalf("expected non-sales member rejected, got %d", badMember.Code)
	}
	badCorp := env.doJSON(t, leaderCookies, http.MethodPost, "/api/projects", map[string]any{
		"name":              "缺少对公三要素测试",
		"owner_id":          leaderID,
		"new_customer_name": "客户X",
		"project_date":      "2026-12-01",
		"initial_quote":     "1000.00",
		"payment_accounts": []map[string]any{
			{"supplier_name": "对公测试", "channel_id": corpChID, "account_info": "只写了文本没写开户行"},
		},
	})
	if badCorp.Code != http.StatusBadRequest {
		t.Fatalf("expected corporate account missing bank_name/account/payee to fail, got %d", badCorp.Code)
	}

	// 7. Exported Excel statuses must be Chinese (no raw English 'active'/'completed'/'paid')
	expRes := env.doJSON(t, financeCookies, http.MethodGet, "/api/excel/export/projects", nil)
	xf, err := excelize.OpenReader(bytes.NewReader(expRes.Body.Bytes()))
	if err != nil {
		t.Fatalf("open exported projects xlsx: %v", err)
	}
	rows, _ := xf.GetRows("项目总台账")
	foundChineseStatus := false
	for idx, r := range rows {
		if idx == 0 || len(r) < 17 {
			continue
		}
		if r[6] == "active" || r[6] == "completed" || r[16] == "unpaid" || r[16] == "partial" || r[16] == "full" {
			t.Fatalf("found untranslated English status in Excel export row %d: status=%q receipt=%q", idx, r[6], r[16])
		}
		if r[6] == "执行中" || r[6] == "已完成" {
			foundChineseStatus = true
		}
	}
	if !foundChineseStatus {
		t.Fatalf("expected Chinese statuses in exported projects Excel")
	}

	// 11. Dashboard role access (hidden for pure sales & leader) + complete KPI fields
	salesFreshCookies := env.login(t, "sales2")
	if res := env.doJSON(t, salesFreshCookies, http.MethodGet, "/api/dashboard/overview", nil); res.Code != http.StatusForbidden {
		t.Fatalf("expected sales to be forbidden from /api/dashboard/overview, got %d", res.Code)
	}
	if res := env.doJSON(t, leaderCookies, http.MethodGet, "/api/dashboard/overview", nil); res.Code != http.StatusForbidden {
		t.Fatalf("expected leader to be forbidden from /api/dashboard/overview, got %d", res.Code)
	}
	if res := env.doJSON(t, financeCookies, http.MethodGet, "/api/dashboard/overview", nil); res.Code != http.StatusOK {
		t.Fatalf("expected finance to access /api/dashboard/overview, got %d", res.Code)
	}
	if res := env.doJSON(t, hrCookies, http.MethodGet, "/api/dashboard/overview", nil); res.Code != http.StatusOK {
		t.Fatalf("expected hr to access /api/dashboard/overview, got %d", res.Code)
	}
	dashRes := env.doJSON(t, bossCookies, http.MethodGet, "/api/dashboard/overview", nil)
	if dashRes.Code != http.StatusOK {
		t.Fatalf("expected boss to access /api/dashboard/overview, got %d %s", dashRes.Code, dashRes.Body.String())
	}
	var dashOut struct {
		KPI struct {
			TotalProjects          int    `json:"total_projects"`
			ActiveProjects         int    `json:"active_projects"`
			CompletedCount         int    `json:"completed_count"`
			CollectedProjects      int    `json:"collected_projects"`
			PartialReceiptProjects int    `json:"partial_receipt_projects"`
			UnpaidProjects         int    `json:"unpaid_projects"`
			TotalQuote             string `json:"total_quote"`
			TotalPaidCost          string `json:"total_paid_cost"`
			TotalGross             string `json:"total_gross"`
			GrossRate              string `json:"gross_rate"`
		} `json:"kpi"`
	}
	if err := json.Unmarshal(dashRes.Body.Bytes(), &dashOut); err != nil {
		t.Fatalf("unmarshal dashboard response: %v", err)
	}
	if dashOut.KPI.TotalProjects == 0 || dashOut.KPI.CollectedProjects == 0 || dashOut.KPI.TotalQuote == "" || dashOut.KPI.TotalGross == "" || dashOut.KPI.GrossRate == "" {
		t.Fatalf("unexpected dashboard KPI values: %+v", dashOut.KPI)
	}
	if dashOut.KPI.CollectedProjects+dashOut.KPI.PartialReceiptProjects+dashOut.KPI.UnpaidProjects != dashOut.KPI.TotalProjects {
		t.Fatalf("receipt project buckets should sum to total_projects: %+v", dashOut.KPI)
	}

	// 12. Unbilled receipt clears invoice_no automatically
	projListRes := env.doJSON(t, financeCookies, http.MethodGet, "/api/projects", nil)
	var projListOut struct {
		Items []struct {
			ID uint `json:"id"`
		} `json:"items"`
	}
	_ = json.Unmarshal(projListRes.Body.Bytes(), &projListOut)
	if len(projListOut.Items) == 0 {
		t.Fatalf("expected seeded projects")
	}
	recRes := env.doJSON(t, financeCookies, http.MethodPost, "/api/receipts", map[string]any{
		"project_id":     projListOut.Items[0].ID,
		"amount":         "100.00",
		"received_at":    "2026-12-11",
		"receipt_method": "对公转账",
		"invoice_status": "unbilled",
		"invoice_no":     "SHOULD-BE-CLEARED",
	})
	if recRes.Code != http.StatusCreated {
		t.Fatalf("create unbilled receipt failed: %d %s", recRes.Code, recRes.Body.String())
	}
	var recOut struct {
		Receipt struct {
			InvoiceStatus string `json:"invoice_status"`
			InvoiceNo     string `json:"invoice_no"`
		} `json:"receipt"`
	}
	_ = json.Unmarshal(recRes.Body.Bytes(), &recOut)
	if recOut.Receipt.InvoiceStatus != "unbilled" || recOut.Receipt.InvoiceNo != "" {
		t.Fatalf("expected unbilled receipt to clear invoice_no, got %+v", recOut.Receipt)
	}

	// 13. Canonical 5 payment channels + unified commission_rate update
	chRes := env.doJSON(t, bossCookies, http.MethodGet, "/api/settings/channels", nil)
	var chOut struct {
		Items []struct {
			Name string `json:"name"`
		} `json:"items"`
	}
	_ = json.Unmarshal(chRes.Body.Bytes(), &chOut)
	expectedChannels := []string{"对公转账", "云账户", "支付宝", "微信", "其他"}
	for _, want := range expectedChannels {
		found := false
		for _, got := range chOut.Items {
			if got.Name == want {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("expected canonical channel %q in %+v", want, chOut.Items)
		}
	}
	if w := env.doJSON(t, bossCookies, http.MethodPut, fmt.Sprintf("/api/settings/users/%d", leaderID), map[string]any{
		"commission_rate": "0.1800",
	}); w.Code != http.StatusOK {
		t.Fatalf("unified commission_rate update failed: %d %s", w.Code, w.Body.String())
	}

	// 14. Username format validation (only A-Z, a-z, 0-9 / phone number, max 20 chars)
	for _, bad := range []string{"bad_user", "user-name", "中文账号", "user@test.com", "123456789012345678901"} {
		if w := env.doJSON(t, bossCookies, http.MethodPost, "/api/settings/users", map[string]any{
			"username":  bad,
			"password":  "Pass123456",
			"real_name": "非法用户名测试",
			"roles":     []string{"sales"},
		}); w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for invalid username %q, got %d %s", bad, w.Code, w.Body.String())
		}
	}
	if w := env.doJSON(t, bossCookies, http.MethodPost, "/api/settings/users", map[string]any{
		"username":  "13800138000",
		"password":  "Pass123456",
		"real_name": "手机号测试员",
		"roles":     []string{"sales"},
	}); w.Code != http.StatusCreated {
		t.Fatalf("expected 201 for valid phone username, got %d %s", w.Code, w.Body.String())
	}
}
