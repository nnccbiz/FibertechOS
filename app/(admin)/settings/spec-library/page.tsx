'use client';

/**
 * Technical-spec library (מאגר מפרטים טכניים). One row per data sheet, keyed by
 * family + DN/OD + PN + SN — a draft quote auto-attaches the sheet matching
 * each pipe line (lib/spec-library.ts). Cells are edited in place; a sheet is
 * never deleted, only marked inactive (it may back attachments of issued
 * quotes). Upload (button or drag-and-drop anywhere on the page) parses
 * DN/OD/PN/SN/JF from the file name for review. Jacking pipes also carry the
 * permissible jacking force (JF, tons) — they are matched on OD + JF + SN.
 * RLS: read with projects/marketing view, write with projects or settings edit.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { usePermissions } from '@/lib/auth/permissions-context';
import Icon from '@/components/ui/Icon';
import EditableCell from '@/components/ui/EditableCell';
import { safeExt, filesFromDrop, materializeFiles, EMPTY_DROP_HINT } from '@/lib/dropped-files';
import {
  SPEC_FAMILY_LABELS, SPEC_MANUFACTURERS, SPEC_REVIEW_PREFIX, mergeSpecMeta, parseSpecFileName,
  type SpecFamily, type SpecLibraryRow,
} from '@/lib/spec-library';

const FAMILY_OPTIONS = (Object.keys(SPEC_FAMILY_LABELS) as SpecFamily[]).map((f) => ({ value: f, label: SPEC_FAMILY_LABELS[f] }));
const MANUFACTURER_OPTIONS = [{ value: '', label: '—' }, ...SPEC_MANUFACTURERS.map((m) => ({ value: m, label: m }))];
/** Keep a legacy value (e.g. a deactivated Subor sheet) visible in its own select. */
const manufacturerOptions = (current: string | null) =>
  current && !SPEC_MANUFACTURERS.includes(current) ? [...MANUFACTURER_OPTIONS, { value: current, label: current }] : MANUFACTURER_OPTIONS;
const NUMERIC_FIELDS = new Set(['dn', 'od', 'pn', 'sn', 'jacking_force_t']);
const DECIMAL_FIELDS = new Set(['pn', 'jacking_force_t']);
const ACCEPTED = /\.(pdf|png|jpe?g)$/i;
/** /api/ai caps the body at 10MB; base64 adds ~33%. Bigger sheets keep the file-name guess. */
const MAX_AI_BYTES = 7 * 1024 * 1024;
const isPendingReview = (r: SpecLibraryRow) => !r.active && (r.notes || '').startsWith(SPEC_REVIEW_PREFIX);

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const norm = (s: any) => String(s ?? '').trim().toLowerCase();
const MATCHED_FAMILIES = new Set<SpecFamily>(['pipe', 'jacking_pipe', 'relining_pipe']);

/** Column-filter keys. Select columns filter on an exact value; text columns on "contains". */
type FilterKey = 'title' | 'family' | 'manufacturer' | 'dn' | 'od' | 'pn' | 'sn' | 'jacking_force_t' | 'notes';
const SELECT_FILTERS: FilterKey[] = ['family', 'manufacturer', 'dn', 'od', 'pn', 'sn', 'jacking_force_t'];
const EMPTY = '__empty__';
const cellKey = (r: SpecLibraryRow, k: FilterKey): string => {
  const v = (r as any)[k];
  return v == null || v === '' ? EMPTY : String(Number.isFinite(Number(v)) && k !== 'family' && k !== 'manufacturer' ? Number(v) : v);
};
const filterLabel = (k: FilterKey, v: string) => {
  if (v === EMPTY) return '(ריק)';
  if (k === 'family') return SPEC_FAMILY_LABELS[v as SpecFamily] || v;
  if (k === 'sn') return Number(v).toLocaleString('en-US');
  return v;
};

