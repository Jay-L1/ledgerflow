import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiFetch, fmtMoney } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Customer, Supplier } from '../types';
import { Modal } from '../components/UI';

export const DirectoryPage: React.FC = () => {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canEdit = hasRole('leader', 'finance', 'boss');

  const [tab, setTab] = useState<'customers' | 'suppliers'>('customers');
  const [custOpen, setCustOpen] = useState(false);
  const [supOpen, setSupOpen] = useState(false);
  const [custForm, setCustForm] = useState({ name: '', company_name: '', contact_info: '', remark: '' });
  const [supForm, setSupForm] = useState({ name: '', category: '', default_channel_id: 0, account_info: '', remark: '' });
  const [err, setErr] = useState('');

  const { data: custData } = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiFetch<{ items: Customer[] }>('/api/customers'),
  });
  const { data: supData } = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiFetch<{ items: Supplier[] }>('/api/suppliers'),
  });
  const { data: meta } = useQuery({
    queryKey: ['meta', 'options'],
    queryFn: () => apiFetch<any>('/api/meta/options'),
  });

  const saveCust = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/api/customers', { method: 'POST', body: JSON.stringify(custForm) });
      await qc.invalidateQueries({ queryKey: ['customers'] });
      await qc.invalidateQueries({ queryKey: ['meta'] });
      setCustOpen(false);
    } catch (ex: any) {
      setErr(ex?.message || '保存失败');
    }
  };

  const saveSup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          ...supForm,
          default_channel_id: supForm.default_channel_id || null,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['suppliers'] });
      await qc.invalidateQueries({ queryKey: ['meta'] });
      setSupOpen(false);
    } catch (ex: any) {
      setErr(ex?.message || '保存失败');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)' }}>
          客户与常用供应商
        </h1>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setErr('');
              if (tab === 'customers') {
                setCustForm({ name: '', company_name: '', contact_info: '', remark: '' });
                setCustOpen(true);
              } else {
                setSupForm({
                  name: '',
                  category: '渠道',
                  default_channel_id: meta?.channels?.[0]?.id || 0,
                  account_info: '',
                  remark: '',
                });
                setSupOpen(true);
              }
            }}
            className="btn-primary"
          >
            <Plus size={15} strokeWidth={1.75} />
            <span>{tab === 'customers' ? '新建客户' : '新建供应商'}</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'customers'}
          onClick={() => setTab('customers')}
          className="px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
          style={{
            background: tab === 'customers' ? 'var(--c-primary-soft)' : 'var(--c-surface)',
            color: tab === 'customers' ? 'var(--c-primary)' : 'var(--c-text-2)',
            boxShadow: tab === 'customers' ? 'none' : '0 0 0 1px var(--c-hairline)',
          }}
        >
          客户档案 ({(custData?.items || []).length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'suppliers'}
          onClick={() => setTab('suppliers')}
          className="px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
          style={{
            background: tab === 'suppliers' ? 'var(--c-primary-soft)' : 'var(--c-surface)',
            color: tab === 'suppliers' ? 'var(--c-primary)' : 'var(--c-text-2)',
            boxShadow: tab === 'suppliers' ? 'none' : '0 0 0 1px var(--c-hairline)',
          }}
        >
          常用供应商库 ({(supData?.items || []).length})
        </button>
      </div>

      {tab === 'customers' ? (
        <div className="surface-card overflow-hidden">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">客户简称</th>
                  <th scope="col">公司全称</th>
                  <th scope="col">联系方式</th>
                  <th scope="col" style={{ textAlign: 'right' }}>合作项目数</th>
                  <th scope="col" style={{ textAlign: 'right' }}>累计报价</th>
                  <th scope="col" style={{ textAlign: 'right' }}>累计回款</th>
                </tr>
              </thead>
              <tbody>
                {(custData?.items || []).map((c) => (
                  <tr key={c.id}>
                    <td className="font-medium">{c.name}</td>
                    <td style={{ color: 'var(--c-text-2)' }}>{c.company_name || '—'}</td>
                    <td style={{ color: 'var(--c-text-2)' }}>{c.contact_info || '—'}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{c.project_count || 0}</td>
                    <td className="num font-medium" style={{ textAlign: 'right' }}>{fmtMoney(c.total_quote)}</td>
                    <td className="num" style={{ textAlign: 'right', color: 'var(--c-pos)' }}>{fmtMoney(c.total_received)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">供应商名称</th>
                  <th scope="col">类型</th>
                  <th scope="col">默认付款渠道</th>
                  <th scope="col">常用收款账号信息</th>
                  <th scope="col" style={{ textAlign: 'right' }}>已付笔数</th>
                  <th scope="col" style={{ textAlign: 'right' }}>累计已付总额</th>
                </tr>
              </thead>
              <tbody>
                {(supData?.items || []).map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">{s.name}</td>
                    <td style={{ color: 'var(--c-text-2)' }}>{s.category || '—'}</td>
                    <td>{s.default_channel?.name || '—'}</td>
                    <td style={{ color: 'var(--c-text-2)' }}>{s.account_info || '—'}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{s.paid_count || 0}</td>
                    <td className="num font-medium" style={{ textAlign: 'right' }}>{fmtMoney(s.total_paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={custOpen} title="新建客户档案" onClose={() => setCustOpen(false)}>
        <form onSubmit={saveCust} className="space-y-4">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>客户名称（唯一简称）*</label>
            <input required className="field-input" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>客户公司全称</label>
            <input className="field-input" value={custForm.company_name} onChange={(e) => setCustForm({ ...custForm, company_name: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>联系方式 / 对接人</label>
            <input className="field-input" value={custForm.contact_info} onChange={(e) => setCustForm({ ...custForm, contact_info: e.target.value })} />
          </div>
          {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCustOpen(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存客户</button>
          </div>
        </form>
      </Modal>

      <Modal open={supOpen} title="新建常用供应商" onClose={() => setSupOpen(false)}>
        <form onSubmit={saveSup} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>供应商名称 *</label>
              <input required className="field-input" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>分类（如博主/渠道/文案）</label>
              <input className="field-input" value={supForm.category} onChange={(e) => setSupForm({ ...supForm, category: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>默认付款渠道</label>
            <select className="field-input" value={supForm.default_channel_id} onChange={(e) => setSupForm({ ...supForm, default_channel_id: Number(e.target.value) })}>
              <option value={0}>不指定</option>
              {(meta?.channels || []).map((ch: any) => (
                <option key={ch.id} value={ch.id}>{ch.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'var(--c-text-2)' }}>常用收款账号 / 开户行</label>
            <textarea rows={2} className="field-input" value={supForm.account_info} onChange={(e) => setSupForm({ ...supForm, account_info: e.target.value })} />
          </div>
          {err && <div className="text-xs" style={{ color: 'var(--c-neg)' }}>{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSupOpen(false)} className="btn-ghost">取消</button>
            <button type="submit" className="btn-primary">保存供应商</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
