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
 *
 * Jacking pipes are matched on OD + jacking force (JF) + SN with tolerances —
 * each sheet is a project-specific ISO 25780 analysis, and quote lines carry
 * rounded figures ("OD2555 … SN20.000 JF 1050 Ton" vs the sheet's OD2550,
 * SN22000, 1048 t). See matchLibrarySpec.
 */

export type SpecFamily = 'pipe' | 'jacking_pipe' | 'relining_pipe' | 'coupling' | 'other';

export const SPEC_FAMILY_LABELS: Record<SpecFamily, string> = {
  pipe: 'צינור',
  jacking_pipe: 'צינור דחיקה',
  relining_pipe: 'צינור השחלה',
  coupling: 'מחבר / שרוול',
  other: 'אחר',
};

export const SPEC_MANUFACTURERS = ['Flowtite', 'Amiblu', 'Hobas'];

export interface SpecLibraryRow {
  id: string;
  title: string;
  manufacturer: string | null;
  family: SpecFamily;
  dn: number | null;
  od: number | null;
  pn: number | string | null;
  sn: number | null;
  /** Permissible jacking force, metric tons (jacking pipes only). */
  jacking_force_t: number | null;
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

/** "JF 350 Ton" / "JF350" / "J500" / "JF 3190 kN" / "JK2550 kN" → metric tons (kN ÷ 9.80665). */
export function parseJackingForce(text: string): number | null {
  const m = String(text || '').match(/\bJ[FK]?\s*:?\s*(\d+(?:[.,]\d+)?)\s*(kn|ton|tons|t)?\b/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  if (isNaN(v) || v <= 0) return null;
  return /kn/i.test(m[2] || '') ? Math.round(v / 9.80665) : v;
}

/** Relining / sliplining pipe (צינור השחלה) — incl. the common "Reilining" misspelling. */
const RELINING_RE = /re-?i?lining|slip-?lining|השחל/i;

/** Jacking tolerances — OD in mm, SN relative to the line's value. */
const JACK_OD_TOL_MM = 5;
const JACK_SN_TOL = 0.1;
/** The sheet's permissible force must cover the line's (3% slack for rounding: 1050 t ↔ 1048 t). */
const JACK_JF_SLACK = 0.97;

/** Best-effort DN/OD/PN/SN + family from a data-sheet file name (same rules as the seed migration). */
export function parseSpecFileName(fileName: string): Pick<SpecLibraryRow, 'family' | 'manufacturer' | 'dn' | 'od' | 'pn' | 'sn' | 'jacking_force_t'> {
  const n = fileName || '';
  const ft = n.match(/^(\d{3,4})_(\d{3,4})_(\d+(?:\.\d+)?)_(\d+)_/);
  const dn = ft ? intOf(ft[1]) : intOf(n.match(/DN\s*(\d+)/i)?.[1]);
  const od = ft ? intOf(ft[2]) : intOf(n.match(/OD\s*(\d+)/i)?.[1]);
  const pn = ft ? num(ft[3]) : num(n.match(/PN\s*0*(\d+(?:\.\d+)?)/i)?.[1]);
  const sn = normSn(ft ? intOf(ft[4]) : intOf(n.match(/SN\s*(\d[\d.,]*)/i)?.[1]));
  let family: SpecFamily;
  if (RELINING_RE.test(n)) family = 'relining_pipe';
  else if (/jacking|\bJF\s*:?\s*\d|structural|25780/i.test(n)) family = 'jacking_pipe';
  else if (/sleeve|coupling/i.test(n)) family = 'coupling';
  else if (/חבישה|מגלש/i.test(n)) family = 'other';
  else if (ft || /(DN|OD)\s*\d/i.test(n)) family = 'pipe';
  else family = 'other';
  const manufacturer = /flowtite/i.test(n) ? 'Flowtite' : /amiblu/i.test(n) ? 'Amiblu' : /hobas/i.test(n) ? 'Hobas' : null;
  const jacking_force_t = family === 'jacking_pipe' ? parseJackingForce(n) : null;
  return { family, manufacturer, dn, od, pn, sn, jacking_force_t };
}

/** What a quote line needs a sheet for. `null` → the line isn't a pipe (no sheet expected). */
export interface SpecTarget {
  family: 'pipe' | 'jacking_pipe' | 'relining_pipe';
  size: number | null; // DN (pipe / relining) / OD (jacking pipe, falls back to DN)
  pn: number | null;
  sn: number | null;
  /** Required jacking force in tons (jacking lines only). */
  jf: number | null;
  /** Stable key for de-duplication: family|size|pn|sn|jf */
  key: string;
  label: string;
}

export function quoteItemSpecTarget(item: { product_name?: string | null; dn_size?: any; pn?: any; sn?: any }): SpecTarget | null {
  const name = String(item.product_name || '');
  const t = name.toLowerCase();
  const isJacking = /jacking|דחיקה/.test(t);
  const isRelining = !isJacking && RELINING_RE.test(t);
  const isPipe = isJacking || isRelining || /rocker|roker|רוקר|pipe|צינור|צנרת/.test(t);
  if (!isPipe) return null;
  // A coupling line that merely mentions the pipe ("coupling for pipe …") is
  // still a coupling — only treat it as a pipe when the pipe word comes first
  // or there is no coupling word at all.
  if (!isJacking && /coupling|מחבר|מצמד|sleeve/.test(t) && !/pipe with|צינור.*עם מחבר|צנרת.*כולל מחבר/.test(t)) {
    const pipeIdx = t.search(/rocker|roker|רוקר|pipe|צינור|צנרת/);
    const coupIdx = t.search(/coupling|מחבר|מצמד|sleeve/);
    if (coupIdx < pipeIdx) return null;
  }
  const family: SpecTarget['family'] = isJacking ? 'jacking_pipe' : isRelining ? 'relining_pipe' : 'pipe';
  const dn = intOf(item.dn_size) ?? intOf(name.match(/DN\s*(\d+)/i)?.[1]);
  const od = intOf(name.match(/OD\s*(\d+)/i)?.[1]) ?? intOf(name.match(/קוטר חיצוני\s*(\d+)/)?.[1]);
  const size = family === 'jacking_pipe' ? (od ?? dn) : (dn ?? intOf(name.match(/קוטר\s*(\d+)/)?.[1]));
  const pn = num(item.pn) ?? num(name.match(/\bPN\s*0*(\d+(?:[.,]\d+)?)/i)?.[1]);
  const sn = normSn(intOf(item.sn) ?? intOf(name.match(/\bSN\s*0*(\d+)/i)?.[1]));
  const jf = family === 'jacking_pipe' ? parseJackingForce(name) : null;
  const label = `${SPEC_FAMILY_LABELS[family]} ${family === 'jacking_pipe' ? 'OD' : 'DN'}${size ?? '?'}${pn != null ? ` PN${pn}` : ''}${sn != null ? ` SN${sn.toLocaleString('en-US')}` : ''}${jf != null ? ` JF${jf}t` : ''}`;
  return { family, size, pn, sn, jf, key: `${family}|${size ?? ''}|${pn ?? ''}|${sn ?? ''}|${jf ?? ''}`, label };
}

/**
 * Best library sheet for a target, or null.
 * Pipe: size must match (DN, or OD). PN and SN must match exactly when the
 * sheet states them; a sheet that leaves PN/SN empty is a generic sheet for
 * that size and matches any. The most specific sheet wins (stated PN+SN beat a
 * generic one); ties → manufacturer named in the line, then the newest.
 * Jacking pipe: see matchJackingSpec.
 */
export function matchLibrarySpec(target: SpecTarget, library: SpecLibraryRow[], productName = ''): SpecLibraryRow | null {
  if (target.size == null) return null;
  if (target.family === 'jacking_pipe') return matchJackingSpec(target, library);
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

/**
 * Jacking pipe: OD within ±5 mm (or the nominal DN exactly); SN within ±10%
 * when both state it; PN only when both state it; the sheet's permissible
 * jacking force must cover the line's requirement. Among candidates the one
 * whose force is closest above the requirement wins, then the closest SN.
 */
function matchJackingSpec(target: SpecTarget, library: SpecLibraryRow[]): SpecLibraryRow | null {
  const size = target.size!;
  let best: { row: SpecLibraryRow; jfGap: number; snGap: number } | null = null;
  for (const row of library) {
    if (!row.active || row.family !== 'jacking_pipe') continue;
    const odOk = row.od != null ? Math.abs(row.od - size) <= JACK_OD_TOL_MM : row.dn === size;
    if (!odOk && row.dn !== size) continue;
    const rowPn = num(row.pn);
    if (rowPn != null && target.pn != null && rowPn !== target.pn) continue;
    if (row.sn != null && target.sn != null && Math.abs(row.sn - target.sn) > target.sn * JACK_SN_TOL) continue;
    const rowJf = num(row.jacking_force_t);
    if (rowJf != null && target.jf != null && rowJf < target.jf * JACK_JF_SLACK) continue;
    const jfGap = rowJf != null && target.jf != null ? Math.abs(rowJf - target.jf) : Infinity;
    const snGap = row.sn != null && target.sn != null ? Math.abs(row.sn - target.sn) : Infinity;
    if (!best || jfGap < best.jfGap || (jfGap === best.jfGap && snGap < best.snGap)) best = { row, jfGap, snGap };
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

/** Marker prefixed to the notes of a sheet read automatically and awaiting the user's review. */
export const SPEC_REVIEW_PREFIX = 'לבדיקה — ';

const FAMILIES: SpecFamily[] = ['pipe', 'jacking_pipe', 'relining_pipe', 'coupling', 'other'];

/**
 * Merge what Gemini read off a data sheet (`/api/ai` mode `spec_meta`) over the
 * file-name guess. The sheet wins wherever it stated a value; the file name
 * fills only what the sheet left blank. Returns the row fields + whether the
 * sheet should stay out of the library (not a spec / project-specific).
 */
export function mergeSpecMeta(
  ai: any,
  fromName: ReturnType<typeof parseSpecFileName>,
): { fields: Pick<SpecLibraryRow, 'family' | 'manufacturer' | 'dn' | 'od' | 'pn' | 'sn' | 'jacking_force_t'> & { title: string | null; notes: string | null }; exclude: string | null } {
  const a = ai && typeof ai === 'object' ? ai : {};
  const family: SpecFamily = FAMILIES.includes(a.family) ? a.family : fromName.family;
  const manufacturer = typeof a.manufacturer === 'string' && a.manufacturer.trim() && a.manufacturer !== 'אחר'
    ? a.manufacturer.trim() : fromName.manufacturer;
  // AI values arrive as JSON numbers, or strings like "617.0" / "10,000".
  const val = (v: any): number | null => {
    if (v == null || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[\s,]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const intOr = (v: any, fb: number | null) => { const n = val(v); return n != null ? Math.round(n) : fb; };
  const numOr = (v: any, fb: number | null) => val(v) ?? fb;
  const sn = normSn(intOr(a.sn, fromName.sn));
  const fields = {
    family,
    manufacturer,
    dn: intOr(a.dn, fromName.dn),
    od: intOr(a.od, fromName.od),
    pn: numOr(a.pn, num(fromName.pn)),
    sn,
    jacking_force_t: family === 'jacking_pipe' ? numOr(a.jacking_force_t, fromName.jacking_force_t) : null,
    title: typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 200) : null,
    notes: typeof a.notes === 'string' && a.notes.trim() ? a.notes.trim().slice(0, 500) : null,
  };
  let exclude: string | null = null;
  if (a.is_spec === false) exclude = 'לא זוהה כמפרט טכני';
  else if (typeof a.project_name === 'string' && a.project_name.trim()) exclude = `חישוב לפרויקט ${a.project_name.trim().slice(0, 80)} — לא מתאים למאגר`;
  else if (/subor/i.test(manufacturer || '')) exclude = 'Subor — לא בשימוש';
  return { fields, exclude };
}
