// Weekly budget report ("דוח תקציב שבועי") — the expected deliveries of one
// budget year laid out on a month axis.
//
// One module for both sides: the /reports/budget screen builds the live report
// with it, and the Friday cron (/api/cron/alerts, rule 11) builds the snapshot
// it saves. A saved report (budget_reports.snapshot) is exactly a
// `BudgetSnapshot`, so an old week renders as it was even after projects change.
//
// Rules:
//  - A project's value is spread evenly over ALL its delivery months
//    (project_details.delivery_months_list, `YYYY-M` entries); the report shows
//    the months that fall in the budget year.
//  - Main table = orders (סטטוס "הזמנה") + projects at "גבוהה" with 100%.
//  - Any other active project delivering that year can be added by hand; those
//    are listed in a separate table after the main one, never mixed into it.
//  - Archived projects (הסתיים / בוטל) never appear.
//  - Nothing is picked by hand in the main table: a project enters or leaves it
//    by itself the moment its status / probability / delivery months change.
//  - Every report is compared with an earlier saved one (by default the last
//    report of the previous calendar month): the earlier totals are always
//    shown, changed or not, followed by the jobs that were added, dropped or
//    changed (`compareBudgetSnapshots`).

export const BUDGET_REPORT_OWNER = 'נתנאל קופר';
export const BUDGET_TERMINAL_STATUSES = ['הסתיים', 'בוטל'];
export const BUDGET_ORDER_STATUS = 'הזמנה';
export const BUDGET_HIGH_STATUS = 'גבוהה';
export const BUDGET_MONTHS_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];

export interface BudgetProjectInput {
  id: string;
  name: string | null;
  developer_name?: string | null;
  realization_status: string | null;
  probability_percent: number | null;
  order_value: number | string | null;
}

export interface BudgetDetailInput {
  project_id: string;
  delivery_months_list: string | null;
  winning_contractor?: string | null;
}

export interface BudgetRow {
  project_id: string;
  name: string;
  /** Winning contractor when known, otherwise the developer. */
  party: string;
  status: string;
  probability: number;
  order_value: number;
  /** ILS per month of the budget year — index 0 = January. */
  months: number[];
  /** Sum of `months` — the part of the project that falls in this year. */
  total: number;
  /** How many delivery months the project has in all years. */
  months_count: number;
}

export interface BudgetSnapshot {
  year: number;
  generated_at: string;
  main: BudgetRow[];
  extra: BudgetRow[];
}

export interface BudgetMissing {
  project_id: string;
  name: string;
  status: string;
  order_value: number;
}

export interface BudgetBuildResult {
  snapshot: BudgetSnapshot;
  /** Every project that may be added by hand (ticked or not), same row shape. */
  candidates: BudgetRow[];
  /** Main-table projects that have no delivery months at all — invisible to the report. */
  missing: BudgetMissing[];
}

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};

