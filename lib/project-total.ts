// Project total ("סך הפרויקט") from marked quotes.
//
// A quote flagged `in_project_total` counts toward its project's total; when at
// least one is flagged, the DB trigger `sync_project_order_value` (migration
// 20261221_001) sets projects.order_value to the sum of the flagged quotes'
// net amounts and the typed number waits in projects.order_value_manual.
// `quoteNetILS` mirrors that SQL exactly, so the UI can show per-quote amounts
// that add up to the stored total.

export interface QuoteTotalFields {
  total_amount?: number | string | null;
  global_discount_pct?: number | string | null;
  discount_amount?: number | string | null;
  currency?: string | null;
  fx_rate?: number | string | null;
}

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};

/**
 * A quote's net amount in ILS, before VAT: the line total (total_amount — always
 * ILS) minus the % discount, minus the fixed discount (which is denominated in
 * the quote's own currency, so it is converted at the quote's locked rate).
 */
export function quoteNetILS(q: QuoteTotalFields): number {
  const foreign = (q.currency || 'ILS').toUpperCase() !== 'ILS';
  const net = num(q.total_amount) * (1 - num(q.global_discount_pct) / 100)
    - num(q.discount_amount) * (foreign ? num(q.fx_rate) : 1);
  return Math.max(0, net);
}

/** Sum of the flagged quotes' net amounts, rounded like the DB (2 decimals). */
export function markedQuotesTotal(quotes: (QuoteTotalFields & { in_project_total?: boolean | null })[]): number {
  const sum = quotes.filter((q) => q.in_project_total).reduce((s, q) => s + quoteNetILS(q), 0);
  return Math.round(sum * 100) / 100;
}
