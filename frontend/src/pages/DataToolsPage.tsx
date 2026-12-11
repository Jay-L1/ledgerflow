import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Upload, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { StatusPill } from '../components/UI';

export const DataToolsPage: React.FC = () => {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canImport = hasRole('finance', 'boss');
  const canExportComm = hasRole('hr', 'finance', 'boss');

  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const runImport = async (commit: boolean) => {
    if (!file) return;
    setLoading(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('commit', commit ? 'true' : 'false');
      const res = await apiFetch('/api/excel/import', { method: 'POST', body: fd });
      setResult(res);
      if (commit) {
        await qc.invalidateQueries({ queryKey: ['projects'] });
        await qc.invalidateQueries({ queryKey: ['payments'] });
        await qc.invalidateQueries({ queryKey: ['dashboard'] });
      }
    } catch (ex: any) {
      setErr(ex?.message || '处理失败');
    } finally {
      setLoading(false);
    }
  };

  const exportItems = [
    { key: 'projects', title: '项目成本利润总台账', desc: '含报价、已付/在途成本、手续费、税费、人员成本、总利润、净利润与回款状态', show: true },
    { key: 'payments', title: '付款明细台账', desc: '含申请单号、关联项目、供应商、渠道、手续费、实付日期与状态', show: true },
    { key: 'receipts', title: '项目回款明细表', desc: '含收款日期、回款金额、收款方式、开票留档信息', show: true },
    { key: 'commissions_monthly', title: '月度组员提成发放表', desc: '全部月度组员提成批次与项目级计提明细', show: canExportComm },
    { key: 'commissions_quarterly', title: '季度组长提成发放表', desc: '全部季度组长提成批次与净利润计提明细', show: canExportComm },
  ].filter((x) => x.show);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
        历史导入与报表导出
      </h1>

      {/* Export Center */}
      <div className="surface-card p-5 space-y-4">
        <h2 className="text-[15px] font-medium">标准 Excel 报表导出</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {exportItems.map((item) => (
            <div
              key={item.key}
              className="p-4 rounded-[12px] flex flex-col justify-between gap-3"
              style={{ background: 'var(--c-elevated)' }}
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-medium">
                  <FileSpreadsheet size={15} strokeWidth={1.5} style={{ color: 'var(--c-primary)' }} />
                  <span>{item.title}</span>
                </div>
                <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--c-text-3)' }}>
                  {item.desc}
                </p>
              </div>
              <div>
                <a href={`/api/excel/export/${item.key}`} className="btn-ghost text-xs py-1.5">
                  <Download size={14} strokeWidth={1.5} />
                  <span>下载 .xlsx</span>
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Legacy Ledger Import Wizard */}
      {canImport && (
        <div className="surface-card p-5 space-y-4">
          <div>
            <h2 className="text-[15px] font-medium">历史《项目台账》批量导入（先预检再入库）</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--c-text-3)' }}>
              兼容现有「项目主台账」与「付款明细台账」双 Sheet 结构；系统将先执行干跑校验，识别重复原编号、空报价与多渠道混写行。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="btn-ghost cursor-pointer">
              <Upload size={14} strokeWidth={1.5} />
              <span>{file ? file.name : '选择 .xlsx 台账文件'}</span>
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setResult(null);
                  setErr('');
                }}
              />
            </label>
            <button
              type="button"
              disabled={!file || loading}
              onClick={() => runImport(false)}
              className="btn-ghost"
            >
              {loading ? '校验中...' : '第一步：执行干跑预检'}
            </button>
            {result?.can_commit && !result?.imported_projects && (
              <button
                type="button"
                disabled={loading}
                onClick={() => runImport(true)}
                className="btn-primary"
              >
                第二步：确认导入合法数据
              </button>
            )}
          </div>

          {err && (
            <div className="text-xs px-3 py-2 rounded-[8px]" style={{ background: 'var(--c-neg-soft)', color: 'var(--c-neg)' }}>
              {err}
            </div>
          )}

          {result && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs num">
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>识别项目行 / 合法</div>
                  <div className="text-base font-semibold mt-1">{result.project_rows_found} / {result.project_rows_valid}</div>
                </div>
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>识别付款行 / 合法</div>
                  <div className="text-base font-semibold mt-1">{result.payment_rows_found} / {result.payment_rows_valid}</div>
                </div>
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>待新建客户数</div>
                  <div className="text-base font-semibold mt-1">{(result.new_customers_found || []).length}</div>
                </div>
                <div className="p-3 rounded-[10px]" style={{ background: 'var(--c-elevated)' }}>
                  <div style={{ color: 'var(--c-text-3)' }}>校验异常与警告</div>
                  <div className="text-base font-semibold mt-1">{(result.issues || []).length}</div>
                </div>
              </div>

              {(result.imported_projects > 0 || result.imported_payments > 0) && (
                <div className="p-3 rounded-[10px] text-xs" style={{ background: 'var(--c-pos-soft)', color: 'var(--c-pos)' }}>
                  导入完成：已成功入库 {result.imported_projects} 个项目与 {result.imported_payments} 条已付款历史流水。
                </div>
              )}

              {(result.issues || []).length > 0 && (
                <div className="data-table-wrap max-h-72 border rounded-[12px]" style={{ borderColor: 'var(--c-hairline)' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">工作表</th>
                        <th scope="col">行号</th>
                        <th scope="col">级别</th>
                        <th scope="col">校验说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.issues.slice(0, 100).map((iss: any, idx: number) => (
                        <tr key={idx}>
                          <td>{iss.sheet}</td>
                          <td className="num">第 {iss.row} 行</td>
                          <td>
                            <StatusPill
                              label={iss.level === 'error' ? '拦截跳过' : '提醒'}
                              tone={iss.level === 'error' ? 'neg' : 'warn'}
                            />
                          </td>
                          <td className="whitespace-normal">{iss.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