/** `2027-3,2027-4` → [{year: 2027, month: 3}, …] (bad entries dropped, duplicates removed). */
export function parseDeliveryMonths(list: string | null | undefined): { year: number; month: number }[] {
  const seen = new Set<string>();
  const out: { year: number; month: number }[] = [];
  for (const raw of (list || '').split(',')) {
    const [y, m] = raw.trim().split('-').map((x) => parseInt(x, 10));
    if (!y || !m || m < 1 || m > 12) continue;
    const key = `${y}-${m}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ year: y, month: m });
  }
  return out;
}

/** Orders, and "גבוהה" at 100% — the projects the budget counts on. */
export function isBudgetMain(p: Pick<BudgetProjectInput, 'realization_status' | 'probability_percent'>): boolean {
  if (p.realization_status === BUDGET_ORDER_STATUS) return true;
  return p.realization_status === BUDGET_HIGH_STATUS && num(p.probability_percent) === 100;
}

function firstMonth(row: BudgetRow): number {
  const i = row.months.findIndex((v) => v > 0);
  return i === -1 ? 12 : i;
}

/** Timeline order: earliest delivery first, then the larger amount, then the name. */
export function sortBudgetRows(rows: BudgetRow[]): BudgetRow[] {
  return [...rows].sort((a, b) =>
    firstMonth(a) - firstMonth(b) || b.total - a.total || a.name.localeCompare(b.name, 'he'));
}

export function buildBudgetReport(input: {
  projects: BudgetProjectInput[];
  details: BudgetDetailInput[];
  year: number;
  extraIds?: Iterable<string>;
  now?: Date;
}): BudgetBuildResult {
  const { projects, details, year } = input;
  const extraIds = new Set(input.extraIds || []);
  const detailOf = new Map(details.map((d) => [d.project_id, d]));

  const main: BudgetRow[] = [];
  const candidates: BudgetRow[] = [];
  const missing: BudgetMissing[] = [];

  for (const p of projects) {
    const status = p.realization_status || '';
    if (BUDGET_TERMINAL_STATUSES.includes(status)) continue;
    const detail = detailOf.get(p.id);
    const all = parseDeliveryMonths(detail?.delivery_months_list);
    const isMain = isBudgetMain(p);
    const value = num(p.order_value);

    if (all.length === 0) {
      if (isMain) missing.push({ project_id: p.id, name: p.name || '—', status, order_value: value });
      continue;
    }
    const inYear = all.filter((e) => e.year === year);
    if (inYear.length === 0) continue;

    const perMonth = value / all.length;
    const months = Array.from({ length: 12 }, () => 0);
    for (const e of inYear) months[e.month - 1] = perMonth;
    const row: BudgetRow = {
      project_id: p.id,
      name: p.name || '—',
      party: detail?.winning_contractor?.trim() || p.developer_name?.trim() || '',
      status,
      probability: num(p.probability_percent),
      order_value: value,
      months,
      total: perMonth * inYear.length,
      months_count: all.length,
    };
    (isMain ? main : candidates).push(row);
  }

  const sortedCandidates = sortBudgetRows(candidates);
  return {
    snapshot: {
      year,
      generated_at: (input.now || new Date()).toISOString(),
      main: sortBudgetRows(main),
      extra: sortedCandidates.filter((r) => extraIds.has(r.project_id)),
    },
    candidates: sortedCandidates,
    missing: missing.sort((a, b) => b.order_value - a.order_value),
  };
}

/** Column totals — ILS per month over the given rows. */
export function budgetMonthTotals(rows: BudgetRow[]): number[] {
  const out = Array.from({ length: 12 }, () => 0);
  for (const r of rows) r.months.forEach((v, i) => { out[i] += v; });
  return out;
}

export function budgetCumulative(monthTotals: number[]): number[] {
  let run = 0;
  return monthTotals.map((v) => (run += v));
}

export const budgetSum = (values: number[]) => values.reduce((s, v) => s + v, 0);

/** The report is read in thousands of shekels — 1,234,567 → "1,235". */
export function formatThousands(value: number): string {
  if (!value) return '';
  if (value > 0 && value < 1000) return '<1';
  return Math.round(value / 1000).toLocaleString('he-IL');
}

/** The year the report opens on: this year, but never before the first budget year (2027). */
export function defaultBudgetYear(now: Date = new Date()): number {
  return Math.max(now.getFullYear(), 2027);
}

/** Saved reports are numbered 1, 2, 3… per budget year; the next one follows the highest saved. */
export function nextBudgetWeek(saved: { week_number: number }[]): number {
  return saved.reduce((m, r) => Math.max(m, r.week_number), 0) + 1;
}

export function budgetReportTitle(week: number | string): string {
  return `דוח שבועי מס׳ ${week} · תקציב פיברטק תשתיות · ${BUDGET_REPORT_OWNER}`;
}

// ── Comparison with an earlier saved report ──────────────────────────────

export interface BudgetChange {
  project_id: string;
  name: string;
  kind: 'added' | 'removed' | 'changed';
  /** The job's part of the budget year in the earlier report / now (0 when absent). */
  prev_total: number;
  total: number;
  /** Hebrew, ready to print — what exactly moved. */
  details: string[];
}

export interface BudgetComparison {
  prevMainTotal: number;
  mainTotal: number;
  prevExtraTotal: number;
  extraTotal: number;
  /** Main-table month totals, earlier report / now. */
  prevMonths: number[];
  months: number[];
  /** Main-table changes: added first, then changed, then removed. */
  changes: BudgetChange[];
}

/** `[2,3,4,8]` (0-based months) → "מרץ–מאי, ספט׳". */
export function formatMonthSpan(months: number[]): string {
  const idx = months.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
  if (idx.length === 0) return '—';
  const parts: string[] = [];
  let start = idx[0];
  for (let k = 1; k <= idx.length; k++) {
    if (k < idx.length && idx[k] === idx[k - 1] + 1) continue;
    const end = idx[k - 1];
    parts.push(start === end ? BUDGET_MONTHS_SHORT[start] : `${BUDGET_MONTHS_SHORT[start]}–${BUDGET_MONTHS_SHORT[end]}`);
    if (k < idx.length) start = idx[k];
  }
  return parts.join(', ');
}

const thousands = (v: number) => formatThousands(v) || '0';

/**
 * What moved in the main table between an earlier report and this one. A job
 * counts as changed when its part of the year, its delivery months or its
 * status differ (amounts compared to the shekel, so float noise is ignored).
 */
export function compareBudgetSnapshots(prev: BudgetSnapshot, cur: BudgetSnapshot): BudgetComparison {
  const prevMain = new Map(prev.main.map((r) => [r.project_id, r]));
  const curMain = new Map(cur.main.map((r) => [r.project_id, r]));
  const prevExtra = new Set(prev.extra.map((r) => r.project_id));
  const curExtra = new Set(cur.extra.map((r) => r.project_id));
  const added: BudgetChange[] = [];
  const changed: BudgetChange[] = [];
  const removed: BudgetChange[] = [];

  for (const r of cur.main) {
    const before = prevMain.get(r.project_id);
    if (!before) {
      added.push({
        project_id: r.project_id, name: r.name, kind: 'added', prev_total: 0, total: r.total,
        details: [`${r.status}${r.status === BUDGET_ORDER_STATUS ? '' : ` ${r.probability}%`}`, `אספקה: ${formatMonthSpan(r.months)}`,
          ...(prevExtra.has(r.project_id) ? ['עלתה מ״עבודות נוספות״'] : [])],
      });
      continue;
    }
    const details: string[] = [];
    if (Math.round(before.total) !== Math.round(r.total)) details.push(`צפי ${cur.year}: ${thousands(before.total)} ← ${thousands(r.total)}`);
    if (Math.round(before.order_value) !== Math.round(r.order_value)) details.push(`סך הפרויקט: ${thousands(before.order_value)} ← ${thousands(r.order_value)}`);
    const spanBefore = formatMonthSpan(before.months);
    const spanNow = formatMonthSpan(r.months);
    if (spanBefore !== spanNow) details.push(`אספקה: ${spanBefore} ← ${spanNow}`);
    if (before.status !== r.status) details.push(`סטטוס: ${before.status || '—'} ← ${r.status || '—'}`);
    if (details.length) changed.push({ project_id: r.project_id, name: r.name, kind: 'changed', prev_total: before.total, total: r.total, details });
  }
  for (const r of prev.main) {
    if (curMain.has(r.project_id)) continue;
    removed.push({
      project_id: r.project_id, name: r.name, kind: 'removed', prev_total: r.total, total: 0,
      details: [curExtra.has(r.project_id) ? 'ירדה ל״עבודות נוספות״' : `כבר לא הזמנה / גבוהה 100% עם אספקה ב-${cur.year}`],
    });
  }

  return {
    prevMainTotal: budgetSum(prev.main.map((r) => r.total)),
    mainTotal: budgetSum(cur.main.map((r) => r.total)),
    prevExtraTotal: budgetSum(prev.extra.map((r) => r.total)),
    extraTotal: budgetSum(cur.extra.map((r) => r.total)),
    prevMonths: budgetMonthTotals(prev.main),
    months: budgetMonthTotals(cur.main),
    changes: [...added, ...changed, ...removed],
  };
}

/**
 * The report a given moment is compared with: the latest one saved in an
 * earlier calendar month ("last month's report"); until such a report exists,
 * simply the latest earlier one. Null when nothing was saved before `at`.
 */
export function pickBudgetBaseline<T extends { created_at: string }>(reports: T[], at: Date): T | null {
  const earlier = reports
    .filter((r) => new Date(r.created_at).getTime() < at.getTime())
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  if (earlier.length === 0) return null;
  const monthKey = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const beforeThisMonth = earlier.filter((r) => monthKey(new Date(r.created_at)) < monthKey(at));
  return (beforeThisMonth.length ? beforeThisMonth : earlier).slice(-1)[0];
}
