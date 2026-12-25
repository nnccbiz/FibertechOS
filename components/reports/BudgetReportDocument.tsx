'use client';

/**
 * Weekly budget report — A4 landscape pages (the same markup is the on-screen
 * view and the PDF source, like the quote / PO documents).
 *
 * A timeline: one row per job, a column per month of the budget year; a job's
 * delivery months are filled cells carrying that month's amount, so the table
 * reads as a Gantt of expected deliveries. Orders ("הזמנה") share the main table
 * with the "גבוהה 100%" jobs but are painted green. Jobs added by hand follow in
 * their own table and never mix into the main one.
 *
 * Pagination is by fixed row height (names are clipped to one line), so no DOM
 * measuring is needed: `paginate` packs rows into pages by unit counts.
 */
import {
  type BudgetChange,
  type BudgetComparison,
  type BudgetRow,
  type BudgetSnapshot,
  BUDGET_MONTHS_SHORT,
  BUDGET_ORDER_STATUS,
  budgetCumulative,
  budgetMonthTotals,
  budgetReportTitle,
  budgetSum,
  formatThousands,
} from '@/lib/budget-report';
import { formatILS } from '@/lib/revenue';

const PAGE_W = 1123;
const PAGE_H = 794;
const MONTHS_SHORT = BUDGET_MONTHS_SHORT;

// Page capacity in row units (one row = 24px), measured against the rendered
// page: 592px are free under the first page's summary strip, 667px on the rest.
const UNITS_FIRST = 24;
const UNITS_NEXT = 27;
const U_HEADER = 2.6; // top margin + section title + column headers (62px)
const U_TOTALS = 2;   // monthly total + cumulative
const U_GAP = 0;
const U_GRAND = 2.5;  // top margin + the two grand-total rows
const U_COMPARE = 6;  // top margin + title + totals line + the three month rows
const U_CHANGE = 0.8; // one line of the changes list (19px)

type Section = 'main' | 'extra';
interface Segment { section: Section; rows: BudgetRow[]; offset: number; totals: boolean; continued: boolean }
/** The comparison block on a page: its totals table (first chunk only) + a slice of the changes list. */
interface CompareChunk { table: boolean; changes: BudgetChange[] }
interface Page { segments: Segment[]; grand: boolean; compare: CompareChunk | null }

function paginate(snapshot: BudgetSnapshot, comparison: BudgetComparison | null): Page[] {
  const pages: Page[] = [{ segments: [], grand: false, compare: null }];
  let cap = UNITS_FIRST;
  const newPage = () => { pages.push({ segments: [], grand: false, compare: null }); cap = UNITS_NEXT; };
  const sections: [Section, BudgetRow[]][] = [['main', snapshot.main]];
  if (snapshot.extra.length) sections.push(['extra', snapshot.extra]);

  for (const [section, rows] of sections) {
    if (cap < U_HEADER + U_TOTALS + 1) newPage();
    let offset = 0;
    do {
      const room = Math.floor(cap - U_HEADER - U_TOTALS);
      const n = Math.min(rows.length - offset, Math.max(room, 1));
      const last = offset + n >= rows.length;
      pages[pages.length - 1].segments.push({ section, rows: rows.slice(offset, offset + n), offset, totals: last, continued: offset > 0 });
      cap -= U_HEADER + Math.max(n, 1) + (last ? U_TOTALS : 0) + U_GAP;
      offset += n;
      if (!last) newPage();
    } while (offset < rows.length);
  }
  if (snapshot.extra.length) {
    if (cap < U_GRAND) newPage();
    pages[pages.length - 1].grand = true;
    cap -= U_GRAND;
  }
  if (comparison) {
    // The totals table + at least one line stay together; a long list of
    // changes runs on to further pages.
    if (cap < U_COMPARE + U_CHANGE * 2) newPage();
    cap -= U_COMPARE;
    let rest = comparison.changes;
    let first = true;
    do {
      const n = Math.max(1, Math.floor(cap / U_CHANGE));
      pages[pages.length - 1].compare = { table: first, changes: rest.slice(0, n) };
      rest = rest.slice(n);
      first = false;
      if (rest.length) { newPage(); cap -= 1.5; }
    } while (rest.length);
  }
  return pages;
}

