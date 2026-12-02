/** Disclaimer templates per product type */
export const DISCLAIMER_TEMPLATES: Record<string, { label: string; text: string }> = {
  grp_pipe: {
    label: 'צנרת GRP הטמנה',
    text: `• המחירים אינם כוללים מע"מ.\n• תוקף ההצעה 7 ימים מתאריך ההצעה.\n• המוצר מסופק בשער מפעל פיברטק.\n• זמני אספקה: בהתאם ללוח הזמנים המוסכם.\n• תנאי תשלום כמפורט בהצעה.`,
  },
  grp_push: {
    label: 'צנרת GRP דחיקה',
    text: `• המחירים אינם כוללים מע"מ.\n• תוקף ההצעה 7 ימים מתאריך ההצעה.\n• המוצר מסופק בשער מפעל פיברטק.\n• הצינורות מותאמים לדחיקה (Jacking Pipes) בהתאם לדרישות הפרויקט.\n• נדרש פיקוח שדה מטעם פיברטק בעת ההתקנה.\n• תנאי תשלום כמפורט בהצעה.`,
  },
  grp_sleeve: {
    label: 'צנרת GRP השחלה',
    text: `• המחירים אינם כוללים מע"מ.\n• תוקף ההצעה 7 ימים מתאריך ההצעה.\n• המוצר מסופק בשער מפעל פיברטק.\n• הצינורות מותאמים להשחלה בשרוול קיים.\n• נדרשת בדיקת מצב השרוול הקיים טרם ההזמנה.\n• תנאי תשלום כמפורט בהצעה.`,
  },
  accessories: {
    label: 'אביזרים',
    text: `• המחירים אינם כוללים מע"מ.\n• תוקף ההצעה 7 ימים מתאריך ההצעה.\n• המוצר מסופק בשער מפעל פיברטק.\n• האביזרים מיוצרים בהתאם למפרט הטכני המצורף.\n• זמני אספקה: בהתאם לסוג האביזר וכמות.\n• תנאי תשלום כמפורט בהצעה.`,
  },
  lubricants: {
    label: 'חומרי סיכה',
    text: `• המחירים אינם כוללים מע"מ.\n• תוקף ההצעה 7 ימים מתאריך ההצעה.\n• המוצר מסופק בשער מפעל פיברטק.\n• חומרי הסיכה מותאמים לצנרת GRP.\n• יש לאחסן במקום יבש ומוצל.\n• תנאי תשלום כמפורט בהצעה.`,
  },
};

export const DISCLAIMER_TYPES = Object.entries(DISCLAIMER_TEMPLATES).map(([key, val]) => ({
  value: key,
  label: val.label,
}));

/**
 * Currency-peg sentence for a quote whose prices track a Bank-of-Israel rate.
 * It lives INSIDE the editable legal notes (quotes.disclaimer_text) — added when
 * the quote is created / re-linked to a foreign-currency cost input / refreshed
 * from the template — so the user can edit or delete it like any other bullet.
 * The quote document never appends it on its own.
 */
export function currencyPegNote(currency: string | null | undefined): string | null {
  const c = (currency || '').toUpperCase();
  if (c === 'USD') return 'המחירים בהצעה זו צמודים לשער הדולר האמריקאי (USD) של בנק ישראל.';
  if (c === 'EUR') return 'המחירים בהצעה זו צמודים לשער האירו (EUR) של בנק ישראל.';
  if (c === 'GBP') return 'המחירים בהצעה זו צמודים לשער הליש"ט (GBP) של בנק ישראל.';
  return null;
}

/** Append the peg bullet to a notes text (once — no-op when a peg line is already there or the currency is ILS). */
export function withCurrencyPegNote(text: string | null | undefined, currency: string | null | undefined): string {
  const base = text || '';
  const note = currencyPegNote(currency);
  if (!note || /צמודים לשער/.test(base)) return base;
  return base.trim() ? `${base.replace(/\s+$/, '')}\n• ${note}` : `• ${note}`;
}
