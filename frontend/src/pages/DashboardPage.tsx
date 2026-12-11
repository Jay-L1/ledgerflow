import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { ArrowUpRight, FolderKanban, ReceiptText } from 'lucide-react';
import { apiFetch, fmtMoney } from '../api/client';
import { useTheme } from '../context/ThemeContext';
import { MoneyDisplay } from '../components/UI';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', 'overview'],
    queryFn: () => apiFetch<any>('/api/dashboard/overview'),
  });

  if (isLoading || !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="surface-card p-5 h-28 animate-pulse" />
        ))}
      </div>
    );
  }

  const kpi = data.kpi;
  const trendData = (data.monthly_trend || []).map((m: any) => ({
    month: m.month.slice(5) + '月',
    net: Number(m.net),
    cost: Number(m.cost),
    reserve: Number(m.reserve),
    quote: Number(m.quote),
  }));

  // Theme-synchronized Recharts palette (Mist Azure Light / Soft Dusk Slate Dark C)
  const chartPrimary = isDark ? '#82A8DB' : '#5B82B8';
  const chartCost = isDark ? 'rgba(130, 168, 219, 0.36)' : 'rgba(91, 130, 184, 0.30)';
  const chartHatchBorder = isDark ? 'rgba(130, 168, 219, 0.30)' : 'rgba(91, 130, 184, 0.22)';
  const chartGrid = isDark ? '#E2E8F0' : '#0F172A';
  const chartGridOpacity = isDark ? 0.08 : 0.05;
  const chartTick = isDark ? '#76859B' : '#8A95A5';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--c-text)', letterSpacing: '-0.02em' }}>
          经营概览
        </h1>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => navigate('/projects')} className="btn-ghost">
            <FolderKanban size={15} strokeWidth={1.5} />
            <span>项目台账</span>
          </button>
          <button type="button" onClick={() => navigate('/payments')} className="btn-primary">
            <ReceiptText size={15} strokeWidth={1.5} />
            <span>待审核 ({kpi.pending_review})</span>
          </button>
        </div>
      </div>

      {/* Row 1: Project Count KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-card px-5 py-4">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            总项目数
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold num tracking-tight" style={{ color: 'var(--c-text)' }}>
              {kpi.total_projects ?? 0}
            </span>
            <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>个</span>
          </div>
          <div className="text-xs num mt-1.5 truncate" style={{ color: 'var(--c-text-3)' }}>
            含执行中 {kpi.active_projects ?? 0} · 已完成 {kpi.completed_count ?? 0}
          </div>
        </div>

        <div className="surface-card px-5 py-4">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            执行中项目数
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold num tracking-tight" style={{ color: 'var(--c-primary)' }}>
              {kpi.active_projects ?? 0}
            </span>
            <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>个</span>
          </div>
          <div className="text-xs num mt-1.5 truncate" style={{ color: 'var(--c-text-3)' }}>
            占总项目 {kpi.total_projects > 0 ? ((kpi.active_projects / kpi.total_projects) * 100).toFixed(1) : '0.0'}%
          </div>
        </div>

        <div className="surface-card px-5 py-4">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            已完成项目数
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold num tracking-tight" style={{ color: 'var(--c-pos)' }}>
              {kpi.completed_count ?? 0}
            </span>
            <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>个</span>
          </div>
          <div className="text-xs num mt-1.5 truncate" style={{ color: 'var(--c-text-3)' }}>
            完成率 {kpi.total_projects > 0 ? ((kpi.completed_count / kpi.total_projects) * 100).toFixed(1) : '0.0'}%
          </div>
        </div>

        <div className="surface-card px-5 py-4">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            已回款项目数
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold num tracking-tight" style={{ color: 'var(--c-pos)' }}>
              {kpi.collected_projects ?? 0}
            </span>
            <span className="text-xs" style={{ color: 'var(--c-text-3)' }}>个（已全额回款）</span>
          </div>
          <div className="text-xs num mt-1.5 truncate" style={{ color: 'var(--c-text-3)' }}>
            部分回款 {kpi.partial_receipt_projects ?? 0} · 未回款 {kpi.unpaid_projects ?? 0}
          </div>
        </div>
      </div>

      {/* Row 2: Core Financial & Gross Profit KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-card p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            总报价金额 (元)
          </div>
          <div className="mt-3">
            <MoneyDisplay value={kpi.total_quote} size="lg" />
          </div>
          <div className="text-xs num mt-2 truncate" style={{ color: 'var(--c-text-3)' }}>
            已回款 {fmtMoney(kpi.total_received)} · 回款率 {kpi.receipt_rate}%
          </div>
        </div>

        <div className="surface-card p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            总成本总额 (元)
          </div>
          <div className="mt-3">
            <MoneyDisplay value={kpi.total_paid_cost} size="lg" />
          </div>
          <div className="text-xs num mt-2 truncate" style={{ color: 'var(--c-text-3)' }}>
            在途 {fmtMoney(kpi.pending_cost)} · 手续费 {fmtMoney(kpi.total_flex_fee)}
          </div>
        </div>

        <div className="surface-card p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            总毛利润 (元)
          </div>
          <div className="mt-3">
            <MoneyDisplay
              value={kpi.total_gross}
              size="lg"
              color={Number(kpi.total_gross) < 0 ? 'var(--c-neg)' : 'var(--c-pos)'}
            />
          </div>
          <div className="text-xs num mt-2 truncate" style={{ color: 'var(--c-text-3)' }}>
            估算净利润 {fmtMoney(kpi.total_net)}
          </div>
        </div>

        <div className="surface-card p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--c-text-3)' }}>
            整体毛利率
          </div>
          <div className="mt-3">
            <span
              className="text-2xl font-semibold num tracking-tight"
              style={{ color: Number(kpi.gross_rate) < 0 ? 'var(--c-neg)' : 'var(--c-pos)' }}
            >
              {kpi.gross_rate ?? '0'}%
            </span>
          </div>
          <div className="text-xs num mt-2 truncate" style={{ color: 'var(--c-text-3)' }}>
            估算净利率 {kpi.net_rate}% · 待回 {fmtMoney(kpi.unpaid_total)}
          </div>
        </div>
      </div>

      {/* Main Chart + Side Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="surface-card p-5 lg:col-span-8 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-[15px] font-medium" style={{ color: 'var(--c-text)' }}>
                月度营收与利润构成
              </h2>
              <div className="flex flex-wrap items-center gap-4 mt-2 text-xs" style={{ color: 'var(--c-text-2)' }}>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: chartPrimary }} />
                  净利润
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: chartCost }} />
                  已付成本
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px]"
                    style={{
                      background: `repeating-linear-gradient(45deg, ${chartCost} 0 1.5px, transparent 1.5px 4px)`,
                      border: `1px solid ${chartHatchBorder}`,
                    }}
                  />
                  税费与提成预留
                </span>
              </div>
            </div>
            <div className="text-xs num" style={{ color: 'var(--c-text-3)' }}>
              单位：元（按立项月份）
            </div>
          </div>

          <div className="flex-1 min-h-[300px] w-full">
            {trendData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                暂无项目趋势数据
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} barSize={32} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <pattern id="diagHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <line x1="0" y1="0" x2="0" y2="7" stroke={chartPrimary} strokeWidth="1.5" strokeOpacity="0.38" />
                    </pattern>
                  </defs>
                  <CartesianGrid vertical={false} stroke={chartGrid} strokeOpacity={chartGridOpacity} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: chartTick, fontSize: 12 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: chartTick, fontSize: 11 }}
                    tickFormatter={(v) => (v >= 10000 ? `${(v / 10000).toFixed(0)}万` : String(v))}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(130, 168, 219, 0.08)' : 'rgba(91, 130, 184, 0.05)' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      return (
                        <div
                          className="px-3 py-2.5 rounded-[10px] text-xs space-y-1.5"
                          style={{
                            background: 'var(--c-surface)',
                            boxShadow: 'var(--shadow-pop)',
                          }}
                        >
                          <div className="font-medium" style={{ color: 'var(--c-text-3)' }}>
                            {label}
                          </div>
                          {payload.map((entry: any) => (
                            <div key={entry.dataKey} className="flex items-center justify-between gap-5 num">
                              <span style={{ color: 'var(--c-text-2)' }}>{entry.name}</span>
                              <span className="font-semibold" style={{ color: 'var(--c-text)' }}>
                                {fmtMoney(entry.value)}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="net" name="净利润" stackId="a" fill={chartPrimary} radius={[4, 4, 4, 4]} />
                  <Bar dataKey="cost" name="已付成本" stackId="a" fill={chartCost} radius={[4, 4, 4, 4]} />
                  <Bar
                    dataKey="reserve"
                    name="税费与提成预留"
                    stackId="a"
                    fill="url(#diagHatch)"
                    stroke={chartHatchBorder}
                    radius={[4, 4, 4, 4]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 flex flex-col gap-4">
          <div className="surface-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[15px] font-medium" style={{ color: 'var(--c-text)' }}>
                付款渠道分布
              </h2>
              <span className="text-xs num" style={{ color: 'var(--c-text-3)' }}>
                已付款口径
              </span>
            </div>
            <div className="space-y-4">
              {(data.channels || []).length === 0 ? (
                <div className="text-xs py-4 text-center" style={{ color: 'var(--c-text-3)' }}>
                  暂无已付款渠道记录
                </div>
              ) : (
                (data.channels || []).slice(0, 4).map((ch: any, idx: number) => (
                  <div key={ch.channel_name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span style={{ color: 'var(--c-text-2)' }}>{ch.channel_name}</span>
                      <span className="num font-medium" style={{ color: 'var(--c-text)' }}>
                        {fmtMoney(ch.amount)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--c-elevated)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Number(ch.percent))}%`,
                          background:
                            idx === 0
                              ? 'var(--c-primary)'
                              : idx === 1
                              ? chartCost
                              : chartHatchBorder,
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] num" style={{ color: 'var(--c-text-3)' }}>
                      <span>手续费 {fmtMoney(ch.fee_amount)}</span>
                      <span>{ch.percent}%</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="surface-card p-5 flex-1">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[15px] font-medium" style={{ color: 'var(--c-text)' }}>
                经营提醒
              </h2>
              <span className="text-xs num" style={{ color: 'var(--c-text-3)' }}>
                {(data.alerts || []).length + (kpi.pending_review > 0 ? 1 : 0)} 项
              </span>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--c-hairline)' }}>
              {kpi.pending_review > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/payments')}
                  className="w-full py-3 first:pt-1 px-1.5 -mx-1.5 rounded-lg hover-row flex items-center justify-between gap-3 text-left cursor-pointer"
                  style={{ borderColor: 'var(--c-hairline)' }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--c-warn)' }} />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate" style={{ color: 'var(--c-text)' }}>
                        {kpi.pending_review} 笔付款申请待财务审核
                      </div>
                      <div className="text-xs num mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                        待付款队列另有 {kpi.pending_payment} 笔
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight size={15} strokeWidth={1.5} style={{ color: 'var(--c-text-3)' }} />
                </button>
              )}
              {(data.alerts || []).slice(0, 4).map((al: any) => (
                <button
                  key={`${al.type}-${al.project_id}`}
                  type="button"
                  onClick={() => navigate(`/projects/${al.project_id}`)}
                  className="w-full py-3 px-1.5 -mx-1.5 rounded-lg hover-row flex items-center justify-between gap-3 text-left cursor-pointer"
                  style={{ borderColor: 'var(--c-hairline)' }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: al.type === 'loss' ? 'var(--c-neg)' : 'var(--c-warn)' }}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate" style={{ color: 'var(--c-text)' }}>
                        {al.project_name}
                      </div>
                      <div className="text-xs num mt-0.5" style={{ color: 'var(--c-text-3)' }}>
                        {al.detail}
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight size={15} strokeWidth={1.5} style={{ color: 'var(--c-text-3)' }} />
                </button>
              ))}
              {kpi.pending_review === 0 && (data.alerts || []).length === 0 && (
                <div className="py-6 text-center text-xs" style={{ color: 'var(--c-text-3)' }}>
                  当前无异常预警
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Department Performance Comparison */}
      {(data.departments || []).length > 0 && (
        <div className="surface-card overflow-hidden">
          <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--c-hairline)' }}>
            <h2 className="text-[15px] font-medium" style={{ color: 'var(--c-text)' }}>
              小组业绩汇总
            </h2>
          </div>
          <div className="data-table-wrap" tabIndex={0} role="region" aria-label="小组业绩汇总">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">业务小组</th>
                  <th scope="col" style={{ textAlign: 'right' }}>项目数</th>
                  <th scope="col" style={{ textAlign: 'right' }}>总报价</th>
                  <th scope="col" style={{ textAlign: 'right' }}>总成本</th>
                  <th scope="col" style={{ textAlign: 'right' }}>总毛利润</th>
                  <th scope="col" style={{ textAlign: 'right' }}>毛利率</th>
                  <th scope="col" style={{ textAlign: 'right' }}>累计已回款</th>
                  <th scope="col" style={{ textAlign: 'right' }}>估算净利润</th>
                </tr>
              </thead>
              <tbody>
                {data.departments.map((d: any) => (
                  <tr key={d.department_name}>
                    <td className="font-medium">{d.department_name}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{d.project_count}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{fmtMoney(d.quote)}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{fmtMoney(d.paid_cost)}</td>
                    <td
                      className="num font-medium"
                      style={{
                        textAlign: 'right',
                        color: Number(d.gross_profit) < 0 ? 'var(--c-neg)' : 'var(--c-text)',
                      }}
                    >
                      {fmtMoney(d.gross_profit)}
                    </td>
                    <td
                      className="num"
                      style={{
                        textAlign: 'right',
                        color: Number(d.gross_rate) < 0 ? 'var(--c-neg)' : 'var(--c-text-2)',
                      }}
                    >
                      {d.gross_rate ?? '0'}%
                    </td>
                    <td className="num" style={{ textAlign: 'right' }}>{fmtMoney(d.received)}</td>
                    <td
                      className="num font-medium"
                      style={{
                        textAlign: 'right',
                        color: Number(d.net_profit) < 0 ? 'var(--c-neg)' : 'var(--c-pos)',
                      }}
                    >
                      {fmtMoney(d.net_profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
