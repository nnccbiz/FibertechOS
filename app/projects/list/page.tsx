'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { formatILS, MONTH_NAMES } from '@/lib/revenue';
import { quoteNetILS, markedQuotesTotal } from '@/lib/project-total';
import Icon from '@/components/ui/Icon';

interface ProjectDetail {
  project_id: string;
  delivery_months_list: string | null;
  winning_contractor?: string | null;
}

interface Project {
  id: string;
  serial_number: number | null;
  name: string;
  developer_name: string | null;
  planning_office: string | null;
  description: string | null;
  probability_percent: number;
  realization_status: string;
  order_value: number;
  /** The typed number — used as the total only when no quote is flagged for it. */
  order_value_manual?: number | null;
  delivery_months: number | null;
  order_execution_date: string | null;
  status: string;
  created_at: string;
  last_updated_at: string;
}

/** A project's quote, as far as the project-total picker needs it. */
interface QuoteLite {
  id: string;
  project_id: string;
  quote_number: string | null;
  client_name: string | null;
  status: string;
  total_amount: number | null;
  global_discount_pct: number | null;
  discount_amount: number | null;
  currency: string | null;
  fx_rate: number | null;
  in_project_total: boolean;
  created_at: string;
}

const QUOTE_STATUS_CHIP: Record<string, { label: string; color: string }> = {
  draft: { label: 'טיוטה', color: 'bg-neutral-100 text-content-body' },
  sent: { label: 'נשלח', color: 'bg-azure-100 text-azure-600' },
  signed: { label: 'נחתם', color: 'bg-success-soft text-success' },
  rejected: { label: 'נדחה', color: 'bg-danger-soft text-danger' },
  expired: { label: 'פג תוקף', color: 'bg-warning-soft text-warning' },
};

const STATUS_COLORS: Record<string, string> = {
  'הזמנה': 'bg-success-soft text-success',
  'גבוהה': 'bg-azure-100 text-azure-600',
  'בינוני': 'bg-warning-soft text-warning',
  'נמוך': 'bg-danger-soft text-danger',
  // Terminal states — a project's actual end.
  'הסתיים': 'bg-neutral-200 text-content-body',
  'בוטל': 'bg-neutral-100 text-neutral-400 line-through',
};

const ACTIVE_STATUS_OPTIONS = ['הזמנה', 'גבוהה', 'בינוני', 'נמוך'];
const TERMINAL_STATUSES = ['הסתיים', 'בוטל'];
const STATUS_OPTIONS = [...ACTIVE_STATUS_OPTIONS, ...TERMINAL_STATUSES];

