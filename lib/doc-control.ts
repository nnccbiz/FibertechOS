/**
 * Fibertech quality-system document control (ISO) for the printed quote.
 *
 * The quote ("סקר חוזה") is controlled form B-76. Every page footer of the
 * quote document — including the attached drawing/spec pages — prints the form
 * number and the edition that was in force ON THE QUOTE'S DATE (sent_at for an
 * issued quote, today for a draft), so a quote signed under edition 54 keeps
 * showing 54 after a newer edition is released.
 *
 * Releasing a new edition = append one row below (edition + effective date).
 * The git history of this file is the change record.
 */

export const QUOTE_FORM_NUMBER = 'B-76';

interface Edition {
  edition: number;
  /** Effective date, ISO yyyy-mm-dd. */
  effective: string;
}

// Oldest first. Edition 54's own predecessor (per the controlled form) is dated
// 15.12.2024 — kept as `FIRST_REPLACES` since its edition number isn't recorded.
const QUOTE_FORM_EDITIONS: Edition[] = [
  { edition: 54, effective: '2026-02-25' },
  { edition: 55, effective: '2026-12-06' },
];
const FIRST_REPLACES = '2024-12-15';

function isoLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** yyyy-mm-dd → dd.mm.yyyy (the format printed on the controlled form). */
function fmt(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

export interface FormEditionInfo {
  form: string;
  edition: number;
  date: string;          // dd.mm.yyyy
  replacesEdition: number | null;
  replacesDate: string;  // dd.mm.yyyy
}

/** The B-76 edition in force on `at` (falls back to the oldest known edition). */
export function quoteFormEdition(at: Date): FormEditionInfo {
  const day = isoLocal(at);
  let idx = 0;
  QUOTE_FORM_EDITIONS.forEach((e, i) => { if (e.effective <= day) idx = i; });
  const cur = QUOTE_FORM_EDITIONS[idx];
  const prev = idx > 0 ? QUOTE_FORM_EDITIONS[idx - 1] : null;
  return {
    form: QUOTE_FORM_NUMBER,
    edition: cur.edition,
    date: fmt(cur.effective),
    replacesEdition: prev ? prev.edition : null,
    replacesDate: fmt(prev ? prev.effective : FIRST_REPLACES),
  };
}

/** One-line footer label, e.g. "טופס B-76 | מהדורה 55 | 06.12.2026 | מחליף מהדורה 54 מיום 25.02.2026". */
export function quoteFormLabel(at: Date): string {
  const e = quoteFormEdition(at);
  const replaces = e.replacesEdition != null
    ? `מחליף מהדורה ${e.replacesEdition} מיום ${e.replacesDate}`
    : `מחליף את: ${e.replacesDate}`;
  return `טופס ${e.form} | מהדורה ${e.edition} | ${e.date} | ${replaces}`;
}