const STATUS_CHIP: Record<string, string> = {
  'הזמנה': 'bg-success text-white',
  'גבוהה': 'bg-azure-100 text-azure-600',
  'בינוני': 'bg-warning-soft text-warning',
  'נמוך': 'bg-danger-soft text-danger',
};

const cellBase = 'h-6 px-1 border border-line-subtle text-[10.5px] leading-none whitespace-nowrap overflow-hidden';
const numCell = `${cellBase} text-center font-mono`;

function Cols() {
  return (
    <colgroup>
      <col style={{ width: 24 }} />
      <col style={{ width: 176 }} />
      <col style={{ width: 104 }} />
      <col style={{ width: 52 }} />
      <col style={{ width: 34 }} />
      <col style={{ width: 66 }} />
      {MONTHS_SHORT.map((m) => <col key={m} style={{ width: 45 }} />)}
      <col style={{ width: 66 }} />
    </colgroup>
  );
}

function barClass(section: Section, row: BudgetRow): string {
  if (section === 'extra') return 'bg-warning-soft text-content-strong font-semibold';
  return row.status === BUDGET_ORDER_STATUS ? 'bg-success text-white font-semibold' : 'bg-primary-100 text-primary-800 font-semibold';
}

function TotalsRows({ rows, label }: { rows: BudgetRow[]; label: string }) {
  const totals = budgetMonthTotals(rows);
  const cumulative = budgetCumulative(totals);
  const yearTotal = budgetSum(totals);
  return (
    <>
      <tr className="bg-primary-50 font-bold text-content-strong">
        <td className={`${cellBase} border-t-2 border-t-primary`} colSpan={5}>{label}</td>
        <td className={`${numCell} border-t-2 border-t-primary`} dir="ltr">{formatThousands(budgetSum(rows.map((r) => r.order_value)))}</td>
        {totals.map((v, i) => <td key={i} className={`${numCell} border-t-2 border-t-primary text-[11px]`} dir="ltr">{formatThousands(v) || '—'}</td>)}
        <td className={`${numCell} bg-primary text-white`} dir="ltr">{formatThousands(yearTotal) || '0'}</td>
      </tr>
      <tr className="text-content-muted">
        <td className={cellBase} colSpan={6}>מצטבר</td>
        {cumulative.map((v, i) => <td key={i} className={numCell} dir="ltr">{formatThousands(v)}</td>)}
        <td className={numCell} />
      </tr>
    </>
  );
}

