/**
 * Technical-spec library (מאגר מפרטים טכניים) — `spec_library` table.
 *
 * One central row per data sheet keyed by family + DN/OD + PN + SN. A draft
 * quote's pipe lines are matched against it and the matching sheet is attached
 * to the quote automatically (as a project spec attachment + quote_drawings
 * link — the same path a hand-picked spec takes, so the PDF / public share
 * need no special handling).
 *
 * Only pipe-like lines are matched (pipe, rocker, jacking pipe): a rocker is a
 * short cut of the same pipe, so it shares the pipe's sheet. Couplings, bends,
 * flanges etc. are never auto-matched.
 */

export type SpecFamily = 'pipe' | 'jacking_pipe' | 'coupling' | 'other';

export const SPEC_FAMILY_LABELS: Record<SpecFamily, string> = {
  pipe: 'צינור',
  jacking_pipe: 'צינור דחיקה',
  coupling: 'מחבר / שרוול',
  other: 'אחר',
};

export const SPEC_MANUFACTURERS = ['Flowtite', 'Amiblu', 'Subor'];

export interface SpecLibraryRow {
  id: string;
  title: string;
  manufacturer: string | null;
  family: SpecFamily;
  dn: number | null;
  od: number | null;
  pn: number | string | null;
  sn: number | null;
  file_url: string;
  file_name: string;
  notes: string | null;
  active: boolean;
  created_at?: string;
}

/** Footer note printed on every spec page of a quote issued from this date on. */
export const SPEC_LENGTH_NOTE =
  'הערה: אורך היחידה המופיע במפרט זה הינו להמחשה בלבד. אורך היחידה המחייב הוא האורך הנקוב בטבלת הפריטים של הצעת מחיר זו.';
/** Quotes dated before this (already issued) keep printing exactly as sent. */
export const SPEC_LENGTH_NOTE_FROM = '2026-12-08';

export function showSpecLengthNote(quoteDate: Date): boolean {
  const iso = `${quoteDate.getFullYear()}-${String(quoteDate.getMonth() + 1).padStart(2, '0')}-${String(quoteDate.getDate()).padStart(2, '0')}`;
  return iso >= SPEC_LENGTH_NOTE_FROM;
}