export default function SpecLibraryPage() {
  const supabase = createClient();
  const { canAccess } = usePermissions();
  const canEdit = canAccess('projects', 'edit') || canAccess('settings', 'edit');
  const [rows, setRows] = useState<SpecLibraryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  /** Select columns hold a multi-select (row matches ANY picked value); text columns a "contains" string. */
  const [filters, setFilters] = useState<Partial<Record<FilterKey, string | string[]>>>({});
  const setFilter = (k: FilterKey, v: string | string[]) => setFilters((f) => {
    const n = { ...f };
    if (Array.isArray(v) ? v.length : v) n[k] = v; else delete n[k];
    return n;
  });
  const activeFilterCount = Object.keys(filters).length;
  const [showInactive, setShowInactive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState('');
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);

  async function load() {
    const { data, error } = await supabase.from('spec_library').select('*');
    if (error) alert('שגיאה בטעינת המאגר: ' + error.message);
    setRows((data as SpecLibraryRow[]) || []);
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const sorted = useMemo(() => {
    const t = norm(q);
    const famOrder = (f: string) => ['pipe', 'relining_pipe', 'jacking_pipe', 'coupling', 'other'].indexOf(f);
    return rows
      .filter((r) => (Object.entries(filters) as [FilterKey, string | string[]][]).every(([k, v]) =>
        Array.isArray(v) ? v.includes(cellKey(r, k)) : norm(k === 'title' ? `${r.title} ${r.file_name}` : (r as any)[k]).includes(norm(v))))
      .filter((r) => !t || [r.title, r.file_name, r.manufacturer, r.notes, r.dn && `dn${r.dn}`, r.od && `od${r.od}`, r.pn && `pn${r.pn}`, r.sn && `sn${r.sn}`, r.jacking_force_t && `jf${r.jacking_force_t}`]
        .some((v) => norm(v).includes(t)))
      .sort((a, b) => famOrder(a.family) - famOrder(b.family)
        || ((a.dn ?? a.od ?? 0) - (b.dn ?? b.od ?? 0))
        || ((Number(a.pn) || 0) - (Number(b.pn) || 0))
        || ((a.sn ?? 0) - (b.sn ?? 0)));
  }, [rows, q, filters]);

  /** Distinct values per select-filter column (over all rows, so a filter never hides its own options). */
  const filterOptions = useMemo(() => {
    const out = {} as Record<FilterKey, string[]>;
    for (const k of SELECT_FILTERS) {
      const set = new Set(rows.map((r) => cellKey(r, k)));
      out[k] = [...set].sort((a, b) => {
        if (a === EMPTY) return 1; if (b === EMPTY) return -1;
        const na = Number(a), nb = Number(b);
        return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : filterLabel(k, a).localeCompare(filterLabel(k, b), 'he');
      });
    }
    return out;
  }, [rows]);
  const active = sorted.filter((r) => r.active);
  const pending = sorted.filter(isPendingReview);
  const inactive = sorted.filter((r) => !r.active && !isPendingReview(r));

  async function saveField(r: SpecLibraryRow, field: string, raw: string): Promise<string | null> {
    let value: any = raw.trim() || null;
    if (field === 'title' && !value) return 'שם המפרט הוא שדה חובה';
    if (value != null && NUMERIC_FIELDS.has(field)) {
      const n = DECIMAL_FIELDS.has(field) ? parseFloat(String(value).replace(',', '.')) : parseInt(String(value).replace(/[^\d]/g, ''), 10);
      if (isNaN(n)) return 'יש להזין מספר';
      value = field === 'sn' && n > 0 && n < 1000 ? n * 1000 : n; // SN10 → 10000
    }
    const { error } = await supabase.from('spec_library').update({ [field]: value }).eq('id', r.id);
    if (error) return error.message;
    setRows((list) => list.map((o) => (o.id === r.id ? { ...o, [field]: value } : o)));
    return null;
  }

  async function toggleActive(r: SpecLibraryRow) {
    const next = !r.active;
    if (next && MATCHED_FAMILIES.has(r.family) && r.dn == null && r.od == null) {
      alert('כדי שהמפרט ישמש לזיהוי אוטומטי יש להזין קודם DN או OD.');
      return;
    }
    // Approving a sheet read automatically drops the "לבדיקה" marker from its notes.
    const patch: Partial<SpecLibraryRow> = { active: next };
    if (next && (r.notes || '').startsWith(SPEC_REVIEW_PREFIX)) patch.notes = r.notes!.slice(SPEC_REVIEW_PREFIX.length).trim() || null;
    const { error } = await supabase.from('spec_library').update(patch).eq('id', r.id);
    if (error) { alert('שגיאה בשמירה: ' + error.message); return; }
    setRows((list) => list.map((o) => (o.id === r.id ? { ...o, ...patch } : o)));
  }

  function openFile(path: string) {
    // Open synchronously in the click handler so Safari keeps the user gesture.
    const w = window.open('about:blank', '_blank');
    supabase.storage.from('project-files').createSignedUrl(path, 3600).then(({ data, error }) => {
      if (error || !data?.signedUrl) { w?.close(); alert('לא הצלחתי לפתוח את הקובץ: ' + (error?.message || '')); return; }
      if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
    });
  }

  async function upload(fileList: FileList | File[] | null) {
    const all = Array.from(fileList || []); // snapshot before the input is cleared
    const files = all.filter((f) => ACCEPTED.test(f.name) || /^(application\/pdf|image\/(png|jpe?g))$/.test(f.type));
    const skipped = all.filter((f) => !files.includes(f)).map((f) => f.name);
    if (skipped.length) alert('קבצים שלא נקלטו (רק PDF / PNG / JPG):\n' + skipped.join('\n'));
    if (!files.length) return;
    setUploading(true);
    const { data: { user } } = await supabase.auth.getUser();
    const failed: string[] = [];
    let unread = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setProgress(`מעלה וקורא את המפרט ${i + 1}/${files.length}…`);
      const path = `spec-library/${crypto.randomUUID()}.${safeExt(file)}`;
      const { error: upErr } = await supabase.storage.from('project-files').upload(path, file, { contentType: file.type || undefined });
      if (upErr) { failed.push(`${file.name}: ${upErr.message}`); continue; }
      const fromName = parseSpecFileName(file.name);
      // Read the sheet itself (Gemini Pro). On any failure the file-name guess stays.
      let ai: any = null;
      if (file.size <= MAX_AI_BYTES) {
        try {
          const base64 = await fileToBase64(file);
          const mimeType = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg');
          const res = await fetch('/api/ai', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'spec_meta', files: [{ base64, mimeType, name: file.name }] }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json?.spec) ai = json.spec;
        } catch { /* fall back to the file name */ }
      }
      if (!ai) unread++;
      const { fields, exclude } = mergeSpecMeta(ai, fromName);
      const noteParts = [
        ai ? null : 'הקריאה האוטומטית לא הצליחה — הערכים לפי שם הקובץ',
        exclude,
        fields.notes,
      ].filter(Boolean);
      const { title, notes: _n, ...rest } = fields;
      const { error: insErr } = await supabase.from('spec_library').insert({
        title: title || file.name.replace(/\.[A-Za-z0-9]+$/, ''),
        ...rest,
        notes: SPEC_REVIEW_PREFIX + (noteParts.join(' · ') || 'אמת את הערכים מול המפרט'),
        file_url: path,
        file_name: file.name,
        // Never straight into auto-attach: the user confirms the values first.
        active: false,
        created_by: user?.id || null,
      });
      if (insErr) {
        failed.push(`${file.name}: ${insErr.message}`);
        await supabase.storage.from('project-files').remove([path]);
      }
    }
    setUploading(false);
    setProgress('');
    await load();
    const ok = files.length - failed.length;
    const msg = [
      ok ? `${ok} מפרטים נקלטו ומחכים לבדיקה בראש הדף${unread ? ` (${unread} לא נקראו אוטומטית — מולאו לפי שם הקובץ)` : ''}.` : '',
      failed.length ? 'חלק מהקבצים לא נשמרו:\n' + failed.join('\n') : '',
    ].filter(Boolean).join('\n\n');
    if (failed.length) alert(msg); else if (ok) toast.show(msg, { variant: 'success' });
  }

  // ── Drag-and-drop anywhere on the page (same pattern as the cost-input cards) ──
  const canDrop = canEdit && !uploading;
  function onDragEnter(e: React.DragEvent) {
    if (!canDrop || !e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  }
  function onDragOver(e: React.DragEvent) {
    if (!canDrop || !e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
  function onDragLeave(e: React.DragEvent) {
    if (!canDrop || !e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  }
  async function onDrop(e: React.DragEvent) {
    if (!canDrop || !e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const files = filesFromDrop(e.dataTransfer);
    if (!files.length) { alert(`הגרירה לא העבירה קובץ. ${EMPTY_DROP_HINT}`); return; }
    // Read the bytes NOW — WebKit invalidates cross-app drag blobs fast.
    const { stable, empty } = await materializeFiles(files);
    if (empty.length) alert(`הקבצים הבאים הגיעו ריקים מהגרירה: ${empty.join(', ')}. ${EMPTY_DROP_HINT}`);
    if (stable.length) await upload(stable);
  }

  const num = (r: SpecLibraryRow, field: 'dn' | 'od' | 'pn' | 'sn' | 'jacking_force_t') => (
    <EditableCell
      value={r[field] != null ? String(r[field]) : ''}
      display={r[field] != null ? (field === 'sn' ? Number(r[field]).toLocaleString('en-US') : String(r[field])) : ''}
      type="number" ltr width="w-20" canEdit={canEdit}
      onSave={(v) => saveField(r, field, v)}
    />
  );

  function row(r: SpecLibraryRow) {
    const incomplete = MATCHED_FAMILIES.has(r.family) && r.dn == null && r.od == null;
    return (
      <tr key={r.id} className={`border-b border-line-subtle align-top ${r.active ? '' : 'text-content-muted bg-neutral-50'}`}>
        <td className="py-2 px-3">
          <div className="flex items-start gap-1.5">
            <button onClick={() => openFile(r.file_url)} className="text-azure hover:text-azure-600 shrink-0 mt-0.5" title={`פתח: ${r.file_name}`}>
              <Icon name="spec" size={16} />
            </button>
            <EditableCell value={r.title} ltr width="w-80" canEdit={canEdit} onSave={(v) => saveField(r, 'title', v)} />
          </div>
        </td>
        <td className="py-2 px-3 text-center">
          <EditableCell value={r.family} display={SPEC_FAMILY_LABELS[r.family]} type="select" options={FAMILY_OPTIONS}
            canEdit={canEdit} onSave={(v) => saveField(r, 'family', v)} />
        </td>
        <td className="py-2 px-3 text-center">
          <EditableCell value={r.manufacturer || ''} type="select" options={manufacturerOptions(r.manufacturer)}
            canEdit={canEdit} onSave={(v) => saveField(r, 'manufacturer', v)} />
        </td>
        <td className="py-2 px-3 font-mono text-center">{num(r, 'dn')}</td>
        <td className="py-2 px-3 font-mono text-center">{num(r, 'od')}</td>
        <td className="py-2 px-3 font-mono text-center">{num(r, 'pn')}</td>
        <td className="py-2 px-3 font-mono text-center">{num(r, 'sn')}</td>
        <td className="py-2 px-3 font-mono text-center">
          {r.family === 'jacking_pipe' ? num(r, 'jacking_force_t') : <span className="text-neutral-300">—</span>}
        </td>
        <td className="py-2 px-3">
          <EditableCell value={r.notes || ''} width="w-56" placeholder="הערה" canEdit={canEdit} onSave={(v) => saveField(r, 'notes', v)} />
          {incomplete && <div className="text-[11px] text-warning mt-0.5">חסר DN/OD — לא ישמש לזיהוי</div>}
        </td>
        <td className="py-2 px-3 text-center">
          {canEdit && isPendingReview(r) ? (
            <div className="flex flex-col items-center gap-1">
              <button onClick={() => toggleActive(r)}
                className="text-xs px-2 py-0.5 rounded-pill border border-success text-white bg-success hover:opacity-90 whitespace-nowrap"
                title="הערכים נבדקו מול המפרט — הוסף למאגר הפעיל">
                אשר והפעל
              </button>
              <button onClick={() => saveField(r, 'notes', (r.notes || '').slice(SPEC_REVIEW_PREFIX.length))}
                className="text-[11px] text-content-muted hover:text-content-strong whitespace-nowrap" title="השאר מחוץ למאגר הפעיל">
                השאר לא פעיל
              </button>
            </div>
          ) : canEdit ? (
            <button onClick={() => toggleActive(r)}
              className={`text-xs px-2 py-0.5 rounded-pill border ${r.active ? 'border-success text-success bg-success-soft hover:bg-neutral-100' : 'border-line-strong text-content-muted hover:bg-success-soft hover:text-success'}`}
              title={r.active ? 'סמן כלא פעיל' : 'החזר לפעיל'}>
              {r.active ? 'פעיל' : 'לא פעיל'}
            </button>
          ) : (
            <span className={`text-xs ${r.active ? 'text-success' : 'text-content-muted'}`}>{r.active ? 'פעיל' : 'לא פעיל'}</span>
          )}
        </td>
      </tr>
    );
  }

  const th = 'py-2 px-3 font-medium align-bottom';
  const selectFilter = (k: FilterKey) => (
    <MultiFilter options={filterOptions[k] || []} label={(v) => filterLabel(k, v)}
      value={(filters[k] as string[] | undefined) ?? []} onChange={(v) => setFilter(k, v)} />
  );
  const textFilter = (k: FilterKey, ph: string) => (
    <input value={(filters[k] as string | undefined) ?? ''} onChange={(e) => setFilter(k, e.target.value)} placeholder={ph}
      className={`w-full border rounded px-1.5 py-0.5 text-[12px] font-normal focus:outline-none focus:border-primary ${filters[k] ? 'border-primary' : 'border-line-subtle'}`} />
  );
  const head = (
    <thead>
      <tr className="bg-neutral-50 text-content-muted text-xs">
        <th className={`${th} text-right`}>מפרט</th>
        <th className={`${th} text-center`}>משפחה</th>
        <th className={`${th} text-center`}>יצרן</th>
        <th className={`${th} text-center`}>DN</th>
        <th className={`${th} text-center`}>OD</th>
        <th className={`${th} text-center`}>PN</th>
        <th className={`${th} text-center`}>SN</th>
        <th className={`${th} text-center`} title="כוח דחיקה מותר בטון — לצנרת דחיקה">כוח דחיקה (טון)</th>
        <th className={`${th} text-right`}>הערות</th>
        <th className={`${th} text-center`}>סטטוס</th>
      </tr>
      <tr className="bg-neutral-50 border-b border-line-subtle">
        <th className="px-3 pb-2">{textFilter('title', 'סינון שם…')}</th>
        <th className="px-2 pb-2">{selectFilter('family')}</th>
        <th className="px-2 pb-2">{selectFilter('manufacturer')}</th>
        <th className="px-2 pb-2">{selectFilter('dn')}</th>
        <th className="px-2 pb-2">{selectFilter('od')}</th>
        <th className="px-2 pb-2">{selectFilter('pn')}</th>
        <th className="px-2 pb-2">{selectFilter('sn')}</th>
        <th className="px-2 pb-2">{selectFilter('jacking_force_t')}</th>
        <th className="px-3 pb-2">{textFilter('notes', 'סינון הערה…')}</th>
        <th className="px-2 pb-2 text-center">
          {activeFilterCount > 0 && (
            <button onClick={() => setFilters({})} className="text-[11px] text-primary hover:underline whitespace-nowrap">נקה סינון</button>
          )}
        </th>
      </tr>
    </thead>
  );

  return (
    <div className="p-6 max-w-7xl mx-auto relative min-h-[70vh]" dir="rtl"
      onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {dragOver && (
        <div className="pointer-events-none absolute inset-2 z-20 rounded-lg border-2 border-dashed border-primary bg-primary-50 flex items-center justify-center">
          <div className="text-primary font-medium flex items-center gap-2">
            <Icon name="spec" size={22} /> שחרר כאן כדי להוסיף את המפרטים למאגר (PDF / PNG / JPG)
          </div>
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-content-strong"><Icon name="spec" size={24} /> מאגר מפרטים טכניים</h1>
          <p className="text-sm text-content-muted mt-1 max-w-2xl">
            הצעת מחיר בטיוטה מצרפת אוטומטית את המפרט שתואם לכל שורת צינור לפי קוטר, לחץ (PN) וקשיחות (SN).
            מפרט שבו PN או SN ריקים נחשב כללי לאותו קוטר. צנרת דחיקה מזוהה לפי OD, כוח דחיקה (JF) ו-SN.
            {canEdit && ' לחץ על תא כדי לערוך · גרור קבצי מפרט לכל מקום בדף כדי להעלות — המערכת קוראת את תוכן המפרט וממלאת את הטבלה, ואתה מאשר · מפרט לא נמחק — מסמנים "לא פעיל".'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש שם / DN600 / SN10000"
            className="border border-line-strong rounded-md px-3 py-1.5 text-sm w-60 focus:outline-none focus:border-primary" />
          {canEdit && (
            <>
              <input ref={fileRef} type="file" multiple accept=".pdf,.png,.jpg,.jpeg" className="hidden"
                onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
              <button onClick={() => fileRef.current?.click()} disabled={uploading}
                className="bg-primary text-white text-sm px-3 py-1.5 rounded-md hover:bg-primary-700 inline-flex items-center gap-1 disabled:opacity-50">
                <Icon name="add" size={16} /> {uploading ? 'מעלה…' : 'העלאת מפרטים'}
              </button>
              {progress && <span className="text-xs text-content-muted">{progress}</span>}
            </>
          )}
          <Link href="/settings/users" className="text-sm text-primary hover:underline">← הגדרות</Link>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-content-muted">טוען…</p>
      ) : (
        <>
          {pending.length > 0 && (
            <div className="mb-6">
              <div className="text-sm font-medium text-warning mb-2 flex items-center gap-1.5">
                <Icon name="warning" size={16} /> ממתינים לבדיקה ({pending.length}) — המערכת קראה את המפרטים ומילאה את הערכים. בדוק מול הקובץ, תקן אם צריך ולחץ "אשר והפעל".
              </div>
              <div className="bg-white border-2 border-warning rounded-lg overflow-x-auto">
                <table className="w-full text-sm">
                  {head}
                  <tbody>{pending.map(row)}</tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white border border-line-subtle rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              {head}
              <tbody>
                {active.map(row)}
                {active.length === 0 && (
                  <tr><td colSpan={10} className="py-6 text-center text-content-muted">אין מפרטים פעילים{q || activeFilterCount ? ' שתואמים לסינון' : ''}</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {inactive.length > 0 && (
            <div className="mt-6">
              <button onClick={() => setShowInactive((v) => !v)} className="text-sm text-content-muted hover:text-content-strong mb-2">
                {showInactive ? '▾' : '▸'} לא פעילים / לבדיקה ({inactive.length}) — לא משמשים לזיהוי אוטומטי
              </button>
              {showInactive && (
                <div className="bg-white border border-line-subtle rounded-lg overflow-x-auto">
                  <table className="w-full text-sm">
                    {head}
                    <tbody>{inactive.map(row)}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Header multi-select filter: a compact button ("הכל" / the one value / "N נבחרו")
 * opening a checkbox list. The popover is position:fixed so it escapes the
 * table's overflow container; closes on outside click, Escape or scroll.
 */
function MultiFilter({ options, value, onChange, label }: {
  options: string[]; value: string[]; onChange: (v: string[]) => void; label: (v: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxH: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.max(r.width, 150);
      const below = window.innerHeight - r.bottom - 8;
      const above = r.top - 8;
      const up = below < 200 && above > below;
      const maxH = Math.min(300, up ? above : below);
      const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
      setPos({ top: up ? r.top - maxH - 4 : r.bottom + 4, left, width, maxH });
    };
    place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onScroll = (e: Event) => { if (!popRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const summary = value.length === 0 ? 'הכל' : value.length === 1 ? label(value[0]) : `${value.length} נבחרו`;

  return (
    <>
      <button ref={btnRef} type="button" onClick={() => setOpen((o) => !o)}
        className={`w-full min-w-[4.5rem] flex items-center justify-between gap-1 border rounded px-1.5 py-0.5 text-[12px] font-normal bg-white focus:outline-none focus:border-primary ${value.length ? 'border-primary text-primary' : 'border-line-subtle text-content-body'}`}>
        <span className="truncate" dir="auto">{summary}</span>
        <span className="text-[9px] text-content-muted">▾</span>
      </button>
      {open && pos && (
        <div ref={popRef} dir="rtl" style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxH }}
          className="z-50 bg-white border border-line-strong rounded-md shadow-md flex flex-col text-[12px] font-normal text-content-body">
          <div className="flex items-center justify-between px-2 py-1 border-b border-line-subtle">
            <button type="button" onClick={() => onChange(options)} className="text-azure hover:underline">בחר הכל</button>
            <button type="button" onClick={() => onChange([])} disabled={!value.length}
              className="text-azure hover:underline disabled:text-neutral-300 disabled:no-underline">נקה</button>
          </div>
          <div className="overflow-y-auto py-1">
            {options.length === 0 && <div className="px-2 py-1 text-content-muted">אין ערכים</div>}
            {options.map((v) => (
              <label key={v} className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:bg-neutral-50">
                <input type="checkbox" checked={value.includes(v)} onChange={() => toggle(v)} className="accent-primary" />
                <span dir="auto">{label(v)}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