/** `allRows` = the whole section (a section's totals cover every page of it, not just this chunk). */
function SegmentTable({ segment, allRows, year }: { segment: Segment; allRows: BudgetRow[]; year: number }) {
  const isMain = segment.section === 'main';
  return (
    <div className="mt-2.5">
      <p className="h-[22px] text-[12px] font-bold text-primary flex items-center gap-2">
        <span className="inline-block w-[3px] h-3.5 bg-primary" />
        {isMain ? 'הזמנות ועבודות בסטטוס גבוהה · 100% הסתברות' : 'עבודות נוספות · הסתברות נמוכה מ-100% או סטטוס אחר'}
        {segment.continued && <span className="font-normal text-content-muted">(המשך)</span>}
      </p>
      <table className="w-full table-fixed border-collapse">
        <Cols />
        <thead>
          <tr className="bg-primary text-white">
            <th className={`${cellBase} h-[30px] border-primary font-semibold`}>#</th>
            <th className={`${cellBase} h-[30px] border-primary font-semibold text-right`}>שם העבודה</th>
            <th className={`${cellBase} h-[30px] border-primary font-semibold text-right`}>קבלן / יזם</th>
            <th className={`${cellBase} h-[30px] border-primary font-semibold`}>סטטוס</th>
            <th className={`${cellBase} h-[30px] border-primary font-semibold`}>%</th>
            <th className={`${cellBase} h-[30px] border-primary font-semibold`}>סך הפרויקט</th>
            {MONTHS_SHORT.map((m) => <th key={m} className={`${cellBase} h-[30px] border-primary font-semibold`}>{m}</th>)}
            <th className={`${cellBase} h-[30px] border-primary font-semibold`}>סה״כ {year}</th>
          </tr>
        </thead>
        <tbody>
          {segment.rows.length === 0 && (
            <tr><td className={`${cellBase} text-center text-content-muted`} colSpan={19}>אין עבודות עם חודשי אספקה בשנת {year}</td></tr>
          )}
          {segment.rows.map((row, i) => {
            const isOrder = isMain && row.status === BUDGET_ORDER_STATUS;
            const tint = isOrder ? 'bg-success-soft' : '';
            return (
              <tr key={row.project_id}>
                <td className={`${numCell} ${tint} text-content-muted`}>{segment.offset + i + 1}</td>
                <td className={`${cellBase} ${tint} font-semibold text-content-strong text-ellipsis`}>{row.name}</td>
                <td className={`${cellBase} ${tint} text-content-body text-ellipsis`}>{row.party}</td>
                <td className={`${cellBase} ${tint} text-center`}>
                  <span className={`inline-block px-1.5 py-[3px] rounded-pill text-[9.5px] font-semibold ${STATUS_CHIP[row.status] || 'bg-neutral-100 text-content-body'}`}>{row.status || '—'}</span>
                </td>
                <td className={`${numCell} ${tint}`} dir="ltr">{row.probability || '—'}</td>
                <td className={`${numCell} ${tint}`} dir="ltr">{formatThousands(row.order_value) || '—'}</td>
                {row.months.map((v, m) => (
                  <td key={m} className={`${numCell} ${v > 0 ? barClass(segment.section, row) : ''}`} dir="ltr">{formatThousands(v)}</td>
                ))}
                <td className={`${numCell} font-bold text-content-strong`} dir="ltr">{formatThousands(row.total) || '—'}</td>
              </tr>
            );
          })}
          {segment.totals && <TotalsRows rows={allRows} label={isMain ? 'סה״כ צפי לחודש' : 'סה״כ צפי לחודש — עבודות נוספות'} />}
        </tbody>
      </table>
    </div>
  );
}

const CHANGE_LABEL: Record<BudgetChange['kind'], { text: string; cls: string }> = {
  added: { text: 'נוספה', cls: 'bg-success-soft text-success' },
  changed: { text: 'עודכנה', cls: 'bg-azure-100 text-azure-600' },
  removed: { text: 'ירדה', cls: 'bg-danger-soft text-danger' },
};

/** "+1,235" / "−300" / "ללא שינוי" — thousands of ₪. */
function deltaText(delta: number): string {
  if (Math.round(delta) === 0) return 'ללא שינוי';
  return `${delta > 0 ? '+' : '−'}${formatThousands(Math.abs(delta))}`;
}
const deltaClass = (delta: number) => (Math.round(delta) === 0 ? 'text-content-muted' : delta > 0 ? 'text-success' : 'text-danger');