export default function ProjectsListPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectDetails, setProjectDetails] = useState<ProjectDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [monthPickerOpen, setMonthPickerOpen] = useState<string | null>(null);
  const [monthPickerPos, setMonthPickerPos] = useState<{ top: number; left: number; up: boolean }>({ top: 0, left: 0, up: false });
  const currentYear = new Date().getFullYear();
  // Delivery-year filter (budget view): year strings, plus 'none' = no delivery months set.
  const [yearFilter, setYearFilter] = useState<Set<string>>(new Set());
  const [pickerYear, setPickerYear] = useState<number>(currentYear);
  // Project-total picker: which quotes make up סך הפרויקט (they override the typed number).
  const [quotes, setQuotes] = useState<QuoteLite[]>([]);
  const [totalPicker, setTotalPicker] = useState<{ id: string; top: number; left: number; up: boolean } | null>(null);
  // Winning-contractor cell: the suggestion list (customers + names already used) shown under the input.
  const [customerNames, setCustomerNames] = useState<string[]>([]);
  const [contractorList, setContractorList] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const [contractorTyped, setContractorTyped] = useState(false);
  const [editingCell, setEditingCell] = useState<{ id: string; field: string } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [sortField, setSortField] = useState<string>('last_updated_at');
  const [sortAsc, setSortAsc] = useState(false);
  const [probFilter, setProbFilter] = useState<Set<string>>(new Set());
  // Archive table (projects marked הסתיים/בוטל) — own filter + sort state.
  const [archFilter, setArchFilter] = useState<Set<string>>(new Set());
  const [archSortField, setArchSortField] = useState<string>('last_updated_at');
  const [archSortAsc, setArchSortAsc] = useState(false);
  const [archOpen, setArchOpen] = useState(true);

  function toggleArchFilter(value: string) {
    setArchFilter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function toggleFilter(value: string) {
    setFilter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function toggleYearFilter(value: string) {
    setYearFilter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function toggleProbFilter(value: string) {
    setProbFilter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  async function fetchData() {
    const supabase = createClient();
    try {
      setLoading(true);
      const [projRes, detRes, quoteRes, clientRes] = await Promise.all([
        supabase.from('projects').select('*').order('serial_number', { ascending: true }),
        supabase.from('project_details').select('project_id, delivery_months_list, winning_contractor'),
        supabase.from('quotes')
          .select('id, project_id, quote_number, client_name, status, total_amount, global_discount_pct, discount_amount, currency, fx_rate, in_project_total, created_at')
          .order('created_at', { ascending: false }),
        supabase.from('clients').select('name').order('name'),
      ]);

      if (projRes.data) setProjects(projRes.data);
      if (detRes.data) setProjectDetails(detRes.data);
      if (quoteRes.data) setQuotes(quoteRes.data as QuoteLite[]);
      if (clientRes.data) setCustomerNames(clientRes.data.map((c: { name: string | null }) => c.name?.trim() || '').filter(Boolean));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  // The month picker and the project-total picker are fixed-positioned popovers
  // (they must escape the table's scroll box). They close on an outside click,
  // Escape, or anything that would leave them floating in the wrong place.
  // The App Router hydrates `document` itself, so React's stopPropagation does
  // NOT stop this native document listener — a click inside a picker (year tab,
  // month, checkbox) or on a cell that opens one is told apart by `data-picker`.
  const pickerOpen = !!monthPickerOpen || !!totalPicker || !!contractorList;
  useEffect(() => {
    if (!pickerOpen) return;
    // The contractor suggestions are only hidden here — the input itself saves on blur.
    function close() { setMonthPickerOpen(null); setTotalPicker(null); setContractorList(null); }
    const inPicker = (e: Event) => e.target instanceof Element && !!e.target.closest('[data-picker]');
    function onClick(e: MouseEvent) { if (!inPicker(e)) close(); }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(); }
    // Scrolling the picker's own list must not close it.
    function onScroll(e: Event) { if (!inPicker(e)) close(); }
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [pickerOpen]);

  function toggleSort(field: string) {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(field === 'name' || field === 'developer_name' || field === 'planning_office' || field === 'winning_contractor' || field === 'delivery_year');
    }
  }

  function compareProjects(a: Project, b: Project, field: string, asc: boolean) {
    if (field === 'delivery_year') {
      // First delivery year; projects with no delivery months always sink to the bottom.
      const ay = yearsOf(a.id)[0], by = yearsOf(b.id)[0];
      if (ay == null || by == null) return ay === by ? 0 : ay == null ? 1 : -1;
      return asc ? ay - by : by - ay;
    }
    if (field === 'winning_contractor') {
      // Empty contractors always sink to the bottom, whatever the direction.
      const av = contractorOf(a.id), bv = contractorOf(b.id);
      if (!av || !bv) return av === bv ? 0 : av ? -1 : 1;
      return asc ? av.localeCompare(bv, 'he') : bv.localeCompare(av, 'he');
    }
    const f = field as keyof Project;
    let aVal = a[f] ?? '';
    let bVal = b[f] ?? '';
    if (typeof aVal === 'number' && typeof bVal === 'number') {
      return asc ? aVal - bVal : bVal - aVal;
    }
    aVal = String(aVal);
    bVal = String(bVal);
    return asc ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
  }

  /** project_details.winning_contractor — the same field as "קבלן זוכה" on the project card. */
  function contractorOf(projectId: string): string {
    return projectDetails.find((d) => d.project_id === projectId)?.winning_contractor?.trim() || '';
  }
  /**
   * Names offered for the winning contractor: every customer (clients table) plus
   * any contractor name already typed on a project that is not a customer yet.
   * Free text is still allowed — the list is a shortcut, not a constraint.
   */
  const contractorOptions = (() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const n of [...customerNames, ...projectDetails.map((d) => d.winning_contractor?.trim() || '')]) {
      const key = n.toLowerCase();
      if (!n || seen.has(key)) continue;
      seen.add(key);
      out.push(n);
    }
    return out.sort((a, b) => a.localeCompare(b, 'he'));
  })();

  function startContractorEdit(projectId: string) {
    setMonthPickerOpen(null);
    setTotalPicker(null);
    setContractorTyped(false);
    startEdit(projectId, 'winning_contractor', contractorOf(projectId));
  }
  // The list is placed from the INPUT once it is on screen — the column widens when
  // the input replaces the text, so the clicked cell's own rect is already stale.
  const contractorEditId = editingCell?.field === 'winning_contractor' ? editingCell.id : null;
  useEffect(() => {
    if (!contractorEditId) { setContractorList(null); return; }
    const el = document.querySelector<HTMLElement>('input[data-contractor-input]');
    if (el) setContractorList(popoverPos(el, 260, 280, true));
  }, [contractorEditId]);

  async function saveContractor(projectId: string, raw: string) {
    setEditingCell(null);
    setContractorList(null);
    const value = raw.trim() || null;
    if ((value || '') === contractorOf(projectId)) return;
    const supabase = createClient();
    setProjectDetails((prev) => prev.some((d) => d.project_id === projectId)
      ? prev.map((d) => d.project_id === projectId ? { ...d, winning_contractor: value } : d)
      : [...prev, { project_id: projectId, delivery_months_list: null, winning_contractor: value }]);
    const { data: existing, error: selErr } = await supabase.from('project_details').select('id').eq('project_id', projectId).maybeSingle();
    const { error } = selErr ? { error: selErr } : existing
      ? await supabase.from('project_details').update({ winning_contractor: value }).eq('project_id', projectId)
      : await supabase.from('project_details').insert({ project_id: projectId, winning_contractor: value });
    if (error) {
      alert(`השמירה נכשלה: ${error.message}`);
      await fetchData();
      return;
    }
    // A DB trigger stamps the parent project's last_updated_at — mirror it locally.
    setProjects((prev) => prev.map((p) => p.id === projectId ? { ...p, last_updated_at: new Date().toISOString() } : p));
  }

  function contractorCell(project: Project) {
    const editing = editingCell?.id === project.id && editingCell?.field === 'winning_contractor';
    const name = contractorOf(project.id);
    return (
      <td data-picker className="py-2 px-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
        {editing ? (
          <input type="text" data-contractor-input value={editValue} autoFocus autoComplete="off"
            onChange={(e) => { setEditValue(e.target.value); setContractorTyped(true); if (!contractorList) setContractorList(popoverPos(e.currentTarget, 260, 280, true)); }}
            onBlur={() => saveContractor(project.id, editValue)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveContractor(project.id, editValue);
              else if (e.key === 'Escape') { setEditingCell(null); setContractorList(null); }
            }}
            placeholder="שם הקבלן"
            className="w-36 border border-primary rounded px-1 py-0.5 text-sm focus:outline-none" />
        ) : (
          <span className={`cursor-pointer hover:text-primary ${name ? 'text-content-body' : 'text-[12px] text-neutral-400'}`}
            onClick={() => startContractorEdit(project.id)}>
            {name || '+ הוסף'}
          </span>
        )}
      </td>
    );
  }

  const activeProjects = projects.filter((p) => !TERMINAL_STATUSES.includes(p.realization_status));
  const archivedProjects = projects.filter((p) => TERMINAL_STATUSES.includes(p.realization_status));

  const filtered = activeProjects
    .filter((p) => {
      if (filter.size > 0 && !filter.has(p.realization_status)) return false;
      if (yearFilter.size > 0) {
        const ys = yearsOf(p.id);
        if (!((yearFilter.has('none') && ys.length === 0) || ys.some((y) => yearFilter.has(String(y))))) return false;
      }
      if (probFilter.size > 0) {
        const prob = p.probability_percent || 0;
        const is100 = prob === 100;
        if (!((probFilter.has('100') && is100) || (probFilter.has('under100') && !is100))) return false;
      }
      if (search && !p.name?.includes(search) && !p.developer_name?.includes(search) && !contractorOf(p.id).includes(search)) return false;
      return true;
    })
    .sort((a, b) => compareProjects(a, b, sortField, sortAsc));

  const archivedFiltered = archivedProjects
    .filter((p) => {
      if (archFilter.size > 0 && !archFilter.has(p.realization_status)) return false;
      if (search && !p.name?.includes(search) && !p.developer_name?.includes(search) && !contractorOf(p.id).includes(search)) return false;
      return true;
    })
    .sort((a, b) => compareProjects(a, b, archSortField, archSortAsc));

  const archivedTotal = archivedFiltered.reduce((sum, p) => sum + (p.order_value || 0), 0);

  function toggleArchSort(field: string) {
    if (archSortField === field) {
      setArchSortAsc(!archSortAsc);
    } else {
      setArchSortField(field);
      setArchSortAsc(field === 'name' || field === 'developer_name' || field === 'planning_office' || field === 'winning_contractor');
    }
  }

  /** Delivery entries are stored as "YYYY-M" (comma-separated) in project_details.delivery_months_list. */
  function getAllDeliveryEntries(projectId: string): string[] {
    const det = projectDetails.find((d) => d.project_id === projectId);
    if (!det?.delivery_months_list) return [];
    return det.delivery_months_list.split(',').filter(Boolean);
  }

  /** Distinct delivery years of a project, ascending — derived from its delivery months. */
  function yearsOf(projectId: string): number[] {
    const ys = new Set(getAllDeliveryEntries(projectId).map((e) => parseInt(e.split('-')[0])).filter((y) => !isNaN(y)));
    return Array.from(ys).sort((a, b) => a - b);
  }

  // Years picked in the filter; the totals and the months column follow them.
  const selectedYears = Array.from(yearFilter).filter((v) => v !== 'none').map(Number).sort((a, b) => a - b);
  // The year(s) the weighted total is computed for: the picked years, else the current year.
  const totalYears = selectedYears.length > 0 ? selectedYears : [currentYear];
  // Filter chips: this year + the next three, plus any other year that already holds deliveries.
  const yearOptions = Array.from(new Set([
    currentYear, currentYear + 1, currentYear + 2, currentYear + 3,
    ...activeProjects.flatMap((p) => yearsOf(p.id)),
  ])).sort((a, b) => a - b);

  const totalValue = filtered.reduce((sum, p) => {
    const allEntries = getAllDeliveryEntries(p.id);
    const totalMonths = allEntries.length;
    const monthsInYears = allEntries.filter((e) => totalYears.includes(parseInt(e.split('-')[0]))).length;
    if (totalMonths === 0 || monthsInYears === 0) return sum;
    const perMonth = (p.order_value || 0) / totalMonths;
    const prob = (p.probability_percent || 0) / 100;
    return sum + perMonth * monthsInYears * prob;
  }, 0);
  const totalLabel = `סה"כ צפי ${totalYears.join(', ')}`;

  /** Months to show in the row: the picked years' months, or all of the project's months when no year is picked. */
  function shownDeliveryMonths(projectId: string): { year: number; month: number }[] {
    return getAllDeliveryEntries(projectId)
      .map((e) => ({ year: parseInt(e.split('-')[0]), month: parseInt(e.split('-')[1]) }))
      .filter((e) => !isNaN(e.year) && !isNaN(e.month) && (selectedYears.length === 0 || selectedYears.includes(e.year)))
      .sort((a, b) => a.year - b.year || a.month - b.month);
  }

  /** Where a fixed popover of the given size goes for the element that opened it (flips up near the bottom). */
  function popoverPos(el: HTMLElement, width: number, height: number, alignEnd = false) {
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < height + 8 && r.top > below;
    // alignEnd: line the popover up with the element's right edge (where an RTL cell's text starts).
    const left = Math.min(Math.max(8, alignEnd ? r.right - width : r.left), window.innerWidth - width - 8);
    return { top: up ? r.top - 4 : r.bottom + 4, left, up };
  }

  function openMonthPicker(projectId: string, el: HTMLElement) {
    if (monthPickerOpen === projectId) { setMonthPickerOpen(null); return; }
    setTotalPicker(null);
    setMonthPickerPos(popoverPos(el, 230, 220));
    const ys = yearsOf(projectId);
    // Open on the picked year, else the project's first current/future year, else this year.
    setPickerYear(selectedYears.length === 1 ? selectedYears[0] : (ys.find((y) => y >= currentYear) ?? currentYear));
    setMonthPickerOpen(projectId);
  }

  function hasEntry(projectId: string, year: number, month: number): boolean {
    return getAllDeliveryEntries(projectId).includes(`${year}-${month}`);
  }

  async function toggleMonth(projectId: string, year: number, month: number) {
    const supabase = createClient();
    const entries = getAllDeliveryEntries(projectId);
    const key = `${year}-${month}`;
    const next = entries.includes(key)
      ? entries.filter((e) => e !== key)
      : [...entries, key].sort((x, y) => {
          // Chronological, not alphabetical ("2026-10" must come after "2026-2").
          const [xy, xm] = x.split('-').map(Number), [yy, ym] = y.split('-').map(Number);
          return xy - yy || xm - ym;
        });
    const value = next.join(',') || null;

    setProjectDetails((prev) => {
      const exists = prev.find((d) => d.project_id === projectId);
      if (exists) {
        return prev.map((d) => d.project_id === projectId ? { ...d, delivery_months_list: value } : d);
      }
      return [...prev, { project_id: projectId, delivery_months_list: value }];
    });

    const { data: existing } = await supabase.from('project_details').select('id').eq('project_id', projectId).maybeSingle();
    if (existing) {
      await supabase.from('project_details').update({ delivery_months_list: value }).eq('project_id', projectId);
    } else {
      await supabase.from('project_details').insert({ project_id: projectId, delivery_months_list: value });
    }
  }

  // ── Project total (סך הפרויקט) ─────────────────────────────────────────────
  // projects.order_value is what every screen reads. The DB sets it to the sum of
  // the quotes flagged in_project_total; with none flagged it falls back to the
  // typed number (order_value_manual). Both edits below write their own column
  // and then re-read the row, so the table always shows what the DB computed.
  function quotesOf(projectId: string): QuoteLite[] {
    return quotes.filter((q) => q.project_id === projectId);
  }

  function markedCount(projectId: string): number {
    return quotes.filter((q) => q.project_id === projectId && q.in_project_total).length;
  }

  function openTotalPicker(projectId: string, el: HTMLElement) {
    if (totalPicker?.id === projectId) { setTotalPicker(null); return; }
    setMonthPickerOpen(null);
    setTotalPicker({ id: projectId, ...popoverPos(el, 340, 360) });
  }

  async function refreshProjectTotal(projectId: string) {
    const supabase = createClient();
    const { data } = await supabase.from('projects').select('order_value, order_value_manual, last_updated_at').eq('id', projectId).single();
    if (data) setProjects((prev) => prev.map((p) => p.id === projectId ? { ...p, ...data } : p));
  }

  async function toggleQuoteInTotal(projectId: string, quoteId: string, on: boolean) {
    const supabase = createClient();
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, in_project_total: on } : q));
    // Optimistic total, so the cell doesn't lag behind the tick.
    setProjects((prev) => prev.map((p) => {
      if (p.id !== projectId) return p;
      const next = quotes.filter((q) => q.project_id === projectId).map((q) => q.id === quoteId ? { ...q, in_project_total: on } : q);
      return { ...p, order_value: next.some((q) => q.in_project_total) ? markedQuotesTotal(next) : (p.order_value_manual ?? 0) };
    }));
    const { error } = await supabase.from('quotes').update({ in_project_total: on }).eq('id', quoteId);
    if (error) {
      alert(`השמירה נכשלה: ${error.message}`);
      await fetchData();
      return;
    }
    await refreshProjectTotal(projectId);
  }

  async function saveManualTotal(projectId: string, raw: string) {
    const supabase = createClient();
    const value = raw.trim() === '' ? null : parseFloat(raw);
    if (value !== null && isNaN(value)) return;
    const current = projects.find((p) => p.id === projectId);
    if ((current?.order_value_manual ?? null) === value) return;
    const marked = markedCount(projectId) > 0;
    setProjects((prev) => prev.map((p) => p.id === projectId
      ? { ...p, order_value_manual: value, order_value: marked ? p.order_value : (value ?? 0) } : p));
    const { error } = await supabase.from('projects').update({ order_value_manual: value }).eq('id', projectId);
    if (error) {
      alert(`השמירה נכשלה: ${error.message}`);
      await fetchData();
      return;
    }
    await refreshProjectTotal(projectId);
  }

  function startEdit(projectId: string, field: string, currentValue: string) {
    setEditingCell({ id: projectId, field });
    setEditValue(currentValue);
  }

  async function saveInlineEdit(projectId: string, field: string, value: string) {
    const supabase = createClient();
    setEditingCell(null);
    const updateData: any = {};
    if (field === 'probability_percent') {
      updateData.probability_percent = value ? parseInt(value) : null;
    } else if (field === 'order_execution_date') {
      updateData.order_execution_date = value || null;
    } else if (field === 'realization_status') {
      updateData.realization_status = value || null;
    }
    updateData.last_updated_at = new Date().toISOString();
    setProjects((prev) => prev.map((p) => p.id === projectId ? { ...p, ...updateData } : p));
    const { error } = await supabase.from('projects').update(updateData).eq('id', projectId);
    if (error) {
      alert(`השמירה נכשלה: ${error.message}`);
      await fetchData();
    }
  }

  return (
    <div className="min-h-screen bg-surface-page" dir="rtl">
      <div className="flex-1">
        {/* Header */}
        <header className="bg-white border-b border-line-subtle px-5 py-4 sticky top-0 z-30">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div>
              <h1 className="text-2xl font-bold text-content-strong"><Icon name="projects" size={24} /> פרויקטים</h1>
              <p className="text-[13px] text-neutral-400">{filtered.length} פרויקטים | {totalLabel}: {formatILS(totalValue)}</p>
            </div>
            <div className="flex items-center gap-2 sm:gap-3 whitespace-nowrap">
              <button
                onClick={() => router.push('/')}
                className="text-sm text-content-muted hover:text-content-body px-2 sm:px-3 py-2"
              >
                ← דשבורד
              </button>
              <button
                onClick={() => router.push('/reports/budget')}
                className="text-sm bg-white border border-line-subtle text-content-body px-4 py-2.5 rounded-lg hover:bg-neutral-50 transition-colors font-medium"
              >
                דוח תקציב שבועי
              </button>
              <button
                onClick={() => router.push('/projects/new')}
                className="text-sm bg-primary text-white px-4 py-2.5 rounded-lg hover:bg-primary-700 transition-colors font-medium"
              >
                + פרויקט חדש
              </button>
            </div>
          </div>
        </header>

        <div className="px-4 md:px-6 py-5">
          {/* Filters row */}
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="חיפוש פרויקט, יזם או קבלן..."
              className="border border-line-subtle rounded-lg px-3 py-2 text-sm w-48 focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary"
            />
            <div className="flex gap-1 flex-wrap">
              <button
                onClick={() => { setFilter(new Set()); setProbFilter(new Set()); setYearFilter(new Set()); }}
                className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                  filter.size === 0 && probFilter.size === 0 && yearFilter.size === 0 ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                }`}
              >
                הכל
              </button>
              {ACTIVE_STATUS_OPTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => toggleFilter(s)}
                  className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                    filter.has(s) ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                  }`}
                >
                  {s}
                </button>
              ))}
              <span className="w-px bg-neutral-300 mx-1" />
              <button
                onClick={() => toggleProbFilter('100')}
                className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                  probFilter.has('100') ? 'bg-success text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                }`}
              >
                100%
              </button>
              <button
                onClick={() => toggleProbFilter('under100')}
                className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                  probFilter.has('under100') ? 'bg-warning text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                }`}
              >
                0-99%
              </button>
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[13px] text-content-muted ml-1">שנת אספקה:</span>
              {yearOptions.map((y) => (
                <button
                  key={y}
                  onClick={() => toggleYearFilter(String(y))}
                  className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                    yearFilter.has(String(y)) ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                  }`}
                >
                  {y}
                </button>
              ))}
              <button
                onClick={() => toggleYearFilter('none')}
                title="פרויקטים שעדיין לא נקבעו להם חודשי אספקה"
                className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                  yearFilter.has('none') ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                }`}
              >
                ללא שנה
              </button>
            </div>
          </div>

          {/* Table */}
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="skeleton h-10 w-full" />
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-line-subtle overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-neutral-50 border-b border-line-subtle">
                      {[
                        { key: 'serial_number', label: '#', align: 'right', sticky: true },
                        { key: 'created_at', label: 'נפתח', align: 'right' },
                        { key: 'last_updated_at', label: 'עדכון', align: 'right' },
                        { key: 'developer_name', label: 'יזם', align: 'right' },
                        { key: 'planning_office', label: 'משרד תכנון', align: 'right' },
                        { key: 'winning_contractor', label: 'קבלן זוכה', align: 'right' },
                        { key: 'name', label: 'שם פרויקט', align: 'right', minW: true },
                        { key: 'description', label: 'תיאור', align: 'right' },
                        { key: 'probability_percent', label: 'הסתברות', align: 'center' },
                        { key: 'order_value', label: 'סך הפרויקט', align: 'right' },
                        { key: 'order_execution_date', label: 'מועד הזמנה', align: 'center' },
                        { key: 'realization_status', label: 'סטטוס', align: 'center' },
                        { key: 'delivery_year', label: 'שנת אספקה', align: 'right' },
                        { key: '', label: 'חודשי אספקה', align: 'right' },
                      ].map((col) => (
                        <th
                          key={col.label}
                          onClick={() => col.key && toggleSort(col.key)}
                          className={`text-${col.align} text-[12px] text-content-muted font-medium py-2.5 px-2 whitespace-nowrap ${col.sticky ? 'sticky right-0 bg-neutral-50 z-10' : ''} ${col.minW ? 'min-w-[140px]' : ''} ${col.key ? 'cursor-pointer hover:text-primary select-none' : ''}`}
                        >
                          {col.label}{sortField === col.key ? <> <Icon name={sortAsc ? 'caretUp' : 'caretDown'} size={12} /></> : ''}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((project, idx) => {
                      const shownMonths = shownDeliveryMonths(project.id);
                      const projectYears = yearsOf(project.id);
                      // The year column says which year — spell it on the month chips only when they span several.
                      const multiYear = new Set(shownMonths.map((e) => e.year)).size > 1;

                      return (
                        <tr
                          key={project.id}
                          onClick={() => router.push(`/projects/${project.id}`)}
                          className="border-b border-line-subtle hover:bg-azure-100 cursor-pointer transition-colors"
                        >
                          <td className="py-2 px-2 text-neutral-400 sticky right-0 bg-white z-10">{project.serial_number || idx + 1}</td>
                          <td className="py-2 px-2 text-[12px] text-neutral-400 whitespace-nowrap">
                            {project.created_at
                              ? new Date(project.created_at).toLocaleDateString('he-IL')
                              : '—'}
                          </td>
                          <td className="py-2 px-2 text-[12px] text-neutral-400 whitespace-nowrap">
                            {project.last_updated_at
                              ? new Date(project.last_updated_at).toLocaleDateString('he-IL')
                              : '—'}
                          </td>
                          <td className="py-2 px-2 text-content-body whitespace-nowrap">{project.developer_name || '—'}</td>
                          <td className="py-2 px-2 text-content-body whitespace-nowrap">{project.planning_office || '—'}</td>
                          {contractorCell(project)}
                          <td className="py-2 px-2 font-semibold text-content-strong">{project.name}</td>
                          <td className="py-2 px-2 text-content-muted max-w-[150px] truncate">{project.description || '—'}</td>
                          <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                            {editingCell?.id === project.id && editingCell?.field === 'probability_percent' ? (
                              <input type="number" min="0" max="100" value={editValue} onChange={(e) => setEditValue(e.target.value)}
                                onBlur={() => saveInlineEdit(project.id, 'probability_percent', editValue)}
                                onKeyDown={(e) => e.key === 'Enter' && saveInlineEdit(project.id, 'probability_percent', editValue)}
                                className="w-16 text-center border border-primary rounded px-1 py-0.5 text-sm focus:outline-none" autoFocus dir="ltr" />
                            ) : (
                              <span className="text-[13px] font-bold text-content-body cursor-pointer hover:text-primary"
                                onClick={() => startEdit(project.id, 'probability_percent', String(project.probability_percent ?? ''))}>
                                {project.probability_percent != null ? `${project.probability_percent}%` : '—'}
                              </span>
                            )}
                          </td>
                          <td data-picker className="py-2 px-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={(e) => openTotalPicker(project.id, e.currentTarget)}
                              title={markedCount(project.id) > 0 ? 'סך הפרויקט נקבע לפי הצעות מחיר מסומנות — לחץ לשינוי' : 'לחץ להקלדת סכום או לבחירת הצעות מחיר'}
                              className="flex items-center gap-1.5 font-semibold text-content-strong hover:text-primary"
                            >
                              {formatILS(project.order_value)}
                              {markedCount(project.id) > 0 && (
                                <span className="flex items-center gap-0.5 text-[11px] bg-primary-50 text-primary px-1.5 py-0.5 rounded-full font-medium">
                                  <Icon name="file" size={12} /> {markedCount(project.id)}
                                </span>
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {editingCell?.id === project.id && editingCell?.field === 'order_execution_date' ? (
                              <input type="date" value={editValue} onChange={(e) => setEditValue(e.target.value)}
                                onBlur={() => saveInlineEdit(project.id, 'order_execution_date', editValue)}
                                onKeyDown={(e) => e.key === 'Enter' && saveInlineEdit(project.id, 'order_execution_date', editValue)}
                                className="border border-primary rounded px-1 py-0.5 text-sm focus:outline-none" autoFocus />
                            ) : (
                              <span className="text-content-body cursor-pointer hover:text-primary"
                                onClick={() => startEdit(project.id, 'order_execution_date', project.order_execution_date?.substring(0, 10) || '')}>
                                {project.order_execution_date ? new Date(project.order_execution_date).toLocaleDateString('he-IL') : '—'}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                            {editingCell?.id === project.id && editingCell?.field === 'realization_status' ? (
                              <SearchableSelect value={editValue} autoOpen
                                onChange={(v) => { saveInlineEdit(project.id, 'realization_status', v); setEditingCell(null); }}
                                className="border border-primary rounded px-1 py-0.5 text-sm min-w-[120px]" placeholder="—"
                                options={[{ value: '', label: '—' }, ...STATUS_OPTIONS.map((s) => ({ value: s, label: s }))]} />
                            ) : (
                              <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full cursor-pointer ${
                                STATUS_COLORS[project.realization_status] || 'bg-neutral-100 text-content-body'
                              }`} onClick={() => startEdit(project.id, 'realization_status', project.realization_status || '')}>
                                {project.realization_status || '—'}
                              </span>
                            )}
                          </td>
                          <td data-picker className="py-2 px-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button onClick={(e) => openMonthPicker(project.id, e.currentTarget)} className="w-full text-right" title="שנת האספקה נקבעת לפי חודשי האספקה — לחץ לבחירה">
                              {projectYears.length > 0 ? (
                                <span className="flex gap-1">
                                  {projectYears.map((y) => (
                                    <span key={y} className={`text-[11px] px-1.5 py-0.5 rounded-full font-medium ${
                                      yearFilter.has(String(y)) ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body'
                                    }`}>
                                      {y}
                                    </span>
                                  ))}
                                </span>
                              ) : (
                                <span className="text-[12px] text-neutral-400 hover:text-primary">+ בחר</span>
                              )}
                            </button>
                          </td>
                          <td data-picker className="py-2 px-2" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={(e) => openMonthPicker(project.id, e.currentTarget)}
                              className="w-full text-right"
                            >
                              {shownMonths.length > 0 ? (
                                <div className="flex flex-wrap gap-1 flex-row-reverse justify-end">
                                  {shownMonths.map((e) => (
                                    <span key={`${e.year}-${e.month}`} className="text-[11px] bg-primary-50 text-primary px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap">
                                      {MONTH_NAMES[e.month]}{multiYear ? ` ${String(e.year).slice(2)}` : ''}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[12px] text-neutral-400 hover:text-primary">+ בחר חודשים</span>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-neutral-50 border-t-2 border-line-subtle">
                      <td colSpan={12} className="py-2.5 px-2 text-sm font-bold text-content-body sticky right-0 bg-neutral-50 z-10">
                        {totalLabel}: {formatILS(totalValue)}
                      </td>
                      <td colSpan={2}></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Archive — projects marked הסתיים/בוטל leave the main table and land here. */}
          {!loading && archivedProjects.length > 0 && (
            <div className="mt-8">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <button
                  onClick={() => setArchOpen(!archOpen)}
                  className="flex items-center gap-2 text-lg font-bold text-content-strong hover:text-primary transition-colors"
                >
                  <Icon name="archive" size={20} />
                  ארכיון פרויקטים
                  <span className="text-[13px] font-medium text-neutral-400">({archivedFiltered.length})</span>
                  <Icon name={archOpen ? 'caretUp' : 'caretDown'} size={14} />
                </button>
                {archOpen && (
                  <div className="flex gap-1 flex-wrap">
                    <button
                      onClick={() => setArchFilter(new Set())}
                      className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                        archFilter.size === 0 ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                      }`}
                    >
                      הכל
                    </button>
                    {TERMINAL_STATUSES.map((s) => (
                      <button
                        key={s}
                        onClick={() => toggleArchFilter(s)}
                        className={`text-[13px] px-3 py-1.5 rounded-lg transition-colors ${
                          archFilter.has(s) ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {archOpen && (
                <div className="bg-white rounded-xl border border-line-subtle overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-neutral-50 border-b border-line-subtle">
                          {[
                            { key: 'serial_number', label: '#', align: 'right', sticky: true },
                            { key: 'created_at', label: 'נפתח', align: 'right' },
                            { key: 'last_updated_at', label: 'עדכון', align: 'right' },
                            { key: 'developer_name', label: 'יזם', align: 'right' },
                            { key: 'planning_office', label: 'משרד תכנון', align: 'right' },
                            { key: 'winning_contractor', label: 'קבלן זוכה', align: 'right' },
                            { key: 'name', label: 'שם פרויקט', align: 'right', minW: true },
                            { key: 'description', label: 'תיאור', align: 'right' },
                            { key: 'order_value', label: 'סך הפרויקט', align: 'right' },
                            { key: 'order_execution_date', label: 'מועד הזמנה', align: 'center' },
                            { key: 'realization_status', label: 'סטטוס', align: 'center' },
                          ].map((col) => (
                            <th
                              key={col.label}
                              onClick={() => col.key && toggleArchSort(col.key)}
                              className={`text-${col.align} text-[12px] text-content-muted font-medium py-2.5 px-2 whitespace-nowrap ${col.sticky ? 'sticky right-0 bg-neutral-50 z-10' : ''} ${col.minW ? 'min-w-[140px]' : ''} ${col.key ? 'cursor-pointer hover:text-primary select-none' : ''}`}
                            >
                              {col.label}{archSortField === col.key ? <> <Icon name={archSortAsc ? 'caretUp' : 'caretDown'} size={12} /></> : ''}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {archivedFiltered.map((project, idx) => (
                          <tr
                            key={project.id}
                            onClick={() => router.push(`/projects/${project.id}`)}
                            className="border-b border-line-subtle hover:bg-azure-100 cursor-pointer transition-colors bg-neutral-50/50"
                          >
                            <td className="py-2 px-2 text-neutral-400 sticky right-0 bg-white z-10">{project.serial_number || idx + 1}</td>
                            <td className="py-2 px-2 text-[12px] text-neutral-400 whitespace-nowrap">
                              {project.created_at
                                ? new Date(project.created_at).toLocaleDateString('he-IL')
                                : '—'}
                            </td>
                            <td className="py-2 px-2 text-[12px] text-neutral-400 whitespace-nowrap">
                              {project.last_updated_at
                                ? new Date(project.last_updated_at).toLocaleDateString('he-IL')
                                : '—'}
                            </td>
                            <td className="py-2 px-2 text-content-body whitespace-nowrap">{project.developer_name || '—'}</td>
                            <td className="py-2 px-2 text-content-body whitespace-nowrap">{project.planning_office || '—'}</td>
                            {contractorCell(project)}
                            <td className="py-2 px-2 font-semibold text-content-body">{project.name}</td>
                            <td className="py-2 px-2 text-content-muted max-w-[150px] truncate">{project.description || '—'}</td>
                            <td className="py-2 px-2 whitespace-nowrap text-content-body">
                              <span className="flex items-center gap-1.5">
                                {formatILS(project.order_value)}
                                {markedCount(project.id) > 0 && (
                                  <span title="נקבע לפי הצעות מחיר מסומנות" className="flex items-center gap-0.5 text-[11px] bg-primary-50 text-primary px-1.5 py-0.5 rounded-full font-medium">
                                    <Icon name="file" size={12} /> {markedCount(project.id)}
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center whitespace-nowrap text-content-body">
                              {project.order_execution_date ? new Date(project.order_execution_date).toLocaleDateString('he-IL') : '—'}
                            </td>
                            <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                              {editingCell?.id === project.id && editingCell?.field === 'realization_status' ? (
                                <SearchableSelect value={editValue} autoOpen
                                  onChange={(v) => { saveInlineEdit(project.id, 'realization_status', v); setEditingCell(null); }}
                                  className="border border-primary rounded px-1 py-0.5 text-sm min-w-[120px]" placeholder="—"
                                  options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))} />
                              ) : (
                                <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full cursor-pointer ${
                                  STATUS_COLORS[project.realization_status] || 'bg-neutral-100 text-content-body'
                                }`} onClick={() => startEdit(project.id, 'realization_status', project.realization_status || '')}>
                                  {project.realization_status || '—'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-neutral-50 border-t-2 border-line-subtle">
                          <td colSpan={11} className="py-2.5 px-2 text-sm font-bold text-content-body sticky right-0 bg-neutral-50 z-10">
                            סה"כ בארכיון: {formatILS(archivedTotal)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Winning-contractor suggestions — all customers + names already used; typing narrows the list. */}
      {contractorList && editingCell?.field === 'winning_contractor' && (() => {
        const projectId = editingCell.id;
        const q = contractorTyped ? editValue.trim().toLowerCase() : '';
        const shown = q ? contractorOptions.filter((n) => n.toLowerCase().includes(q)) : contractorOptions;
        const current = contractorOf(projectId).toLowerCase();
        return (
          <div
            data-picker
            // Keep the focus in the input: a blur would save the half-typed text before the click lands.
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'fixed', left: contractorList.left, width: 260, ...(contractorList.up ? { bottom: window.innerHeight - contractorList.top } : { top: contractorList.top }) }}
            className="z-50 bg-white border border-line-subtle rounded-xl shadow-lg overflow-hidden"
          >
            <p className="text-[11px] text-content-muted px-3 py-1.5 border-b border-line-subtle bg-neutral-50">
              {q ? `${shown.length} מתוך ${contractorOptions.length}` : `${contractorOptions.length} לקוחות וקבלנים`} · אפשר גם להקליד שם חדש
            </p>
            <div className="max-h-[240px] overflow-y-auto">
              {shown.length === 0 ? (
                <p className="text-[12px] text-neutral-400 px-3 py-2">אין התאמה ברשימה — Enter ישמור את השם כפי שהוקלד.</p>
              ) : shown.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => saveContractor(projectId, n)}
                  className={`block w-full text-right text-[13px] px-3 py-1.5 hover:bg-primary-50 hover:text-primary ${n.toLowerCase() === current ? 'bg-primary-50 text-primary font-semibold' : 'text-content-body'}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Delivery-month picker — year tabs (a dot marks a year that already holds months) + that year's months. */}
      {monthPickerOpen && (() => {
        const project = projects.find((p) => p.id === monthPickerOpen);
        if (!project) return null;
        const projectYears = yearsOf(project.id);
        const pickerYears = Array.from(new Set([currentYear, currentYear + 1, currentYear + 2, currentYear + 3, ...projectYears])).sort((a, b) => a - b);
        return (
          <div
            data-picker
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'fixed', left: monthPickerPos.left, width: 230, ...(monthPickerPos.up ? { bottom: window.innerHeight - monthPickerPos.top } : { top: monthPickerPos.top }) }}
            className="z-50 bg-white border border-line-subtle rounded-xl shadow-lg p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-bold text-content-strong truncate">חודשי אספקה — {project.name}</p>
              <button onClick={() => setMonthPickerOpen(null)} className="text-neutral-400 hover:text-content-body text-sm leading-none" aria-label="סגור">✕</button>
            </div>
            <div className="flex flex-wrap gap-1 justify-center">
              {pickerYears.map((y) => (
                <button
                  key={y}
                  onClick={() => setPickerYear(y)}
                  className={`text-[12px] px-2 py-1 rounded-lg font-bold transition-colors ${
                    pickerYear === y ? 'bg-primary text-white' : 'bg-neutral-100 text-content-body hover:bg-neutral-200'
                  }`}
                >
                  {y}{projectYears.includes(y) ? ' •' : ''}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <button
                  key={m}
                  onClick={() => toggleMonth(project.id, pickerYear, m)}
                  className={`text-[12px] px-2 py-1.5 rounded-lg transition-colors ${
                    hasEntry(project.id, pickerYear, m)
                      ? 'bg-primary text-white'
                      : 'bg-neutral-50 text-content-body hover:bg-neutral-100'
                  }`}
                >
                  {MONTH_NAMES[m]}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Project-total picker — typed number, or the quotes that make up סך הפרויקט. */}
      {totalPicker && (() => {
        const project = projects.find((p) => p.id === totalPicker.id);
        if (!project) return null;
        const list = quotesOf(project.id);
        const marked = list.filter((q) => q.in_project_total);
        return (
          <div
            data-picker
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'fixed', left: totalPicker.left, width: 340, ...(totalPicker.up ? { bottom: window.innerHeight - totalPicker.top } : { top: totalPicker.top }) }}
            className="z-50 bg-white border border-line-subtle rounded-xl shadow-lg p-3 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-bold text-content-strong truncate">סך הפרויקט — {project.name}</p>
              <button onClick={() => setTotalPicker(null)} className="text-neutral-400 hover:text-content-body text-sm leading-none" aria-label="סגור">✕</button>
            </div>

            <label className="flex items-center gap-2 text-[12px] text-content-muted">
              <span className="whitespace-nowrap">סכום ידני (₪):</span>
              <input
                key={`${project.id}:${project.order_value_manual ?? ''}`}
                type="number"
                defaultValue={project.order_value_manual ?? ''}
                onBlur={(e) => saveManualTotal(project.id, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                placeholder="0"
                dir="ltr"
                className={`w-full border rounded-lg px-2 py-1 text-sm focus:outline-none focus:border-primary ${marked.length > 0 ? 'border-line-subtle text-neutral-400 line-through' : 'border-line-strong text-content-strong'}`}
              />
            </label>

            <div>
              <p className="text-[12px] font-bold text-content-muted mb-1">הצעות מחיר — סמן מה נכלל בסך הפרויקט</p>
              {list.length === 0 ? (
                <p className="text-[12px] text-neutral-400 py-2">אין הצעות מחיר לפרויקט הזה.</p>
              ) : (
                <div className="max-h-[220px] overflow-y-auto divide-y divide-line-subtle border border-line-subtle rounded-lg">
                  {list.map((q) => {
                    const st = QUOTE_STATUS_CHIP[q.status] || QUOTE_STATUS_CHIP.draft;
                    return (
                      <label key={q.id} className={`flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-neutral-50 ${q.in_project_total ? 'bg-primary-50' : ''}`}>
                        <input type="checkbox" checked={q.in_project_total} onChange={(e) => toggleQuoteInTotal(project.id, q.id, e.target.checked)} className="accent-primary flex-shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12px] font-mono text-content-body truncate" dir="ltr">{q.quote_number || '—'}</span>
                          <span className="block text-[11px] text-content-muted truncate">{q.client_name?.trim() || 'ללא לקוח'}</span>
                        </span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold whitespace-nowrap ${st.color}`}>{st.label}</span>
                        <span className="text-[12px] font-semibold text-content-strong whitespace-nowrap">{formatILS(quoteNetILS(q))}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <p className="text-[11px] text-content-muted leading-snug">
              {marked.length > 0
                ? `סך הפרויקט = ${marked.length === 1 ? 'ההצעה המסומנת' : `סכום ${marked.length} ההצעות המסומנות`}: ${formatILS(markedQuotesTotal(list))}. הסכום הידני אינו בשימוש כל עוד יש הצעות מסומנות.`
                : 'לא סומנו הצעות — סך הפרויקט הוא הסכום הידני.'}
              {' '}הסכומים לפני מע״מ ואחרי הנחות ההצעה.
            </p>
          </div>
        );
      })()}
    </div>
  );
}