const num = (v: any): number | null => {
  if (v == null || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return isNaN(n) ? null : n;
};
const intOf = (v: any): number | null => {
  if (v == null || v === '') return null;
  const n = parseInt(String(v).replace(/[^\d]/g, ''), 10);
  return isNaN(n) ? null : n;
};
/** SN written in kN/m² ("SN10") → N/m² (10000). */
const normSn = (v: number | null) => (v != null && v > 0 && v < 1000 ? v * 1000 : v);

/** Best-effort DN/OD/PN/SN + family from a data-sheet file name (same rules as the seed migration). */
export function parseSpecFileName(fileName: string): Pick<SpecLibraryRow, 'family' | 'manufacturer' | 'dn' | 'od' | 'pn' | 'sn'> {
  const n = fileName || '';
  const ft = n.match(/^(\d{3,4})_(\d{3,4})_(\d+(?:\.\d+)?)_(\d+)_/);
  const dn = ft ? intOf(ft[1]) : intOf(n.match(/DN\s*(\d+)/i)?.[1]);
  const od = ft ? intOf(ft[2]) : intOf(n.match(/OD\s*(\d+)/i)?.[1]);
  const pn = ft ? num(ft[3]) : num(n.match(/PN\s*0*(\d+(?:\.\d+)?)/i)?.[1]);
  const sn = normSn(ft ? intOf(ft[4]) : intOf(n.match(/SN\s*(\d[\d.,]*)/i)?.[1]));
  let family: SpecFamily;
  if (/jacking/i.test(n)) family = 'jacking_pipe';
  else if (/sleeve|coupling/i.test(n)) family = 'coupling';
  else if (/structural|analysis|חבישה|מגלש/i.test(n)) family = 'other';
  else if (ft || /(DN|OD)\s*\d/i.test(n)) family = 'pipe';
  else family = 'other';
  const manufacturer = /flowtite/i.test(n) ? 'Flowtite' : /amiblu/i.test(n) ? 'Amiblu' : /subor/i.test(n) ? 'Subor' : null;
  return { family, manufacturer, dn, od, pn, sn };
}

/** What a quote line needs a sheet for. `null` → the line isn't a pipe (no sheet expected). */
export interface SpecTarget {
  family: 'pipe' | 'jacking_pipe';
  size: number | null; // DN (pipe) / OD (jacking pipe, falls back to DN)
  pn: number | null;
  sn: number | null;
  /** Stable key for de-duplication: family|size|pn|sn */
  key: string;
  label: string;
}

export function quoteItemSpecTarget(item: { product_name?: string | null; dn_size?: any; pn?: any; sn?: any }): SpecTarget | null {
  const name = String(item.product_name || '');
  const t = name.toLowerCase();
  const isJacking = /jacking|דחיקה/.test(t);
  const isPipe = isJacking || /rocker|roker|רוקר|pipe|צינור|צנרת/.test(t);
  if (!isPipe) return null;
  // A coupling line that merely mentions the pipe ("coupling for pipe …") is
  // still a coupling — only treat it as a pipe when the pipe word comes first
  // or there is no coupling word at all.
  if (!isJacking && /coupling|מחבר|מצמד|sleeve/.test(t) && !/pipe with|צינור.*עם מחבר|צנרת.*כולל מחבר/.test(t)) {
    const pipeIdx = t.search(/rocker|roker|רוקר|pipe|צינור|צנרת/);
    const coupIdx = t.search(/coupling|מחבר|מצמד|sleeve/);
    if (coupIdx < pipeIdx) return null;
  }
  const family: SpecTarget['family'] = isJacking ? 'jacking_pipe' : 'pipe';
  const dn = intOf(item.dn_size) ?? intOf(name.match(/DN\s*(\d+)/i)?.[1]);
  const od = intOf(name.match(/OD\s*(\d+)/i)?.[1]) ?? intOf(name.match(/קוטר חיצוני\s*(\d+)/)?.[1]);
  const size = family === 'jacking_pipe' ? (od ?? dn) : (dn ?? intOf(name.match(/קוטר\s*(\d+)/)?.[1]));
  const pn = num(item.pn) ?? num(name.match(/\bPN\s*0*(\d+(?:[.,]\d+)?)/i)?.[1]);
  const sn = normSn(intOf(item.sn) ?? intOf(name.match(/\bSN\s*0*(\d+)/i)?.[1]));
  const label = `${SPEC_FAMILY_LABELS[family]} ${family === 'jacking_pipe' ? 'OD' : 'DN'}${size ?? '?'}${pn != null ? ` PN${pn}` : ''}${sn != null ? ` SN${sn.toLocaleString('en-US')}` : ''}`;
  return { family, size, pn, sn, key: `${family}|${size ?? ''}|${pn ?? ''}|${sn ?? ''}`, label };
}

/**
 * Best library sheet for a target, or null.
 * Size must match (DN, or OD for jacking pipe — DN/OD both accepted). PN and SN
 * must match exactly when the sheet states them; a sheet that leaves PN/SN
 * empty is a generic sheet for that size and matches any. The most specific
 * sheet wins (stated PN+SN beat a generic one); ties → manufacturer named in
 * the line, then the newest.
 */
export function matchLibrarySpec(target: SpecTarget, library: SpecLibraryRow[], productName = ''): SpecLibraryRow | null {
  if (target.size == null) return null;
  const pname = productName.toLowerCase();
  let best: { row: SpecLibraryRow; score: number } | null = null;
  for (const row of library) {
    if (!row.active || row.family !== target.family) continue;
    const sizeOk = row.dn === target.size || (row.od != null && row.od === target.size);
    if (!sizeOk) continue;
    const rowPn = num(row.pn);
    if (rowPn != null && rowPn !== target.pn) continue;
    if (row.sn != null && row.sn !== target.sn) continue;
    let score = (rowPn != null ? 2 : 0) + (row.sn != null ? 2 : 0);
    if (row.manufacturer && pname.includes(row.manufacturer.toLowerCase())) score += 1;
    if (!best || score > best.score || (score === best.score && (row.created_at || '') > (best.row.created_at || ''))) {
      best = { row, score };
    }
  }
  return best?.row ?? null;
}

export interface SpecMatchResult {
  /** Library sheets matched (unique). */
  matched: SpecLibraryRow[];
  /** Pipe specs in the quote with no sheet in the library. */
  missing: SpecTarget[];
}

export function matchQuoteItems(items: any[], library: SpecLibraryRow[], onlyKeys?: Set<string>): SpecMatchResult {
  const matched = new Map<string, SpecLibraryRow>();
  const missing = new Map<string, SpecTarget>();
  for (const it of items || []) {
    const target = quoteItemSpecTarget(it);
    if (!target) continue;
    if (onlyKeys && !onlyKeys.has(target.key)) continue;
    const row = matchLibrarySpec(target, library, it.product_name || '');
    if (row) matched.set(row.id, row);
    else missing.set(target.key, target);
  }
  return { matched: [...matched.values()], missing: [...missing.values()] };
}

export function specTargetKeys(items: any[]): Set<string> {
  const s = new Set<string>();
  for (const it of items || []) { const t = quoteItemSpecTarget(it); if (t) s.add(t.key); }
  return s;
}