function CompareBlock({ chunk, comparison, label, hasExtras }: { chunk: CompareChunk; comparison: BudgetComparison; label: string; hasExtras: boolean }) {
  const c = comparison;
  const delta = c.mainTotal - c.prevMainTotal;
  return (
    <div className="mt-2.5">
      <p className="h-[22px] text-[12px] font-bold text-primary flex items-center gap-2">
        <span className="inline-block w-[3px] h-3.5 bg-primary" />
        שינויים מול {label}
        {!chunk.table && <span className="font-normal text-content-muted">(המשך)</span>}
      </p>
      {chunk.table && (
        <>
          <p className="h-6 text-[11px] text-content-body flex items-center gap-4">
            <span>סה״כ בדוח הקודם: <b className="font-mono" dir="ltr">{formatILS(Math.round(c.prevMainTotal)) || '0 ₪'}</b></span>
            <span>סה״כ נוכחי: <b className="font-mono" dir="ltr">{formatILS(Math.round(c.mainTotal)) || '0 ₪'}</b></span>
            <span>שינוי: <b className={`font-mono ${deltaClass(delta)}`} dir="ltr">{Math.round(delta) === 0 ? 'ללא שינוי' : `${delta > 0 ? '+' : '−'}${formatILS(Math.round(Math.abs(delta)))}`}</b></span>
            {(hasExtras || c.prevExtraTotal > 0) && (
              <span className="text-content-muted">עבודות נוספות: <span className="font-mono" dir="ltr">{formatILS(Math.round(c.prevExtraTotal)) || '0 ₪'}</span> ← <span className="font-mono" dir="ltr">{formatILS(Math.round(c.extraTotal)) || '0 ₪'}</span></span>
            )}
          </p>
          <table className="w-full table-fixed border-collapse">
            <Cols />
            <tbody>
              <tr className="text-content-body">
                <td className={cellBase} colSpan={6}>דוח קודם — סה״כ צפי לחודש</td>
                {c.prevMonths.map((v, i) => <td key={i} className={numCell} dir="ltr">{formatThousands(v) || '—'}</td>)}
                <td className={`${numCell} font-bold`} dir="ltr">{formatThousands(c.prevMainTotal) || '0'}</td>
              </tr>
              <tr className="bg-primary-50 font-bold text-content-strong">
                <td className={cellBase} colSpan={6}>דוח נוכחי — סה״כ צפי לחודש</td>
                {c.months.map((v, i) => <td key={i} className={numCell} dir="ltr">{formatThousands(v) || '—'}</td>)}
                <td className={`${numCell} bg-primary text-white`} dir="ltr">{formatThousands(c.mainTotal) || '0'}</td>
              </tr>
              <tr>
                <td className={cellBase} colSpan={6}>שינוי</td>
                {c.months.map((v, i) => {
                  const d = v - c.prevMonths[i];
                  return <td key={i} className={`${numCell} ${deltaClass(d)} ${Math.round(d) === 0 ? '' : 'font-bold'}`} dir="ltr">{Math.round(d) === 0 ? '—' : deltaText(d)}</td>;
                })}
                <td className={`${numCell} font-bold ${deltaClass(delta)}`} dir="ltr">{deltaText(delta)}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
      <div className="mt-1.5">
        {c.changes.length === 0 && <p className="h-[19px] text-[11px] text-content-muted">אין שינוי בעבודות מאז הדוח הקודם.</p>}
        {chunk.changes.map((ch) => {
          const d = ch.total - ch.prev_total;
          return (
            <p key={ch.project_id} className="h-[19px] text-[11px] text-content-body flex items-center gap-2 whitespace-nowrap overflow-hidden">
              <span className={`inline-block w-11 text-center py-[2px] rounded-pill text-[9.5px] font-semibold ${CHANGE_LABEL[ch.kind].cls}`}>{CHANGE_LABEL[ch.kind].text}</span>
              <b className="text-content-strong">{ch.name}</b>
              <span className={`font-mono font-bold ${deltaClass(d)}`} dir="ltr">{Math.round(d) === 0 ? '' : deltaText(d)}</span>
              <span className="text-content-muted">{ch.details.join(' · ')}</span>
            </p>
          );
        })}
      </div>
    </div>
  );
}

export default function BudgetReportDocument({ snapshot, week, date, comparison = null, comparisonLabel = '' }: {
  snapshot: BudgetSnapshot;
  week: number | string;
  /** The date printed on the report — when it was saved, or today for the live one. */
  date: string;
  /** Changes since an earlier saved report (`compareBudgetSnapshots`), printed after the tables. */
  comparison?: BudgetComparison | null;
  /** How that earlier report is named in print, e.g. "דוח שבוע 3 מיום 27.11.2026". */
  comparisonLabel?: string;
}) {
  const pages = paginate(snapshot, comparison);
  const mainTotal = budgetSum(snapshot.main.map((r) => r.total));
  const ordersTotal = budgetSum(snapshot.main.filter((r) => r.status === BUDGET_ORDER_STATUS).map((r) => r.total));
  const extraTotal = budgetSum(snapshot.extra.map((r) => r.total));
  const allRows = [...snapshot.main, ...snapshot.extra];
  const heDate = new Date(date).toLocaleDateString('he-IL');

  const summary: { label: string; value: string; strong?: boolean }[] = [
    { label: `עבודות בדוח`, value: String(allRows.length) },
    { label: `סה״כ צפי ${snapshot.year} — הזמנות וגבוהה 100%`, value: formatILS(Math.round(mainTotal)) || '0 ₪', strong: true },
    { label: 'מתוכו הזמנות', value: formatILS(Math.round(ordersTotal)) || '0 ₪' },
  ];
  if (snapshot.extra.length) {
    summary.push({ label: 'עבודות נוספות', value: formatILS(Math.round(extraTotal)) || '0 ₪' });
    summary.push({ label: 'סה״כ כולל עבודות נוספות', value: formatILS(Math.round(mainTotal + extraTotal)) || '0 ₪', strong: true });
  }

  return (
    <div dir="rtl">
      {pages.map((page, pi) => (
        <div
          key={pi}
          data-budget-page
          className="bg-white mx-auto mb-4 shadow-md flex flex-col text-content-body"
          style={{ width: PAGE_W, height: PAGE_H, padding: '24px 28px' }}
        >
          {/* Header */}
          <div className="flex items-end justify-between border-b-[3px] border-primary pb-2.5">
            <div className="flex items-end gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="Fibertech" style={{ height: 40, objectFit: 'contain' }} />
              <div>
                <h1 className="text-[19px] font-extrabold text-primary leading-tight">{budgetReportTitle(week)}</h1>
                <p className="text-[11px] text-content-muted mt-0.5">צפי אספקות לשנת {snapshot.year} לפי חודשים · הסכומים באלפי ₪, לפני מע״מ</p>
              </div>
            </div>
            <div className="text-left text-[11px] text-content-muted leading-snug">
              <p>תאריך: <span dir="ltr">{heDate}</span></p>
              <p>עמוד {pi + 1} מתוך {pages.length}</p>
            </div>
          </div>

          {/* Summary + legend — first page only */}
          {pi === 0 && (
            <div className="flex items-stretch gap-2 mt-2.5">
              {summary.map((s) => (
                <div key={s.label} className={`flex-1 rounded-md px-3 py-1.5 ${s.strong ? 'bg-primary-50 border border-primary-100' : 'bg-neutral-50 border border-line-subtle'}`}>
                  <p className="text-[9.5px] text-content-muted font-semibold">{s.label}</p>
                  <p className={`text-[15px] font-bold font-mono ${s.strong ? 'text-primary' : 'text-content-strong'}`} dir="ltr">{s.value}</p>
                </div>
              ))}
              <div className="rounded-md px-3 py-1.5 border border-line-subtle flex flex-col justify-center gap-1 text-[9.5px] text-content-body">
                <span className="flex items-center gap-1.5"><span className="inline-block w-5 h-2.5 bg-success" /> הזמנה</span>
                <span className="flex items-center gap-1.5"><span className="inline-block w-5 h-2.5 bg-primary-100 border border-primary-100" /> גבוהה · 100%</span>
                {snapshot.extra.length > 0 && <span className="flex items-center gap-1.5"><span className="inline-block w-5 h-2.5 bg-warning-soft" /> עבודה נוספת</span>}
              </div>
            </div>
          )}

          {page.segments.map((segment, si) => (
            <SegmentTable key={si} segment={segment} allRows={segment.section === 'main' ? snapshot.main : snapshot.extra} year={snapshot.year} />
          ))}

          {page.grand && (
            <div className="mt-2.5">
              <table className="w-full table-fixed border-collapse">
                <Cols />
                <tbody>
                  <TotalsRows rows={allRows} label="סה״כ צפי לחודש — כולל עבודות נוספות" />
                </tbody>
              </table>
            </div>
          )}

          {page.compare && comparison && (
            <CompareBlock chunk={page.compare} comparison={comparison} label={comparisonLabel} hasExtras={snapshot.extra.length > 0} />
          )}

          <div className="mt-auto pt-2 flex justify-between text-[9px] text-neutral-400">
            <span>פיברטק תשתיות בע״מ · סכום חודשי = סך הפרויקט ÷ מספר חודשי האספקה</span>
            <span>הופק ממערכת FibertechOS</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Renders every report page of `root` into one landscape A4 PDF and downloads it. */
export async function downloadBudgetReportPdf(root: HTMLElement, fileName: string) {
  const pages = Array.from(root.querySelectorAll<HTMLElement>('[data-budget-page]'));
  if (pages.length === 0) return;
  const html2canvas = (await import('html2canvas')).default;
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4', compress: true });
  for (let i = 0; i < pages.length; i++) {
    const canvas = await html2canvas(pages[i], { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    if (i > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight(), undefined, 'FAST');
  }
  const url = URL.createObjectURL(pdf.output('blob'));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
