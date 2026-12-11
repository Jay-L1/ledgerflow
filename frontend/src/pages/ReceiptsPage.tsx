import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Download, Eye, Paperclip } from 'lucide-react';
import { apiFetch, fmtMoney, fmtDate, parseJSON } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ProjectReceipt, FileItem, Project } from '../types';
import { Modal, FileUploader } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { DatePicker } from '../components/DatePicker';
import { ReceiptDetailModal } from '../components/ReceiptDetailModal';

export const ReceiptsPage: React.FC = () => {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [inspectReceipt, setInspectReceipt] = useState<ProjectReceipt | null>(null);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({
    project_id: 0,
    amount: '',
    received_at: new Date().toISOString().slice(0, 10),
    receipt_method: '对公转账',
    invoice_status: 'unbilled',
    invoice_no: '',
    remark: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['receipts'],
    queryFn: () => apiFetch<{ items: ProjectReceipt[]; total: string }>('/api/receipts'),
  });

  const { data: projData } = useQuery({
    queryKey: ['projects', 'for-receipts'],
    queryFn: () => apiFetch<{ items: Project[] }>('/api/projects'),
    enabled: hasRole('finance', 'boss'),
  });

  const { data: meta } = useQuery({
    queryKey: ['meta', 'options'],
    queryFn: () => apiFetch<any>('/api/meta/options'),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!form.project_id) {
      setErr('请选择关联项目');
      return;
    }
    try {
      await apiFetch('/api/receipts', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          project_id: Number(form.project_id),
          voucher_attachments_json: JSON.stringify(files),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['receipts'] });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
      setOpen(false);
    } catch (ex: any) {
      setErr(ex?.message || '登记回款失败');
    }
  };

  return (
    <div className="space-y-4">
      <div className="surface-card overflow-hidden">
        <div
          className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b"
          style={{ borderColor: 'var(--c-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs num" style={{ color: 'var(--c-text-3)' }}>
            <span>
              共 <strong style={{ color: 'var(--c-text)' }}>{(data?.items || []).length}</strong> 笔回款记录
            </span>
            <span>
              合计回款 <strong style={{ color: 'var(--c-pos)' }}>{fmtMoney(data?.total)}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a href="/api/excel/export/receipts" className="btn-ghost">
              <Download size={14} strokeWidth={1.5} />
              <span>导出 Excel</span>
            </a>
            {hasRole('finance', 'boss') && (
              <button
                type="button"
                onClick={() => {
                  setErr('');
                  setFiles([]);
                  setForm((f) => ({
                    ...f,
                    project_id: projData?.items?.[0]?.id || 0,
                    amount: '',
                    invoice_status: 'unbilled',
                    invoice_no: '',
                    remark: '',
                  }));
                  setOpen(true);
                }}
                className="btn-primary"
              >
                <Plus size={14} strokeWidth={1.75} />
                <span>新增回款</span>
              </button>
            )}
          </div>
        </div>

        <div className="data-table-wrap" tabIndex={0} role="region" aria-label="回款流水表">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">收款日期</th>
                <th scope="col">关联项目</th>
                <th scope="col">客户</th>
                <th scope="col" style={{ textAlign: 'right' }}>回款金额</th>
                <th scope="col">收款方式</th>
                <th scope="col">开票留档</th>
                <th scope="col">回款凭证</th>
                <th scope="col">经办财务</th>
                <th scope="col" style={{ textAlign: 'right' }}>凭证明细</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={9} className="text-center py-10 text-xs" style={{ color: 'var(--c-text-3)' }}>加载中...</td></tr>
              ) : (data?.items || []).length === 0 ? (
                <tr><td colSpan={9} className="text-center py-10 text-xs" style={{ color: 'var(--c-text-3)' }}>暂无回款记录</td></tr>
              ) : (
                (data?.items || []).map((r) => {
                  const vFiles = parseJSON<FileItem[]>(r.voucher_attachments_json, []);
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setInspectReceipt(r)}
                      className="cursor-pointer"
                    >
                      <td className="num">{fmtDate(r.received_at)}</td>
                      <td>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/projects/${r.project_id}`);
                          }}
                          className="font-medium hover:underline text-left cursor-pointer"
                        >
                          {r.project?.name || `项目 #${r.project_id}`}
                        </button>
                        <div className="text-[11px] mono" style={{ color: 'var(--c-text-3)' }}>{r.project?.project_code}</div>
                      </td>
                      <td>{r.project?.customer?.name || '—'}</td>
                      <td className="num font-medium" style={{ textAlign: 'right', color: 'var(--c-pos)' }}>
                        {fmtMoney(r.amount)}
                      </td>
                      <td>{r.receipt_method}</td>
                      <td>
                        {r.invoice_status === 'special_vat'
                          ? `专票 ${r.invoice_no || ''}`
                          : r.invoice_status === 'normal_vat'
                          ? `普票 ${r.invoice_no || ''}`
                          : '未开票'}
                      </td>
                      <td>
                        {vFiles.length === 0 ? (
                          <span style={{ color: 'var(--c-text-3)' }}>—</span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs num"
                            style={{ background: 'var(--c-elevated)', color: 'var(--c-text-2)' }}
                          >
                            <Paperclip size={11} strokeWidth={1.6} />
                            <span>{vFiles.length} 份凭证</span>
                          </span>
                        )}
                      </td>
                      <td style={{ color: 'var(--c-text-2)' }}>{r.operator?.real_name || '—'}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectReceipt(r);
                          }}
                          className="inline-flex items-center gap-1 text-xs cursor-pointer hover:underline font-medium"
                          style={{ color: 'var(--c-primary)' }}
                        >
                          <Eye size={13} strokeWidth={1.5} />
                          <span>查看明细</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} title="新增项目回款记录" onClose={() => setOpen(false)}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>选择项目 *</label>
            <CustomSelect
              value={form.project_id ? String(form.project_id) : ''}
              placeholder="请选择项目"
              searchable
              searchPlaceholder="搜索项目名称或编号..."
              onChange={(v) => setForm({ ...form, project_id: Number(v) })}
              options={(projData?.items || []).map((p) => ({
                value: String(p.id),
                label: p.name,
                description: `${p.project_code} · 报价 ${fmtMoney(p.current_quote)}`,
              }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>回款金额（元）*</label>
              <input required type="number" step="0.01" min="0.01" className="field-input num" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>收款日期 *</label>
              <DatePicker value={form.received_at} onChange={(v) => setForm({ ...form, received_at: v })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>收款方式 *</label>
              <CustomSelect
                value={form.receipt_method}
                searchable={false}
                onChange={(v) => setForm({ ...form, receipt_method: v })}
                options={(meta?.receipt_methods || []).map((m: any) => ({
                  value: m.name,
                  label: m.name,
                }))}
              />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>开票状态</label>
              <CustomSelect
                value={form.invoice_status}
                searchable={false}
                onChange={(v) =>
                  setForm({
                    ...form,
                    invoice_status: v,
                    invoice_no: v === 'unbilled' ? '' : form.invoice_no,
                  })
                }
                options={[
                  { value: 'unbilled', label: '未开票' },
                  { value: 'special_vat', label: '已开专票' },
                  { value: 'normal_vat', label: '已开普票' },
                ]}
              />
            </div>
          </div>
          {form.invoice_status !== 'unbilled' && (
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>发票号码（选填）</label>
              <input className="field-input" value={form.invoice_no} onChange={(e) => setForm({ ...form, invoice_no: e.target.value })} />
            </div>
          )}
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>回款凭证</label>
            <FileUploader files={files} onChange={setFiles} label="上传回款凭证" />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>备注</label>
            <input className="field-input" value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} />
          </div>
          {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存回款</button>
          </div>
        </form>
      </Modal>

      <ReceiptDetailModal
        receipt={inspectReceipt}
        onClose={() => setInspectReceipt(null)}
      />
    </div>
  );
};
