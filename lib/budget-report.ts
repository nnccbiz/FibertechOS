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

export const BUDGET_REPORT_OWNER = 'נתנאל קופר';
export const BUDGET_TERMINAL_STATUSES = ['הסתיים', 'בוטל'];
export const BUDGET_ORDER_STATUS = 'הזמנה';
export const BUDGET_HIGH_STATUS = 'גבוהה';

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
