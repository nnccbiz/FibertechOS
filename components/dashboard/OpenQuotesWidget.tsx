'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatILS } from '@/lib/revenue';
import Icon from '@/components/ui/Icon';

const STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'טיוטה', color: 'bg-neutral-100 text-content-body' },
  sent: { label: 'נשלח', color: 'bg-azure-100 text-azure-600' },
  rejected: { label: 'נדחה', color: 'bg-danger-soft text-danger' },
  expired: { label: 'פג תוקף', color: 'bg-warning-soft text-warning' },
};
// Statuses selectable from the dashboard. "נחתם" (signed) is intentionally not
// here — signing triggers the downstream flow (production order, snapshots) and
// is done from the quote itself.
const SELECTABLE = ['draft', 'sent', 'rejected', 'expired'];

type SortKey = 'quote_number' | 'project' | 'client_name' | 'date' | 'total_amount' | 'status';

function fmtDate(d: string | null) { return d ? new Date(d).toLocaleDateString('he-IL') : '—'; }
// Show only the meaningful suffix of a quote number: HM-010726-P050-V01 → -P050-V01
// (strip the "HM-DDMMYY" prefix). Falls back to the raw value if it doesn't match.
function shortQuoteNumber(n: string | null): string {
  if (!n) return '—';
  const short = n.replace(/^[A-Za-z]+-\d+/, '');
  return short || n;
}

// Quote aging — days since it was sent (only meaningful once 'sent'). Colour
// escalates so a stale, unanswered quote jumps out in the list.
function agingDays(q: any): number | null {
  if (q.status !== 'sent' || !q.sent_at) return null;
  return Math.floor((Date.now() - new Date(q.sent_at).getTime()) / 86_400_000);
}
function agingStyle(days: number): string {
  if (days <= 3) return 'bg-neutral-100 text-content-muted';
  if (days <= 7) return 'bg-warning-soft text-warning';
  return 'bg-danger-soft text-danger';
}

export default function OpenQuotesWidget() {
  const supabase = createClient();
  const [quotes, setQuotes] = useState<any[]>([]);
  const [views, setViews] = useState<Record<string, { count: number; last: string }>>({});
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  async function load() {
    const { data } = await supabase
      .from('quotes')
      .select('id, project_id, quote_number, client_name, total_amount, currency, status, updated_at, sent_at, created_at, projects(name)')
      .in('status', ['draft', 'sent'])
      .order('updated_at', { ascending: false });
    const rows = data || [];
    setQuotes(rows);

    // Customer view tracking (quote_views is collected automatically on the public
    // share page). Aggregate count + last-viewed per quote for the 👁️ indicator.
    const ids = rows.map((q: any) => q.id);
    const vmap: Record<string, { count: number; last: string }> = {};
    if (ids.length) {
      const { data: vs } = await supabase.from('quote_views').select('quote_id, viewed_at').in('quote_id', ids);
      (vs || []).forEach((v: any) => {
        const cur = vmap[v.quote_id] || { count: 0, last: '' };
        cur.count += 1;
        if (v.viewed_at && (!cur.last || v.viewed_at > cur.last)) cur.last = v.viewed_at;
        vmap[v.quote_id] = cur;
      });
    }
    setViews(vmap);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function changeStatus(q: any, newStatus: string) {
    if (newStatus === q.status) return;
    const patch: any = { status: newStatus, updated_at: new Date().toISOString() };
    if (newStatus === 'sent' && !q.sent_at) patch.sent_at = new Date().toISOString();
    await supabase.from('quotes').update(patch).eq('id', q.id);
    load();
  }

  function toggleSort(key: SortKey) {
    if (key === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
  }
  function valueFor(q: any, key: SortKey): any {
    if (key === 'project') return q.projects?.name || '';
    if (key === 'date') return q.created_at || '';
    if (key === 'total_amount') return Number(q.total_amount) || 0;
    if (key === 'status') return STATUS[q.status]?.label || q.status;
    return q[key] || '';
  }
  const sorted = [...quotes].sort((a, b) => {
    const va = valueFor(a, sortKey), vb = valueFor(b, sortKey);
    let c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'he');
    return sortDir === 'asc' ? c : -c;
  });

  const Th = ({ k, label }: { k: SortKey; label: string }) => (
    <th className="font-medium pb-2 cursor-pointer select-none hover:text-content-body" onClick={() => toggleSort(k)}>
      {label}{sortKey === k && <span className="text-primary mr-0.5"><Icon name={sortDir === 'asc' ? 'caretUp' : 'caretDown'} size={12} /></span>}
    </th>
  );

  return (
    <div className="bg-white rounded-xl border border-line-subtle p-5" dir="rtl">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-lg font-bold text-content-body"><Icon name="note" size={20} /> הצעות מחיר פתוחות</h3>
        <span className="text-sm text-neutral-400">{quotes.length}</span>
      </div>

      {loading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="skeleton h-10 w-full" />)}</div>
      ) : quotes.length === 0 ? (
        <p className="text-neutral-400 text-center py-4">אין הצעות פתוחות</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-neutral-400 text-[11px] text-right border-b border-line-subtle">
                <Th k="quote_number" label="הצעה" />
                <Th k="project" label="פרויקט" />
                <Th k="client_name" label="לקוח" />
                <Th k="date" label="תאריך" />
                <Th k="total_amount" label="סכום" />
                <Th k="status" label="סטטוס" />
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((q) => {
                const st = STATUS[q.status] || STATUS.draft;
                const v = views[q.id];
                const days = agingDays(q);
                return (
                  <tr key={q.id} className="border-b border-line-subtle hover:bg-neutral-50">
                    <td className="py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-content-muted" dir="ltr" title={q.quote_number || ''}>{shortQuoteNumber(q.quote_number)}</span>
                        {v && (
                          <span className="text-success" title={`הלקוח צפה ${v.count}× · אחרונה ${fmtDate(v.last)}`}><Icon name="eye" size={16} /></span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 text-content-body">
                      {q.project_id ? (
                        <a href={`/projects/${q.project_id}`} target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline text-right">
                          {q.projects?.name || '—'}
                        </a>
                      ) : (
                        <span>{q.projects?.name || '—'}</span>
                      )}
                    </td>
                    <td className="py-2 text-content-body">{q.client_name || '—'}</td>
                    <td className="py-2 text-content-muted whitespace-nowrap">
                      <div className="flex flex-col gap-0.5">
                        <span>{fmtDate(q.status === 'sent' && q.sent_at ? q.sent_at : q.created_at)}</span>
                        {days != null && (
                          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold w-fit ${agingStyle(days)}`}>
                            {days === 0 ? 'היום' : `לפני ${days}י׳`}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 text-content-body whitespace-nowrap">{formatILS(q.total_amount || 0)}</td>
                    <td className="py-2">
                      <select
                        value={SELECTABLE.includes(q.status) ? q.status : 'draft'}
                        onChange={(e) => changeStatus(q, e.target.value)}
                        className={`text-[11px] font-semibold rounded-full px-2 py-1 border-0 cursor-pointer ${st.color}`}
                      >
                        {SELECTABLE.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                      </select>
                    </td>
                    <td className="py-2 text-left whitespace-nowrap">
                      {q.project_id && (
                        <a href={`/projects/${q.project_id}/quote/${q.id}`} target="_blank" rel="noopener noreferrer" className="text-[12px] text-primary hover:underline">פתח ↗</a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
