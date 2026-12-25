'use client';

/**
 * /reports/budget — weekly budget report (דוח תקציב שבועי).
 *
 * The live report is built from the projects table on every visit
 * (lib/budget-report.ts); "שמור" freezes it as week N in `budget_reports`, and
 * the Friday cron saves one on its own. A saved week opens exactly as it was.
 * Gated by the `reports` module: view to read, edit to save.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { usePermissions } from '@/lib/auth/permissions-context';
import Icon from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import BudgetReportDocument, { downloadBudgetReportPdf } from '@/components/reports/BudgetReportDocument';
import {
  type BudgetDetailInput,
  type BudgetProjectInput,
  type BudgetSnapshot,
  buildBudgetReport,
  budgetReportTitle,
  compareBudgetSnapshots,
  pickBudgetBaseline,
  defaultBudgetYear,
  nextBudgetWeek,
  parseDeliveryMonths,
} from '@/lib/budget-report';
import { formatILS } from '@/lib/revenue';

interface SavedReport {
  id: string;
  year: number;
  week_number: number;
  extra_project_ids: string[] | null;
  snapshot: BudgetSnapshot;
  auto_generated: boolean;
  created_at: string;
  updated_at: string;
}

const STATUS_CHIP: Record<string, string> = {
  'הזמנה': 'bg-success-soft text-success',
  'גבוהה': 'bg-azure-100 text-azure-600',
  'בינוני': 'bg-warning-soft text-warning',
  'נמוך': 'bg-danger-soft text-danger',
};

export default function BudgetReportPage() {
  const { canAccess, loading: permLoading } = usePermissions();
  const canView = canAccess('reports', 'view');
  const canSave = canAccess('reports', 'edit');
  const toast = useToast();
  const docRef = useRef<HTMLDivElement>(null);

  const [projects, setProjects] = useState<BudgetProjectInput[]>([]);
  const [details, setDetails] = useState<BudgetDetailInput[]>([]);
  const [reports, setReports] = useState<SavedReport[]>([]);
  /** false when the budget_reports table cannot be read — the live report still works. */
  const [storageReady, setStorageReady] = useState(true);
  const [loading, setLoading] = useState(true);

  const [year, setYear] = useState(() => defaultBudgetYear());
  const [week, setWeek] = useState('1');
  const [weekTouched, setWeekTouched] = useState(false);
  const [extraIds, setExtraIds] = useState<Set<string>>(new Set());
  const [extrasTouched, setExtrasTouched] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  /** 'auto' = last month's report (see pickBudgetBaseline), 'none', or a saved report id. */
  const [baselineId, setBaselineId] = useState<string>('auto');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  async function loadReports() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('budget_reports')
      .select('id, year, week_number, extra_project_ids, snapshot, auto_generated, created_at, updated_at')
      .order('week_number', { ascending: true });
    if (error) { setStorageReady(false); return [] as SavedReport[]; }
    setStorageReady(true);
    setReports((data || []) as SavedReport[]);
    return (data || []) as SavedReport[];
  }

  useEffect(() => {
    if (permLoading || !canView) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const [projRes, detRes] = await Promise.all([
        supabase.from('projects').select('id, name, developer_name, realization_status, probability_percent, order_value'),
        supabase.from('project_details').select('project_id, delivery_months_list, winning_contractor'),
        loadReports(),
      ]);
      if (cancelled) return;
      setProjects((projRes.data || []) as BudgetProjectInput[]);
      setDetails((detRes.data || []) as BudgetDetailInput[]);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [permLoading, canView]);

  const yearReports = useMemo(() => reports.filter((r) => r.year === year), [reports, year]);

  // Until the user types a number / ticks a job, follow the saved reports: the
  // next free week number, and the extra jobs of the latest saved week.
  useEffect(() => {
    if (!weekTouched) setWeek(String(nextBudgetWeek(yearReports)));
    if (!extrasTouched) {
      const latest = yearReports[yearReports.length - 1];
      setExtraIds(new Set(latest?.extra_project_ids || []));
    }
  }, [yearReports, weekTouched, extrasTouched]);

  const live = useMemo(
    () => buildBudgetReport({ projects, details, year, extraIds }),
    [projects, details, year, extraIds],
  );

  const yearOptions = useMemo(() => {
    const years = new Set<number>([defaultBudgetYear(), year]);
    for (const d of details) for (const e of parseDeliveryMonths(d.delivery_months_list)) if (e.year >= new Date().getFullYear()) years.add(e.year);
    for (const r of reports) years.add(r.year);
    return [...years].sort((a, b) => a - b);
  }, [details, reports, year]);

  const viewing = viewingId ? reports.find((r) => r.id === viewingId) || null : null;
  const shown: BudgetSnapshot = viewing ? viewing.snapshot : live.snapshot;
  const shownWeek = viewing ? viewing.week_number : week || '—';
  const shownDate = viewing ? viewing.created_at : new Date().toISOString();

  // What the shown report is compared with: any report saved before it.
  const earlierReports = yearReports.filter((r) => r.id !== viewing?.id && new Date(r.created_at).getTime() < new Date(shownDate).getTime());
  const autoBaseline = pickBudgetBaseline(earlierReports, new Date(shownDate));
  const baseline = baselineId === 'none' ? null
    : baselineId === 'auto' ? autoBaseline
    : earlierReports.find((r) => r.id === baselineId) || autoBaseline;
  const reportLabel = (r: SavedReport) => `דוח שבוע ${r.week_number} מיום ${new Date(r.created_at).toLocaleDateString('he-IL')}`;
  const comparison = baseline ? compareBudgetSnapshots(baseline.snapshot, shown) : null;

  function changeYear(y: number) {
    setYear(y);
    setViewingId(null);
    setBaselineId('auto');
    setWeekTouched(false);
    setExtrasTouched(false);
  }

  function toggleExtra(id: string) {
    setExtrasTouched(true);
    setExtraIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function saveReport() {
    const n = parseInt(week, 10);
    if (!n || n < 1) { toast.show('מספר השבוע חייב להיות 1 ומעלה', { variant: 'warning' }); return; }
    const existing = yearReports.find((r) => r.week_number === n);
    if (existing && !window.confirm(`דוח שבוע ${n} לשנת ${year} כבר שמור. להחליף אותו בדוח הנוכחי?`)) return;
    setSaving(true);
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('budget_reports').upsert({
      year,
      week_number: n,
      title: budgetReportTitle(n),
      extra_project_ids: live.snapshot.extra.map((r) => r.project_id),
      snapshot: { ...live.snapshot, generated_at: new Date().toISOString() },
      auto_generated: false,
      created_by: auth.user?.id || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'year,week_number' });
    setSaving(false);
    if (error) { toast.show(`השמירה נכשלה: ${error.message}`, { variant: 'danger' }); return; }
    setWeekTouched(false);
    setExtrasTouched(false);
    await loadReports();
    toast.show(`דוח שבוע ${n} נשמר`, { variant: 'success' });
  }

  async function exportPdf() {
    if (!docRef.current) return;
    setExporting(true);
    try {
      await downloadBudgetReportPdf(docRef.current, `דוח תקציב שבועי ${shownWeek} - ${shown.year}`);
    } catch (err) {
      console.error(err);
      toast.show('יצירת ה-PDF נכשלה', { variant: 'danger' });
    } finally {
      setExporting(false);
    }
  }

  if (permLoading || (canView && loading)) {
    return <div className="p-6 text-content-muted" dir="rtl">טוען…</div>;
  }
  if (!canView) {
    return <div className="p-6 text-content-muted" dir="rtl">אין לך הרשאה לצפות בדוחות.</div>;
  }

  const q = pickerSearch.trim();
  const pickerRows = q ? live.candidates.filter((r) => r.name.includes(q) || r.party.includes(q)) : live.candidates;

  return (
    <div className="p-6" dir="rtl">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-content-strong"><Icon name="reports" size={24} /> דוח תקציב שבועי</h1>
          <p className="text-sm text-content-muted mt-1">
            צפי האספקות לפי חודשים · הדוח נשמר אוטומטית בכל יום שישי, ואפשר לשמור גם ידנית
          </p>
        </div>
        <Link href="/projects/list" className="text-sm text-azure hover:underline">לטבלת הפרויקטים ←</Link>
      </div>

      {/* Controls */}
      <div className="bg-white border border-line-subtle rounded-xl p-4 mb-4 flex flex-wrap items-end gap-4">
        <label className="text-[12px] text-content-muted font-semibold">
          שנת תקציב
          <select
            value={year}
            onChange={(e) => changeYear(parseInt(e.target.value, 10))}
            className="block mt-1 border border-line-strong rounded-md px-3 py-2 text-sm text-content-strong bg-white"
          >
            {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="text-[12px] text-content-muted font-semibold">
          מספר שבוע
          <input
            type="number" min={1} value={viewing ? viewing.week_number : week} disabled={!!viewing}
            onChange={(e) => { setWeek(e.target.value); setWeekTouched(true); }}
            className="block mt-1 w-24 border border-line-strong rounded-md px-3 py-2 text-sm text-content-strong disabled:bg-neutral-100"
          />
        </label>
        <label className="text-[12px] text-content-muted font-semibold">
          השוואה מול
          <select
            value={baselineId !== 'auto' && baselineId !== 'none' && !earlierReports.some((r) => r.id === baselineId) ? 'auto' : baselineId}
            onChange={(e) => setBaselineId(e.target.value)}
            disabled={earlierReports.length === 0}
            className="block mt-1 border border-line-strong rounded-md px-3 py-2 text-sm text-content-strong bg-white disabled:bg-neutral-100 disabled:text-content-muted"
          >
            <option value="auto">{earlierReports.length === 0 ? 'אין דוח קודם' : `חודש שעבר${autoBaseline ? ` — שבוע ${autoBaseline.week_number}` : ''}`}</option>
            {[...earlierReports].reverse().map((r) => <option key={r.id} value={r.id}>{reportLabel(r)}</option>)}
            <option value="none">ללא השוואה</option>
          </select>
        </label>
        {!viewing && (
          <Button variant="secondary" onClick={() => setPickerOpen(true)}>
            + הוסף עבודות{live.snapshot.extra.length > 0 ? ` (${live.snapshot.extra.length})` : ''}
          </Button>
        )}
        {!viewing && canSave && (
          <Button onClick={saveReport} disabled={saving || !storageReady}>
            <Icon name="save" size={18} /> {saving ? 'שומר…' : `שמור דוח שבוע ${week || ''}`}
          </Button>
        )}
        <Button variant="secondary" onClick={exportPdf} disabled={exporting}>
          <Icon name="pdf" size={18} /> {exporting ? 'מכין PDF…' : 'הורד PDF'}
        </Button>
      </div>

      {!storageReady && (
        <p className="mb-4 text-sm bg-warning-soft text-content-strong rounded-lg px-4 py-2.5">
          שמירת דוחות עדיין לא זמינה (טבלת הדוחות לא נמצאה או שאין הרשאה). הדוח הנוכחי מוצג ואפשר להוריד אותו כ-PDF.
        </p>
      )}

      {/* Saved weeks */}
      {yearReports.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-content-muted font-semibold">דוחות שמורים {year}:</span>
          <button
            onClick={() => setViewingId(null)}
            className={`text-[13px] px-3 py-1.5 rounded-pill border ${!viewing ? 'bg-primary text-white border-primary' : 'bg-white text-content-body border-line-subtle hover:bg-neutral-50'}`}
          >
            הדוח הנוכחי
          </button>
          {yearReports.map((r) => (
            <button
              key={r.id}
              onClick={() => setViewingId(r.id)}
              title={`נשמר ב-${new Date(r.created_at).toLocaleDateString('he-IL')}${r.auto_generated ? ' · אוטומטי' : ''}`}
              className={`text-[13px] px-3 py-1.5 rounded-pill border ${viewingId === r.id ? 'bg-primary text-white border-primary' : 'bg-white text-content-body border-line-subtle hover:bg-neutral-50'}`}
            >
              שבוע {r.week_number}
            </button>
          ))}
        </div>
      )}

      {viewing && (
        <p className="mb-4 text-sm bg-azure-100 text-azure-600 rounded-lg px-4 py-2.5">
          מוצג דוח שמור — שבוע {viewing.week_number}, נשמר ב-{new Date(viewing.created_at).toLocaleDateString('he-IL')}
          {viewing.auto_generated ? ' (אוטומטי)' : ''}. הנתונים קפואים כפי שהיו באותו יום.
        </p>
      )}

      {/* The report itself — also the PDF source */}
      <div className="overflow-x-auto pb-2">
        <div ref={docRef} style={{ minWidth: 1123 }}>
          <BudgetReportDocument
            snapshot={shown} week={shownWeek} date={shownDate}
            comparison={comparison} comparisonLabel={baseline ? reportLabel(baseline) : ''}
          />
        </div>
      </div>

      {/* Not in the PDF: jobs the report cannot place on the timeline */}
      {!viewing && live.missing.length > 0 && (
        <div className="mt-2 bg-white border border-line-subtle rounded-xl p-4">
          <p className="text-sm font-bold text-content-strong">
            <Icon name="warning" size={18} className="text-warning" /> {live.missing.length} עבודות (הזמנה / גבוהה 100%) בלי חודשי אספקה — לא מופיעות בדוח
          </p>
          <p className="text-[12px] text-content-muted mt-0.5">בחר להן חודשי אספקה בטבלת הפרויקטים כדי שייכנסו לציר הזמן.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {live.missing.map((m) => (
              <Link key={m.project_id} href={`/projects/${m.project_id}`} className="text-[12px] px-2.5 py-1 rounded-md bg-neutral-50 border border-line-subtle hover:bg-primary-50">
                {m.name}{m.order_value ? ` · ${formatILS(m.order_value)}` : ''}
              </Link>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        size="lg"
        title={`הוספת עבודות לדוח ${year}`}
        footer={<Button onClick={() => setPickerOpen(false)}>סיום</Button>}
      >
        <p className="text-[13px] text-content-muted mb-3">
          עבודות פעילות עם אספקה ב-{year} שאינן הזמנה או גבוהה 100%. עבודה שתסמן תוצג בטבלה נפרדת בהמשך הדוח.
        </p>
        {live.candidates.length > 8 && (
          <input
            type="text" value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} placeholder="חיפוש עבודה או קבלן…"
            className="w-full mb-3 border border-line-strong rounded-md px-3 py-2 text-sm"
          />
        )}
        {live.candidates.length === 0 ? (
          <p className="text-sm text-neutral-400 py-6 text-center">אין עבודות נוספות עם חודשי אספקה בשנת {year}.</p>
        ) : (
          <div className="max-h-[50vh] overflow-y-auto divide-y divide-line-subtle border border-line-subtle rounded-lg">
            {pickerRows.map((r) => (
              <label key={r.project_id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-neutral-50">
                <input type="checkbox" checked={extraIds.has(r.project_id)} onChange={() => toggleExtra(r.project_id)} className="w-4 h-4 accent-[var(--ft-navy)]" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-content-strong truncate">{r.name}</span>
                  {r.party && <span className="block text-[12px] text-content-muted truncate">{r.party}</span>}
                </span>
                <span className={`text-[11px] px-2 py-0.5 rounded-pill font-semibold ${STATUS_CHIP[r.status] || 'bg-neutral-100 text-content-body'}`}>{r.status || '—'}</span>
                <span className="text-[12px] text-content-muted w-10 text-center" dir="ltr">{r.probability}%</span>
                <span className="text-[13px] font-mono text-content-strong w-28 text-left" dir="ltr">{formatILS(Math.round(r.total))}</span>
              </label>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
