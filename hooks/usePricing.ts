'use client';

import { useState, useEffect, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fetchExchangeRate, type ExchangeRateInfo } from '@/lib/exchange-rate';
import { DISCLAIMER_TEMPLATES, withCurrencyPegNote } from '@/lib/disclaimers';
import { CONTRACT_SECTIONS } from '@/lib/contract-terms';
import { calcCostPerMeter, calcRokerCostPerMeter, calcSellingPrice, effectiveCurrency, isLengthBased } from '@/lib/pricing';
import { parseExcelBOQ } from '@/lib/boq-parser';
import { safeExt } from '@/lib/dropped-files';
import { applyFieldWorks } from '@/lib/field-works-terms';
import { matchQuoteItems, specTargetKeys, type SpecLibraryRow } from '@/lib/spec-library';
import { useToast } from '@/components/ui/Toast';

// Default payment terms, pre-filled on new records and editable everywhere.
export const DEFAULT_COST_PAYMENT_TERMS = 'שוטף 30% מקדמה, יתרה 60 יום לאחר מועד הפקת החשבונית.';
export const DEFAULT_QUOTE_PAYMENT_TERMS = 'שוטף 40% מקדמה, יתרה 30 יום לאחר הודעת פיברטק כי המוצר הגיע לנמל ישראל.';

// Categorize a quote line by its Hebrew product name for bulk profit operations.
// Short pipes / rokers are grouped with accessories, not full-length pipe runs.
export function itemCategory(productName?: string): 'pipe' | 'accessory' {
  const n = (productName || '').trim();
  if (n.includes('רוקר') || n.includes('קצר')) return 'accessory';
  if (n.includes('צנרת') || n.includes('צינור')) return 'pipe';
  return 'accessory';
}

/**
 * Default unit length (meters) by product type:
 *   regular pipe → 5.7 · rocker → 2 × DN (the roker formula, DN/1000×2).
 * Returns null when no sensible default exists (fittings etc.). Only used to
 * FILL an empty length_m — a user-entered value is never overwritten.
 */
export function defaultLengthM(productName?: string, dnSize?: any, itemType?: string | null): number | null {
  const n = `${productName || ''} ${itemType || ''}`.toLowerCase();
  const dn = parseInt(String(dnSize ?? '').replace(/\D/g, ''), 10);
  if (/rocker|roker|רוקר/.test(n)) return dn > 0 ? Math.round((dn / 1000) * 2 * 100) / 100 : null;
  if (/short|קצר/.test(n)) return null;
  if (/pipe|צינור|צנרת/.test(n)) return 5.7;
  return null;
}

export interface UsePricingReturn {
  // Data
  costInputs: any[];
  quotes: any[];
  orders: any[];
  quoteItems: Record<string, any[]>;
  costInputItems: Record<string, any[]>;
  attachments: any[];

  // Exchange rate
  exchangeRates: Record<string, ExchangeRateInfo>;
  rateLoading: boolean;
  refreshRate: (currency: string) => Promise<void>;
  refreshCostInputRate: (ciId: string) => Promise<void>;

  // UI state
  pricingTab: 'costs' | 'quotes' | 'orders';
  setPricingTab: (tab: 'costs' | 'quotes' | 'orders') => void;
  showNewCostInput: boolean;
  setShowNewCostInput: (v: boolean) => void;
  showNewQuote: boolean;
  setShowNewQuote: (v: boolean) => void;
  newCostInput: any;
  setNewCostInput: (v: any) => void;
  newQuote: any;
  setNewQuote: (v: any) => void;
  editingQuote: string | null;
  editingItems: any[];
  editingCostInput: string | null;
  editingCostItems: any[];
  expandedQuote: string | null;
  setExpandedQuote: (v: string | null) => void;
  expandedCostInput: string | null;
  setExpandedCostInput: (v: string | null) => void;
  parsingCostFile: boolean;
  saving: boolean;

  // Actions
  createCostInput: () => Promise<void>;
  duplicateCostInput: (ciId: string) => Promise<void>;
  copyCostInputToProject: (ciId: string, targetProjectId: string, targetProjectName: string) => Promise<boolean>;
  parseCostFile: (fileList: FileList | File[], costInputId: string) => Promise<void>;
  updateCostItem: (idx: number, field: string, val: any) => void;
  saveCostInputItems: (costInputId: string) => Promise<void>;
  startEditCostInput: (ciId: string) => void;
  cancelEditCostInput: () => void;
  setEditingCostItems: React.Dispatch<React.SetStateAction<any[]>>;
  createQuote: () => Promise<void>;
  duplicateQuote: (quoteId: string) => Promise<void>;
  startEditQuote: (quoteId: string) => void;
  updateItem: (idx: number, field: string, val: any) => void;
  bulkSetProfit: (category: 'pipe' | 'accessory' | 'all', profitPct: number) => void;
  saveQuoteItems: (quoteId: string) => Promise<void>;
  setQuoteContact: (quoteId: string, contactId: string) => Promise<void>;
  setQuoteNotes: (quoteId: string, notes: string) => Promise<void>;
  assignQuoteContact: (quoteId: string, value: string) => Promise<void>;
  setQuoteCustomer: (quoteId: string, customerId: string) => Promise<void>;
  setQuoteCostInput: (quoteId: string, costInputId: string) => Promise<void>;
  setQuoteContractTemplate: (quoteId: string, templateId: string) => Promise<void>;
  setQuoteContractOverrides: (quoteId: string, overrides: any) => Promise<void>;
  toggleFieldWorksTerms: (quoteId: string, on: boolean) => Promise<void>;
  fetchTemplateContent: (templateId: string) => Promise<any>;
  refreshContractTemplates: () => Promise<void>;
  refreshProjectDrawings: () => Promise<void>;
  refreshCustomers: () => Promise<void>;
  addCustomerContact: (customerId: string, c: { name: string; role?: string; phone?: string; email?: string }) => Promise<any | null>;
  toggleQuoteDrawing: (quoteId: string, attachmentId: string) => Promise<void>;
  specLibrary: SpecLibraryRow[];
  autoAttachSpecs: (quoteId: string, items: any[], onlyKeys?: Set<string>) => Promise<void>;
  uploadQuoteSpec: (quoteId: string, file: File) => Promise<boolean>;
  contacts: any[];
  customers: any[];
  customerContacts: any[];
  contractTemplates: any[];
  projectDrawings: any[];
  pipeSpecs: any[];
  resolvePnSn: (dnSize: string | null | undefined) => { pn: number | null; sn: number | null };
  quoteDrawings: Record<string, string[]>;
  cancelEditQuote: () => void;
  updateQuoteStatus: (quoteId: string, status: string, extra?: Record<string, any>) => Promise<void>;
  deleteQuote: (quoteId: string) => Promise<void>;
  updateGlobalDiscount: (quoteId: string, pct: number) => Promise<void>;
  updateDiscountAmount: (quoteId: string, amount: number) => Promise<void>;
  setQuoteInProjectTotal: (quoteId: string, on: boolean) => Promise<void>;
  setQuoteCurrency: (quoteId: string, currency: string) => Promise<void>;
  refreshQuoteFxRate: (quoteId: string) => Promise<void>;
  refreshDisclaimer: (quoteId: string) => Promise<void>;
  updateDisclaimerText: (quoteId: string, text: string) => Promise<void>;
  updateDeliveryTime: (quoteId: string, text: string) => Promise<void>;
  updatePaymentTerms: (quoteId: string, text: string) => Promise<void>;
  setQuoteField: (quoteId: string, field: string, value: any) => void;
  updateOrderStatus: (orderId: string, status: string) => Promise<void>;
  addEditingItem: (defaults?: any) => void;
  removeEditingItem: (idx: number) => void;
  duplicateEditingItem: (idx: number) => void;
  reorderEditingItems: (from: number, to: number) => void;
  addCostItem: () => void;
  removeCostItem: (idx: number) => void;
  duplicateCostItem: (idx: number) => void;
  reorderCostItems: (from: number, to: number) => void;
  toggleArchiveCostInput: (ciId: string) => Promise<void>;
  uploadAttachment: (quoteId: string, file: File) => Promise<void>;
  deleteAttachment: (id: string) => Promise<void>;
  uploadCostInputAttachment: (ciId: string, file: File) => Promise<any | null>;
  deleteCostInput: (ciId: string) => Promise<void>;
  uploadingFile: boolean;
}

const DEFAULT_DELIVERY_TIME = '70 ימי עבודה מיום סגירת הזמנה - אישור הצעת מחיר, חתימה על שרטוט לייצור ותשלום מקדמה';

export function usePricing(projectId: string): UsePricingReturn {
  const supabase = createClient();
  // Data
  const [costInputs, setCostInputs] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [quoteItems, setQuoteItems] = useState<Record<string, any[]>>({});
  const [costInputItems, setCostInputItems] = useState<Record<string, any[]>>({});
  const [attachments, setAttachments] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerContacts, setCustomerContacts] = useState<any[]>([]);
  const [contractTemplates, setContractTemplates] = useState<any[]>([]);
  const [projectDrawings, setProjectDrawings] = useState<any[]>([]);
  const [pipeSpecs, setPipeSpecs] = useState<any[]>([]);
  const [quoteDrawings, setQuoteDrawings] = useState<Record<string, string[]>>({});
  const [specLibrary, setSpecLibrary] = useState<SpecLibraryRow[]>([]);
  const toast = useToast();
  const [uploadingFile, setUploadingFile] = useState(false);
  const [projectNumber, setProjectNumber] = useState<number | null>(null);

  // Exchange rates — keyed by currency code
  const [exchangeRates, setExchangeRates] = useState<Record<string, ExchangeRateInfo>>({});
  const [rateLoading, setRateLoading] = useState(false);

  // UI state
  const [pricingTab, setPricingTab] = useState<'costs' | 'quotes' | 'orders'>('quotes');
  const [showNewCostInput, setShowNewCostInput] = useState(false);
  const [showNewQuote, setShowNewQuote] = useState(false);
  const [newCostInput, setNewCostInput] = useState({ source_type: 'supplier', source_name: '', notes: '', currency: 'USD', payment_terms: DEFAULT_COST_PAYMENT_TERMS });
  const [newQuote, setNewQuote] = useState({
    client_name: '', customer_id: '', contact_id: '', cost_input_id: '', cost_source: 'supplier', supplier_name: '',
    default_overheads_pct: 17, default_profit_pct: 25,
    disclaimer_type: 'grp_pipe', payment_terms: DEFAULT_QUOTE_PAYMENT_TERMS, notes: '',
    tier: 'contractor_pre_tender',
  });
  const [editingQuote, setEditingQuote] = useState<string | null>(null);
  const [editingItems, setEditingItems] = useState<any[]>([]);
  const [editingCostInput, setEditingCostInput] = useState<string | null>(null);
  const [editingCostItems, setEditingCostItems] = useState<any[]>([]);
  const [expandedQuote, setExpandedQuote] = useState<string | null>(null);
  const [expandedCostInput, setExpandedCostInput] = useState<string | null>(null);
  const [parsingCostFile, setParsingCostFile] = useState(false);
  const [saving, setSaving] = useState(false);

  // Load data
  useEffect(() => {
    loadPricingData();
    loadExchangeRates();
  }, [projectId]);

  async function loadPricingData() {
    const [quotesRes, costRes, ordersRes, projRes, contactsRes, customersRes, drawingsRes, custContactsRes, tplRes, specsRes, libRes] = await Promise.all([
      supabase.from('quotes').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
      supabase.from('cost_inputs').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
      supabase.from('orders').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
      supabase.from('project_details').select('project_number').eq('project_id', projectId).maybeSingle(),
      supabase.from('project_contacts').select('id, role, name, phone, email').eq('project_id', projectId).order('created_at'),
      supabase.from('clients').select('id, name').order('name'),
      supabase.from('attachments').select('id, file_name, file_url, drawing_number, file_type').eq('project_id', projectId).eq('entity_type', 'project').in('file_type', ['drawing', 'spec']).order('created_at'),
      supabase.from('client_contacts').select('id, client_id, name, role, phone, email').order('created_at'),
      supabase.from('contract_term_templates').select('id, name, description, is_default').order('is_default', { ascending: false }).order('name'),
      supabase.from('pipe_specs').select('dn_mm, pressure_bar, stiffness_pascal').eq('project_id', projectId).order('dn_mm'),
      supabase.from('spec_library').select('*').eq('active', true),
    ]);
    if (projRes.data?.project_number) setProjectNumber(projRes.data.project_number);
    setContractTemplates(tplRes.data || []);
    setContacts(contactsRes.data || []);
    setCustomers(customersRes.data || []);
    setCustomerContacts(custContactsRes.data || []);
    setProjectDrawings(drawingsRes.data || []);
    setPipeSpecs(specsRes.data || []);
    setSpecLibrary((libRes.data as SpecLibraryRow[]) || []);

    const qts = quotesRes.data || [];
    const costs = costRes.data || [];
    const ords = ordersRes.data || [];
    setQuotes(qts);
    setCostInputs(costs);
    setOrders(ords);

    if (qts.length > 0) {
      const qdRes = await supabase.from('quote_drawings').select('quote_id, attachment_id').in('quote_id', qts.map((q: any) => q.id));
      const qdMap: Record<string, string[]> = {};
      (qdRes.data || []).forEach((r: any) => { (qdMap[r.quote_id] ||= []).push(r.attachment_id); });
      setQuoteDrawings(qdMap);
    }

    if (qts.length > 0) {
      const itemsRes = await supabase.from('quote_items').select('*').in('quote_id', qts.map((q: any) => q.id)).order('sort_order');
      const items = itemsRes.data || [];
      const grouped: Record<string, any[]> = {};
      items.forEach((item: any) => {
        if (!grouped[item.quote_id]) grouped[item.quote_id] = [];
        grouped[item.quote_id].push(item);
      });
      setQuoteItems(grouped);
    }

    if (costs.length > 0) {
      const ciRes = await supabase.from('cost_input_items').select('*').in('cost_input_id', costs.map((c: any) => c.id)).order('sort_order');
      const ciItems = ciRes.data || [];
      const ciGrouped: Record<string, any[]> = {};
      ciItems.forEach((item: any) => {
        if (!ciGrouped[item.cost_input_id]) ciGrouped[item.cost_input_id] = [];
        ciGrouped[item.cost_input_id].push(item);
      });
      setCostInputItems(ciGrouped);
    }

    const { data: atts } = await supabase.from('attachments').select('*').eq('project_id', projectId).order('created_at', { ascending: false });
    setAttachments(atts || []);
  }

  async function uploadAttachment(quoteId: string, file: File) {
    setUploadingFile(true);
    try {
      const ext = safeExt(file);
      const path = `${projectId}/${quoteId}/${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage.from('project-files').upload(path, file, { contentType: file.type || 'application/octet-stream' });
      if (uploadErr) { alert(`שגיאת העלאה: ${uploadErr.message}`); return; }
      const { data: att, error: insertErr } = await supabase.from('attachments').insert({
        entity_type: 'quote', entity_id: quoteId, project_id: projectId,
        file_name: file.name, file_url: path,
        file_type: 'drawing', file_size_bytes: file.size,
      }).select().single();
      if (insertErr) { alert(`שגיאה: ${insertErr.message}`); return; }
      if (att) setAttachments((prev) => [att, ...prev]);
    } catch (err: any) {
      alert(`שגיאה: ${err.message}`);
    } finally {
      setUploadingFile(false);
    }
  }

  // Remove a storage object only when no remaining attachment row references it.
  // duplicateCostInput mirrors attachment rows onto the copy while sharing the
  // same file_url (no duplicated bytes), so a blind storage.remove() on either
  // side would destroy the blob the sibling still points at. Call this AFTER the
  // attachment rows have been deleted, so they don't count as live references.
  async function removeStorageIfOrphan(fileUrl?: string | null) {
    if (!fileUrl) return;
    const { data: refs } = await supabase.from('attachments').select('id').eq('file_url', fileUrl).limit(1);
    if (refs && refs.length > 0) return; // still referenced elsewhere — keep the blob
    const { data: libRefs } = await supabase.from('spec_library').select('id').eq('file_url', fileUrl).limit(1);
    if (libRefs && libRefs.length > 0) return; // the spec library points at this blob
    const path = fileUrl.startsWith('http') ? (fileUrl.match(/project-files\/(.+)$/)?.[1] || fileUrl) : fileUrl;
    await supabase.storage.from('project-files').remove([path]);
  }

  async function deleteAttachment(id: string) {
    const att = attachments.find((a) => a.id === id);
    // Cost-input source files go through the server route, which blocks the
    // delete if a quote based on this cost input was already sent/signed.
    if (att?.entity_type === 'cost_input') {
      try {
        const res = await fetch(`/api/pricing/cost-attachment?id=${id}`, { method: 'DELETE' });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { alert(json.error || 'מחיקת הקובץ נכשלה.'); return; }
        setAttachments((prev) => prev.filter((a) => a.id !== id));
      } catch (e: any) {
        alert(`מחיקת הקובץ נכשלה: ${e?.message || e}`);
      }
      return;
    }
    await supabase.from('attachments').delete().eq('id', id);
    await removeStorageIfOrphan(att?.file_url);
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  // Save an uploaded file as an attachment linked to a cost input — so the
  // original supplier quote (PDF/image/Excel) stays traceable from the price.
  // Routed through a server API (service-role) so the storage write + row
  // insert happen atomically and reliably, instead of the old client path that
  // could upload the blob but lose the row to an RLS edge (orphan + silent loss).
  async function uploadCostInputAttachment(ciId: string, file: File): Promise<any | null> {
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('costInputId', ciId);
      if (projectId) fd.append('projectId', projectId);
      const res = await fetch('/api/pricing/cost-attachment', { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.attachment) {
        console.error('cost_input attachment save failed', json.error || res.status);
        return null;
      }
      setAttachments((prev) => [json.attachment, ...prev]);
      return json.attachment;
    } catch (e: any) {
      console.error('cost_input attachment save failed', e?.message || e);
      return null;
    }
  }

  // Delete a cost input (its items cascade via FK; attachments are removed
  // explicitly — both the rows and the underlying storage objects).
  async function deleteCostInput(ciId: string) {
    try {
      // Block deleting a pricing (and its source files) once a quote based on
      // it was sent/signed — same audit rule as deleting a single file.
      const linkedSent = quotes.filter((q) => q.cost_input_id === ciId && (q.status === 'sent' || q.status === 'signed'));
      if (linkedSent.length > 0) {
        const nums = Array.from(new Set(linkedSent.map((q) => q.quote_number))).join(', ');
        alert(`לא ניתן למחוק את התמחור — נשלחה/נחתמה הצעת מחיר שמבוססת עליו (${nums}). המחיקה חסומה כדי לשמור תיעוד.`);
        return;
      }
      const ciAtts = attachments.filter((a) => a.entity_type === 'cost_input' && a.entity_id === ciId);
      if (ciAtts.length) {
        // Delete the rows first, then remove each unique blob only if no other
        // attachment (e.g. a duplicated cost input) still references it.
        await supabase.from('attachments').delete().eq('entity_type', 'cost_input').eq('entity_id', ciId);
        const urls = Array.from(new Set(ciAtts.map((a) => a.file_url).filter(Boolean)));
        for (const url of urls) await removeStorageIfOrphan(url);
      }
      const { error } = await supabase.from('cost_inputs').delete().eq('id', ciId);
      if (error) { alert(`שגיאה במחיקה: ${error.message}`); return; }
      setCostInputs((prev) => prev.filter((c) => c.id !== ciId));
      setCostInputItems((prev) => { const next = { ...prev }; delete next[ciId]; return next; });
      setAttachments((prev) => prev.filter((a) => !(a.entity_type === 'cost_input' && a.entity_id === ciId)));
      if (expandedCostInput === ciId) setExpandedCostInput(null);
      if (editingCostInput === ciId) setEditingCostInput(null);
    } catch (e: any) {
      alert(`שגיאה במחיקה: ${e?.message || e}`);
    }
  }

  async function loadExchangeRates() {
    setRateLoading(true);
    try {
      const [usd, eur] = await Promise.all([
        fetchExchangeRate('USD').catch(() => null),
        fetchExchangeRate('EUR').catch(() => null),
      ]);
      const rates: Record<string, ExchangeRateInfo> = {};
      if (usd) rates.USD = usd;
      if (eur) rates.EUR = eur;
      setExchangeRates(rates);
    } finally {
      setRateLoading(false);
    }
  }

  const refreshRate = useCallback(async (currency: string) => {
    setRateLoading(true);
    try {
      const info = await fetchExchangeRate(currency as 'USD' | 'EUR');
      setExchangeRates((prev) => ({ ...prev, [currency]: info }));
    } finally {
      setRateLoading(false);
    }
  }, []);

  // Pull today's rate for a cost input's currency and re-price all its items
  // by original_price * newRate. Handy after duplicating a cost input — the
  // duplicate inherits the source's rate, but the new "today" rate is what
  // should drive the prices.
  async function refreshCostInputRate(ciId: string) {
    const ci = costInputs.find((c) => c.id === ciId);
    if (!ci) return;
    // Effective currency: header if foreign, else the items' original_currency
    // (covers a duplicate saved with currency=ILS by mistake). Single source of
    // truth in lib/pricing.
    const items = costInputItems[ciId] || [];
    const currency = effectiveCurrency(ci, items);
    if (!currency || currency === 'ILS') { alert('שער מטבע זמין רק לתמחור במטבע זר (USD / EUR / GBP).'); return; }

    setRateLoading(true);
    try {
      const info = await fetchExchangeRate(currency as 'USD' | 'EUR');
      if (!info?.rate) { alert('שגיאה במשיכת שער המטבע.'); return; }
      const newRate = info.rate;
      const newDate = info.date || new Date().toISOString().split('T')[0];

      // Update the cost input — also normalize currency if it was wrongly tagged.
      await supabase.from('cost_inputs').update({
        currency,
        exchange_rate: newRate,
        exchange_rate_date: newDate,
      }).eq('id', ciId);

      // Re-price every item from its original_price × new rate. Items without a
      // foreign original_price are left as-is (their cost_price was set manually).
      const oldRate = parseFloat(ci.exchange_rate) || 0;
      let skipped = 0;
      const updated = items.map((i: any) => {
        const orig = parseFloat(i.original_price);
        if (!orig || !i.original_currency || i.original_currency === 'ILS') return i;
        // Preserve a manual ILS override: if the current cost_price doesn't match
        // original_price × the old stored rate, the user typed a custom price
        // (negotiated/fixed) — don't clobber it with the auto re-price.
        if (oldRate > 0) {
          const expectedOld = Math.round(orig * oldRate * 100) / 100;
          if (Math.abs((parseFloat(i.cost_price) || 0) - expectedOld) > 0.01) { skipped++; return i; }
        }
        const qty = parseFloat(i.quantity) || 0;
        const newCost = Math.round(orig * newRate * 100) / 100;
        const newTotal = Math.round(newCost * qty * 100) / 100;
        return { ...i, cost_price: newCost, total_cost: newTotal };
      });

      const rowsToWrite = updated
        .filter((i: any, idx: number) => i !== items[idx])
        .map((i: any) => ({ id: i.id, cost_price: i.cost_price, total_cost: i.total_cost }));
      for (const row of rowsToWrite) {
        await supabase.from('cost_input_items').update({ cost_price: row.cost_price, total_cost: row.total_cost }).eq('id', row.id);
      }

      setCostInputs((prev) => prev.map((c) => c.id === ciId ? { ...c, currency, exchange_rate: newRate, exchange_rate_date: newDate } : c));
      setCostInputItems((prev) => ({ ...prev, [ciId]: updated }));
      setExchangeRates((prev) => ({ ...prev, [currency]: info }));
      if (skipped > 0) alert(`עודכנו המחירים לפי השער החדש. ${skipped} פריטים עם מחיר ידני נשמרו כפי שהם.`);
    } finally {
      setRateLoading(false);
    }
  }

  // === Cost Input functions ===
  async function createCostInput() {
    if (!newCostInput.source_name.trim()) return;
    const rate = exchangeRates[newCostInput.currency]?.rate || undefined;
    const rateDate = exchangeRates[newCostInput.currency]?.date || undefined;

    const { data: ci, error } = await supabase.from('cost_inputs').insert({
      project_id: projectId,
      source_type: newCostInput.source_type,
      source_name: newCostInput.source_name,
      notes: newCostInput.notes,
      currency: newCostInput.currency || 'ILS',
      exchange_rate: rate,
      exchange_rate_date: rateDate,
      payment_terms: newCostInput.payment_terms,
    }).select().single();
    if (error) { alert(`שגיאה: ${error.message}`); return; }
    setShowNewCostInput(false);
    setNewCostInput({ source_type: 'supplier', source_name: '', notes: '', currency: 'USD', payment_terms: DEFAULT_COST_PAYMENT_TERMS });
    setCostInputs((prev) => [ci, ...prev]);
    setExpandedCostInput(ci.id);
    setEditingCostInput(ci.id);
    setEditingCostItems([{ product_name: '', dn_size: '', quantity: 0, unit: 'מטר', cost_price: 0, total_cost: 0, original_price: 0, original_currency: newCostInput.currency || 'USD', item_type: '' }]);
  }

  // Clone a cost input (all items, currency, terms) — handy when a new supplier
  // quote arrives and most fields are the same as a previous one.
  async function duplicateCostInput(ciId: string) {
    try {
      // Let the user name the copy up front (title = source_name).
      const src = costInputs.find((c) => c.id === ciId);
      const suggested = src ? `${src.source_name} (עותק)` : '';
      const entered = window.prompt('שם התמחור המשוכפל:', suggested);
      if (entered === null) return; // cancelled
      const newName = entered.trim() || suggested;

      // Atomic server-side copy (row + all items in one transaction).
      const { data: newId, error: rpcErr } = await supabase.rpc('duplicate_cost_input', { p_ci_id: ciId });
      if (rpcErr || !newId) { alert(`שגיאה בשכפול: ${rpcErr?.message || 'לא הוחזר מזהה'}`); return; }

      // Apply the chosen title to the copy (the RPC clones the source name).
      if (newName) await supabase.from('cost_inputs').update({ source_name: newName }).eq('id', newId);

      const [{ data: nci, error: ciErr }, { data: items }] = await Promise.all([
        supabase.from('cost_inputs').select('*').eq('id', newId).single(),
        supabase.from('cost_input_items').select('*').eq('cost_input_id', newId),
      ]);
      if (ciErr || !nci) { alert(`התמחור שוכפל אך טעינתו נכשלה: ${ciErr?.message || ''}`); return; }

      // Mirror the source's attachment rows onto the new cost input (reusing
      // the same storage objects — no duplicated bytes).
      const srcAtts = attachments.filter((a) => a.entity_type === 'cost_input' && a.entity_id === ciId);
      let newAtts: any[] = [];
      if (srcAtts.length) {
        const rows = srcAtts.map((a) => ({
          entity_type: 'cost_input', entity_id: newId, project_id: projectId,
          file_name: a.file_name, file_url: a.file_url, file_type: a.file_type, file_size_bytes: a.file_size_bytes,
        }));
        const { data: inserted } = await supabase.from('attachments').insert(rows).select();
        newAtts = inserted || [];
      }

      setCostInputs((prev) => [nci, ...prev]);
      setCostInputItems((prev) => ({ ...prev, [nci.id]: items || [] }));
      if (newAtts.length) setAttachments((prev) => [...newAtts, ...prev]);
      setExpandedCostInput(nci.id);
      alert(`✅ התמחור שוכפל (${nci.source_name}) — ${items?.length || 0} פריטים${srcAtts.length ? `, ${srcAtts.length} קבצים` : ''}.`);
    } catch (e: any) {
      alert(`שגיאה בשכפול: ${e?.message || e}`);
    }
  }

  // Copy a cost input (row + all items, atomically via the RPC) into ANOTHER
  // project — e.g. reuse a supplier pricing for a new project instead of
  // re-extracting it from screenshots. Source attachment rows are mirrored onto
  // the copy (same storage objects, see removeStorageIfOrphan). Nothing changes
  // in this project's local state; returns true on success.
  async function copyCostInputToProject(ciId: string, targetProjectId: string, targetProjectName: string): Promise<boolean> {
    try {
      const { data: newId, error: rpcErr } = await supabase.rpc('duplicate_cost_input', { p_ci_id: ciId, p_target_project_id: targetProjectId });
      if (rpcErr || !newId) { alert(`שגיאה בהעתקה: ${rpcErr?.message || 'לא הוחזר מזהה'}`); return false; }

      const srcAtts = attachments.filter((a) => a.entity_type === 'cost_input' && a.entity_id === ciId);
      let attFailed = false;
      if (srcAtts.length) {
        const rows = srcAtts.map((a) => ({
          entity_type: 'cost_input', entity_id: newId, project_id: targetProjectId,
          file_name: a.file_name, file_url: a.file_url, file_type: a.file_type, file_size_bytes: a.file_size_bytes,
        }));
        const { error: attErr } = await supabase.from('attachments').insert(rows);
        attFailed = !!attErr;
      }

      const { count } = await supabase.from('cost_input_items').select('id', { count: 'exact', head: true }).eq('cost_input_id', newId);
      const attNote = srcAtts.length ? (attFailed ? `\n⚠️ ${srcAtts.length} קבצי המקור לא הועתקו.` : `, ${srcAtts.length} קבצים`) : '';
      if (confirm(`✅ התמחור הועתק לפרויקט "${targetProjectName}" — ${count ?? 0} פריטים${attNote}.\n\nלעבור לפרויקט עכשיו?`)) {
        window.location.href = `/projects/${targetProjectId}`;
      }
      return true;
    } catch (e: any) {
      alert(`שגיאה בהעתקה: ${e?.message || e}`);
      return false;
    }
  }

  function startEditCostInput(ciId: string) {
    const ci = costInputs.find((c) => c.id === ciId);
    const citems = costInputItems[ciId] || [];
    setEditingCostInput(ciId);
    setEditingCostItems(citems.length > 0
      ? citems.map((i: any) => ({ ...i, length_m: i.length_m ?? defaultLengthM(i.product_name, i.dn_size, i.item_type) }))
      : [{ product_name: '', dn_size: '', quantity: 0, unit: 'מטר', cost_price: 0, total_cost: 0, original_price: 0, original_currency: ci?.currency || 'USD', item_type: '', length_m: null }]
    );
  }

  function cancelEditCostInput() {
    setEditingCostInput(null);
  }

  function updateCostItem(idx: number, field: string, val: any) {
    setEditingCostItems((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: val };
      // Auto-fill the unit length by product type (pipe 5.7 / roker 2×DN) —
      // only when the field is still empty, never over a typed value.
      if ((field === 'product_name' || field === 'dn_size' || field === 'item_type') &&
          (next[idx].length_m == null || next[idx].length_m === '')) {
        const def = defaultLengthM(next[idx].product_name, next[idx].dn_size, next[idx].item_type);
        if (def != null) next[idx].length_m = def;
      }
      const ci = costInputs.find((c) => c.id === editingCostInput);
      // Effective currency (single source of truth) — header if foreign, else the
      // items' original_currency (handles ci.currency=ILS mistagged after a
      // duplicate where items are actually EUR/USD).
      const currency = effectiveCurrency(ci, next);
      const rate = ci?.exchange_rate || exchangeRates[currency]?.rate || 1;
      const isILS = currency === 'ILS';
      // Sync this row's stamp so saved items reflect the effective currency.
      if (!isILS && next[idx].original_currency !== currency) next[idx].original_currency = currency;

      if (field === 'original_price' || field === 'quantity' || field === 'cost_price') {
        if (field === 'original_price' && !isILS) {
          const orig = parseFloat(val) || 0;
          next[idx].cost_price = Math.round(orig * rate * 100) / 100;
        }
        const qty = parseFloat(next[idx].quantity) || 0;
        const price = parseFloat(next[idx].cost_price) || 0;
        next[idx].total_cost = Math.round(qty * price * 100) / 100;
      }
      if (field === 'cost_price' && !isILS) {
        const costILS = parseFloat(val) || 0;
        if (rate > 0) next[idx].original_price = Math.round((costILS / rate) * 100) / 100;
        const qty = parseFloat(next[idx].quantity) || 0;
        next[idx].total_cost = Math.round(qty * costILS * 100) / 100;
      }
      return next;
    });
  }

  async function saveCostInputItems(costInputId: string) {
    setSaving(true);
    try {
      const { error: delErr } = await supabase.from('cost_input_items').delete().eq('cost_input_id', costInputId);
      if (delErr) throw delErr;
      const valid = editingCostItems.filter((i) => i.product_name?.trim());
      if (valid.length > 0) {
        const { error: insErr } = await supabase.from('cost_input_items').insert(valid.map((i, idx) => ({
          cost_input_id: costInputId,
          product_name: i.product_name,
          dn_size: i.dn_size || null,
          quantity: parseFloat(i.quantity) || 0,
          unit: i.unit || 'מטר',
          cost_price: parseFloat(i.cost_price) || 0,
          total_cost: parseFloat(i.total_cost) || 0,
          original_price: parseFloat(i.original_price) || null,
          original_currency: i.original_currency || null,
          item_type: i.item_type || null,
          sn: i.sn ? parseInt(i.sn) : null,
          pn: i.pn ? parseInt(i.pn) : null,
          length_m: i.length_m ? parseFloat(i.length_m) : null,
          sort_order: idx,
        })));
        if (insErr) throw insErr;
      }
      // Re-fetch with the real DB ids (and sort order) so per-row updates and the
      // 🔄 refresh-rate button — which target .eq('id', ...) — actually hit rows.
      const { data: reloaded } = await supabase.from('cost_input_items')
        .select('*').eq('cost_input_id', costInputId).order('sort_order');
      setCostInputItems((prev) => ({ ...prev, [costInputId]: reloaded || [] }));
      setEditingCostInput(null);
    } catch (err: any) {
      alert(`שגיאה: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function parseCostFile(fileList: FileList | File[], costInputId: string) {
    setParsingCostFile(true);
    // Snapshot the FileList into a stable array IMMEDIATELY (before any await).
    // The <input onChange> clears the input with `e.target.value = ''` right
    // after calling us, which empties the live FileList we were handed — so by
    // the time our async loops run, fileList.length is 0 and nothing extracts.
    // Array.from here captures the File objects while they're still present.
    const srcFiles = Array.from(fileList);
    try {
      // Save the source files as attachments on the cost input so the
      // original supplier quotes stay traceable from the parsed price. Track
      // failures (e.g. RLS denial for a marketing-only user) so we can warn —
      // otherwise the user sees "items extracted" while the source file is lost.
      let uploadFailures = 0;
      for (const f of srcFiles) {
        try {
          const saved = await uploadCostInputAttachment(costInputId, f);
          if (!saved) uploadFailures++;
        } catch { uploadFailures++; }
      }

      // Collect extracted rows from all files into one list. Excel is parsed
      // HERE in the browser (where the file already is) — heavy spreadsheets
      // that embed logos/EMF images can be ~1MB once base64-encoded, and
      // shipping that to the API was unreliable (the file arrived empty and
      // fell through to Gemini, which then hallucinated from its prompt
      // examples). PDFs/images still go to Gemini via /api/ai.
      const rawItems: any[] = [];
      const quoteInfo: any = {};
      let extractedBy = '';
      const geminiFiles: File[] = [];
      const excelErrors: string[] = [];

      for (const file of srcFiles) {
        // Detect Excel by EXTENSION/MIME, but don't trust them blindly — Safari
        // and some pickers report empty/garbled type and occasionally a name
        // without the extension. So: anything that isn't clearly a PDF/image is
        // *attempted* as a spreadsheet by reading its bytes (XLSX sniffs the
        // ZIP/OLE magic). Only genuine PDFs/images skip straight to Gemini.
        const isPdfOrImage = file.type.startsWith('image/')
          || file.type === 'application/pdf'
          || /\.(pdf|png|jpe?g|gif|webp|heic|bmp|tiff?)$/i.test(file.name);
        const looksExcel = /\.(xlsx|xlsm|xls)$/i.test(file.name)
          || file.type.includes('spreadsheet') || file.type.includes('ms-excel')
          || file.type.includes('officedocument');
        if (isPdfOrImage) { geminiFiles.push(file); continue; }
        try {
          const ab = await file.arrayBuffer();
          const result = parseExcelBOQ(new Uint8Array(ab), file.name);
          if (result && Array.isArray(result.data) && result.data.length) {
            rawItems.push(...result.data);
            if (!quoteInfo.supplier_name) Object.assign(quoteInfo, result.quote_info, quoteInfo);
            extractedBy = extractedBy ? 'mixed' : 'local_excel';
          } else if (looksExcel) {
            excelErrors.push(`לא זוהתה טבלת תמחור ב-"${file.name}" (צריך שורת כותרת עם קוטר/כמות/מחיר).`);
          } else {
            geminiFiles.push(file); // not a spreadsheet we could read → let Gemini try
          }
        } catch (e: any) {
          // Bytes aren't a spreadsheet (or it's corrupt). If it looked like
          // Excel, report; otherwise hand the original file to Gemini.
          if (looksExcel) excelErrors.push(`שגיאה בקריאת "${file.name}" (${file.type || 'ללא סוג'}): ${e?.message || 'קובץ פגום'}`);
          else geminiFiles.push(file);
        }
      }

      // Non-Excel files (PDF/image/CSV) → Gemini extraction on the server.
      if (geminiFiles.length > 0) {
        const filesArr: { base64: string; mimeType: string; name: string }[] = [];
        for (const file of geminiFiles) {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(((reader.result as string) || '').split(',')[1] || '');
            reader.onerror = () => reject(new Error('קריאת הקובץ נכשלה'));
            reader.readAsDataURL(file);
          });
          filesArr.push({ base64, mimeType: file.type, name: file.name });
        }
        const res = await fetch('/api/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: `חלץ את כל פריטי התמחור מ-${filesArr.length > 1 ? `${filesArr.length} הקבצים המצורפים (מכולם!)` : 'הקובץ המצורף'}. אלו קבצי תמחור/הצעת מחיר מספק צנרת GRP. חלץ: שם מוצר, קוטר DN, כמות, יחידה, מחיר ליחידה, סה"כ.`,
            files: filesArr,
          }),
        });
        const data = await res.json();
        if (Array.isArray(data?.data) && data.data.length) {
          rawItems.push(...data.data);
          if (!quoteInfo.supplier_name) Object.assign(quoteInfo, data.quote_info || {}, quoteInfo);
          extractedBy = extractedBy ? 'mixed' : (data.extracted_by || 'gemini');
        } else if (data?.error || data?.message) {
          excelErrors.push(data.error || data.message);
        }
      }

      if (rawItems.length === 0) {
        const dbg = srcFiles.map((f) => `"${f.name}" (${f.type || 'ללא סוג'}, ${Math.round(f.size / 1024)}KB)`).join(' ; ') || 'אין קבצים';
        alert((excelErrors.length ? excelErrors.join('\n') : 'לא הצלחתי לחלץ פריטים מהקובץ') + `\n\n[אבחון] ${dbg}`);
        return;
      }

      const qi = quoteInfo;
      const ci = costInputs.find((c) => c.id === costInputId);
      // A detected FOREIGN currency (from the file / Gemini) is authoritative.
      // 'ILS' from the parser only means "no currency marker found" — in that
      // case keep the currency the user chose on the cost input rather than
      // forcing ILS. (Price files often carry no currency indicator at all.)
      const detectedForeign =
        (qi.currency && qi.currency !== 'ILS' ? qi.currency : null) ||
        rawItems.find((i) => i.currency && i.currency !== 'ILS')?.currency ||
        null;
      const currency = detectedForeign || ci?.currency || 'ILS';
      const rate = ci?.exchange_rate || exchangeRates[currency]?.rate || 1;
      const isILS = currency === 'ILS';

      const items = rawItems.map((item: any) => {
        const origPrice = parseFloat(item.unit_price || item.cost_price) || 0;
        const costPrice = isILS ? origPrice : Math.round(origPrice * rate * 100) / 100;
        // Round away floating-point noise from Excel formula cells
        // (e.g. 51.300000000000004 → 51.3) so quantities display cleanly.
        const qty = Math.round((parseFloat(item.quantity) || 1) * 1000) / 1000;
        return {
          product_name: item.description || item.product_name || item.item_code || `${item.item_type || ''} DN${item.dn || ''}`.trim() || 'פריט',
          dn_size: item.dn ? `DN${item.dn}` : (item.dn_size || ''),
          quantity: qty,
          unit: item.price_per === 'unit' ? 'יח\'' : 'מטר',
          original_price: origPrice,
          original_currency: currency,
          cost_price: costPrice,
          total_cost: Math.round(qty * costPrice * 100) / 100,
          item_type: item.item_type || '',
          sn: item.sn || null,
          pn: item.pn || null,
          length_m: item.length_m || null,
        };
      });

      if (ci && ci.currency !== currency) {
        await supabase.from('cost_inputs').update({
          currency,
          exchange_rate: rate,
          exchange_rate_date: exchangeRates[currency]?.date || new Date().toISOString().split('T')[0],
        }).eq('id', costInputId);
        setCostInputs((prev) => prev.map((c) => c.id === costInputId ? { ...c, currency, exchange_rate: rate } : c));
      }

      // Append when adding more files to the same cost input; otherwise start fresh.
      setEditingCostItems((prev) => (editingCostInput === costInputId && prev.length > 0 ? [...prev, ...items] : items));
      setEditingCostInput(costInputId);
      const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₪';
      const partialNote = excelErrors.length ? `\n\n⚠️ ${excelErrors.join('\n')}` : '';
      const uploadNote = uploadFailures > 0
        ? `\n\n⚠️ ${uploadFailures} קבצי מקור לא נשמרו כצרופה — הפריטים חולצו אך הקובץ המקורי לא נשמר. נסה שוב, ואם זה חוזר ודא שיש לך הרשאת עריכה לפרויקטים.`
        : '';
      // Show which engine read the file: local Excel parser (reliable) vs
      // Gemini (used for PDF/images; can hallucinate on unreadable input).
      const sourceNote = extractedBy === 'local_excel'
        ? '\n\n📗 חולץ מקומית מהאקסל (קריאה מדויקת).'
        : extractedBy === 'gemini'
        ? '\n\n🤖 חולץ ע"י Gemini (PDF/תמונה) — מומלץ לוודא את הפריטים.'
        : extractedBy === 'mixed'
        ? '\n\n📗🤖 חולץ מאקסל + Gemini.'
        : '';
      alert(`Roxy חילצה ${items.length} פריטים${qi.supplier_name ? ` מ-${qi.supplier_name}` : ''}${qi.quote_ref ? ` (Ref: ${qi.quote_ref})` : ''} — מטבע: ${sym}${!isILS ? ` (שער: ${rate})` : ''}.\nאפשר להעלות עוד קובץ (יתווסף), ואז לבדוק וללחוץ שמור.${sourceNote}${partialNote}${uploadNote}`);
    } catch (err: any) {
      alert(`שגיאה: ${err.message}`);
    } finally {
      setParsingCostFile(false);
    }
  }

  // === Quote functions ===

  // Pull working pressure (PN, bar) + stiffness (SN, Pascal) from the project's
  // pipe_specs for a given DN. Matches the numeric part of dn_size (e.g. "DN700"
  // or "700") to pipe_specs.dn_mm. Returns nulls when there's no matching spec.
  function resolvePnSn(dnSize: string | null | undefined): { pn: number | null; sn: number | null } {
    if (dnSize == null) return { pn: null, sn: null };
    const m = String(dnSize).match(/\d+/);
    if (!m) return { pn: null, sn: null };
    const dn = parseInt(m[0], 10);
    const spec = pipeSpecs.find((s) => Number(s.dn_mm) === dn);
    if (!spec) return { pn: null, sn: null };
    return {
      pn: spec.pressure_bar != null ? Number(spec.pressure_bar) : null,
      sn: spec.stiffness_pascal != null ? Number(spec.stiffness_pascal) : null,
    };
  }

  function buildDocNumber(prefix: string, version?: number) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yy = String(now.getFullYear()).slice(-2);
    const pNum = String(projectNumber || 0).padStart(3, '0');
    const base = `${prefix}-${dd}${mm}${yy}-P${pNum}`;
    return version != null ? `${base}-V${String(version).padStart(2, '0')}` : base;
  }

  // Effective currency of a cost input (header, else the items' original currency) —
  // drives the currency-peg bullet in the quote's legal notes.
  function costInputCurrency(costInputId: string | null | undefined): string {
    if (!costInputId) return 'ILS';
    const ci = costInputs.find((c) => c.id === costInputId);
    return effectiveCurrency(ci, costInputItems[costInputId] || []);
  }

  async function createQuote() {
    if (!newQuote.client_name.trim()) return;
    const existingCount = quotes.filter((q) => q.status !== 'cancelled').length;
    const num = buildDocNumber('HM', existingCount + 1);
    const disclaimer = withCurrencyPegNote(DISCLAIMER_TEMPLATES[newQuote.disclaimer_type]?.text || '', costInputCurrency(newQuote.cost_input_id));
    const oh = newQuote.cost_source === 'internal' ? 0 : (newQuote.default_overheads_pct ?? 17);
    const pr = newQuote.default_profit_pct ?? 25;

    // Resolve the contact picker value into a real project_contacts id.
    // "cc:<id>" → materialize that customer contact into this project (reuse by
    // name when possible). "pc:<id>" → use directly. Empty → null.
    let resolvedContactId: string | null = null;
    if (newQuote.contact_id) {
      const [kind, id] = newQuote.contact_id.split(':');
      if (kind === 'pc' && id) {
        resolvedContactId = id;
      } else if (kind === 'cc' && id) {
        const cc = customerContacts.find((c) => c.id === id);
        if (cc) {
          const existing = contacts.find((c) => (c.name || '').trim() === (cc.name || '').trim() && (c.name || '').trim() !== '');
          if (existing) {
            resolvedContactId = existing.id;
          } else {
            const { data: inserted } = await supabase
              .from('project_contacts')
              .insert({ project_id: projectId, name: cc.name || '', role: cc.role || null, phone: cc.phone || null, email: cc.email || null, client_contact_id: cc.id })
              .select('id, role, name, phone, email')
              .single();
            if (inserted) {
              setContacts((prev) => [...prev, inserted]);
              resolvedContactId = inserted.id;
            }
          }
        }
      } else if (!kind.includes(':') && newQuote.contact_id.length > 8) {
        // Legacy plain uuid (no prefix) — treat as project_contact id.
        resolvedContactId = newQuote.contact_id;
      }
    }

    const { data: q, error } = await supabase.from('quotes').insert({
      project_id: projectId, quote_number: num, client_name: newQuote.client_name,
      customer_id: newQuote.customer_id || null,
      contact_id: resolvedContactId,
      status: 'draft', tier: newQuote.tier, cost_source: newQuote.cost_source, supplier_name: newQuote.supplier_name,
      cost_input_id: newQuote.cost_input_id || null,
      default_overheads_pct: oh,
      default_profit_pct: pr,
      payment_terms: newQuote.payment_terms, disclaimer_type: newQuote.disclaimer_type,
      disclaimer_text: disclaimer, global_discount_pct: 0, discount_amount: 0, total_amount: 0, total_cost: 0, notes: newQuote.notes,
      delivery_time: DEFAULT_DELIVERY_TIME,
    }).select().single();
    if (error) { alert(`שגיאה: ${error.message}`); return; }
    setShowNewQuote(false);

    const ciItems = newQuote.cost_input_id ? (costInputItems[newQuote.cost_input_id] || []) : [];
    const preItems = ciItems.length > 0
      ? ciItems.map((ci: any) => {
          const unitPrice = calcSellingPrice(parseFloat(ci.cost_price) || 0, oh, pr);
          const spec = resolvePnSn(ci.dn_size);
          return {
            product_name: ci.product_name, dn_size: ci.dn_size, quantity: ci.quantity, unit: ci.unit,
            cost_price: ci.cost_price, overheads_pct: oh, profit_pct: pr, discount_pct: 0,
            unit_price: unitPrice, total_price: (ci.quantity || 0) * unitPrice, notes: '',
            pn: ci.pn ?? spec.pn, sn: ci.sn ?? spec.sn, length_m: ci.length_m ?? null,
          };
        })
      : [{ product_name: '', dn_size: '', quantity: 0, unit: 'מטר', cost_price: 0, overheads_pct: oh, profit_pct: pr, discount_pct: 0, unit_price: 0, total_price: 0, notes: '', pn: null, sn: null, length_m: null }];

    setNewQuote({
      client_name: '', customer_id: '', contact_id: '', cost_input_id: '', cost_source: 'supplier', supplier_name: '',
      default_overheads_pct: 17, default_profit_pct: 25,
      disclaimer_type: 'grp_pipe', payment_terms: DEFAULT_QUOTE_PAYMENT_TERMS, notes: '',
      tier: 'contractor_pre_tender',
    });
    setQuotes((prev) => [q, ...prev]);
    setEditingQuote(q.id);
    setEditingItems(preItems);
    setExpandedQuote(q.id);
  }

  // Clone a quote (all items + terms) into a fresh draft — e.g. to send the same
  // offer to another customer. The recipient (customer/contact) and the frozen
  // snapshot are reset so the copy can be re-addressed.
  async function duplicateQuote(quoteId: string) {
    const src = quotes.find((x) => x.id === quoteId);
    if (!src) return;
    const existingCount = quotes.filter((x) => x.status !== 'cancelled').length;
    const autoNum = buildDocNumber('HM', existingCount + 1);

    // Let the user set the copy's number/title (defaults to the next auto number;
    // handy for bumping a version, e.g. …-V08 → …-V09).
    const entered = window.prompt('מספר ההצעה המשוכפלת:', autoNum);
    if (entered === null) return; // cancelled
    const num = entered.trim() || autoNum;

    const { data: nq, error } = await supabase.from('quotes').insert({
      project_id: projectId, quote_number: num, client_name: '',
      customer_id: null, contact_id: null, contact_snapshot: null,
      status: 'draft', tier: src.tier, cost_source: src.cost_source, supplier_name: src.supplier_name,
      cost_input_id: src.cost_input_id || null,
      default_overheads_pct: src.default_overheads_pct, default_profit_pct: src.default_profit_pct,
      payment_terms: src.payment_terms, disclaimer_type: src.disclaimer_type, disclaimer_text: src.disclaimer_text,
      global_discount_pct: src.global_discount_pct || 0, discount_amount: src.discount_amount || 0, total_amount: src.total_amount || 0, total_cost: src.total_cost || 0,
      currency: src.currency || 'ILS', fx_rate: src.fx_rate || null, fx_rate_date: src.fx_rate_date || null,
      notes: src.notes, delivery_time: src.delivery_time,
      // Carry the contract terms over so the duplicate starts identical.
      contract_template_id: src.contract_template_id || null,
      contract_overrides: src.contract_overrides || null,
    }).select().single();
    if (error || !nq) { alert(`שגיאה בשכפול: ${error?.message || ''}`); return; }

    const { data: srcItems } = await supabase.from('quote_items').select('*').eq('quote_id', quoteId).order('sort_order');
    if (srcItems && srcItems.length) {
      const rows = srcItems.map(({ id, quote_id, created_at, ...rest }: any) => ({ ...rest, quote_id: nq.id }));
      await supabase.from('quote_items').insert(rows);
    }
    const { data: newItems } = await supabase.from('quote_items').select('*').eq('quote_id', nq.id).order('sort_order');

    const links = quoteDrawings[quoteId] || [];
    if (links.length) {
      await supabase.from('quote_drawings').insert(links.map((aid) => ({ quote_id: nq.id, attachment_id: aid })));
      setQuoteDrawings((prev) => ({ ...prev, [nq.id]: [...links] }));
    }

    setQuotes((prev) => [nq, ...prev]);
    setQuoteItems((prev) => ({ ...prev, [nq.id]: newItems || [] }));
    setExpandedQuote(nq.id);
    alert(`✅ ההצעה שוכפלה כטיוטה חדשה (${num}).\nבחר לקוח/איש קשר חדש ושלח.`);
  }

  function startEditQuote(quoteId: string) {
    const q = quotes.find((x) => x.id === quoteId);
    const items = quoteItems[quoteId] || [];
    const oh = q?.default_overheads_pct ?? 17;
    const pr = q?.default_profit_pct ?? 25;
    setEditingQuote(quoteId);
    setEditingItems(items.length > 0
      ? items.map((i) => ({ ...i, length_m: i.length_m ?? defaultLengthM(i.product_name, i.dn_size) }))
      : [{ product_name: '', dn_size: '', quantity: 0, unit: 'מטר', cost_price: 0, overheads_pct: oh, profit_pct: pr, discount_pct: 0, unit_price: 0, total_price: 0, notes: '' }]
    );
  }

  function cancelEditQuote() {
    setEditingQuote(null);
  }

  function updateItem(idx: number, field: string, val: any) {
    setEditingItems((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: val };
      // Auto-fill the unit length from the product type (pipe 5.7 / rocker 2×DN)
      // whenever it's still empty — never overwrite a value the user typed.
      if ((field === 'product_name' || field === 'dn_size') &&
          (next[idx].length_m == null || next[idx].length_m === '')) {
        const def = defaultLengthM(next[idx].product_name, next[idx].dn_size);
        if (def != null) next[idx].length_m = def;
      }
      if (['quantity', 'cost_price', 'overheads_pct', 'profit_pct', 'unit_price', 'discount_pct'].includes(field)) {
        const cost = parseFloat(next[idx].cost_price) || 0;
        const oh = parseFloat(next[idx].overheads_pct) || 0;
        const qty = parseFloat(next[idx].quantity) || 0;
        const disc = parseFloat(next[idx].discount_pct) || 0;
        if (field === 'unit_price') {
          const up = parseFloat(val) || 0;
          const costWithOH = cost * (1 + oh / 100);
          if (costWithOH > 0 && up > 0) {
            // profit is a gross margin "from below": up = costWithOH / (1 − profit%)
            // ⇒ profit% = (1 − costWithOH / up) × 100
            next[idx].profit_pct = Math.round((1 - costWithOH / up) * 10000) / 100;
          }
        } else {
          const pr = parseFloat(next[idx].profit_pct) || 0;
          next[idx].unit_price = calcSellingPrice(cost, oh, pr);
        }
        const lineTotal = qty * (parseFloat(next[idx].unit_price) || 0);
        next[idx].total_price = disc > 0 ? Math.round(lineTotal * (1 - disc / 100) * 100) / 100 : lineTotal;
      }
      return next;
    });
  }

  // Apply one profit % across a category of items at once.
  // 'pipe' = full-length pipe runs only; 'accessory' = fittings + short pipes (rokers).
  function bulkSetProfit(category: 'pipe' | 'accessory' | 'all', profitPct: number) {
    setEditingItems((prev) => prev.map((item) => {
      if (category !== 'all' && itemCategory(item.product_name) !== category) return item;
      const cost = parseFloat(item.cost_price) || 0;
      const oh = parseFloat(item.overheads_pct) || 0;
      const qty = parseFloat(item.quantity) || 0;
      const disc = parseFloat(item.discount_pct) || 0;
      const unitPrice = calcSellingPrice(cost, oh, profitPct);
      const lineTotal = qty * unitPrice;
      return {
        ...item,
        profit_pct: profitPct,
        unit_price: unitPrice,
        total_price: disc > 0 ? Math.round(lineTotal * (1 - disc / 100) * 100) / 100 : lineTotal,
      };
    }));
  }

  async function setQuoteContact(quoteId: string, contactId: string) {
    const value = contactId || null;
    await supabase.from('quotes').update({ contact_id: value, updated_at: new Date().toISOString() }).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, contact_id: value } : q));
  }

  async function setQuoteNotes(quoteId: string, notes: string) {
    const value = notes.trim() ? notes.trim() : null;
    await supabase.from('quotes').update({ notes: value, updated_at: new Date().toISOString() }).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, notes: value } : q));
  }

  // Dropdown values are prefixed: "pc:<id>" = project contact, "cc:<id>" = customer
  // contact. A quote's contact_id must reference project_contacts (the preview reads
  // from there), so a chosen customer contact is first materialized into this project.
  async function assignQuoteContact(quoteId: string, value: string) {
    if (!value) { await setQuoteContact(quoteId, ''); return; }
    const [kind, id] = value.split(':');
    if (kind === 'pc') { await setQuoteContact(quoteId, id); return; }
    if (kind !== 'cc') return;

    const cc = customerContacts.find((c) => c.id === id);
    if (!cc) return;

    // Reuse a project contact with the same name if one already exists.
    const existing = contacts.find((c) => (c.name || '').trim() === (cc.name || '').trim() && (c.name || '').trim() !== '');
    if (existing) { await setQuoteContact(quoteId, existing.id); return; }

    const { data: inserted, error } = await supabase
      .from('project_contacts')
      .insert({ project_id: projectId, name: cc.name || '', role: cc.role || 'איש קשר', phone: cc.phone || null, email: cc.email || null, client_contact_id: cc.id })
      .select('id, role, name, phone, email')
      .single();
    if (error || !inserted) { alert(`שגיאה בהוספת איש הקשר: ${error?.message || ''}`); return; }
    setContacts((prev) => [...prev, inserted]);
    await setQuoteContact(quoteId, inserted.id);
  }

  // Add a contact to the customer master straight from the quote card (so the
  // user needn't leave for the customer card). Returns the new client_contact;
  // the caller then assigns it with assignQuoteContact(`cc:${id}`), which also
  // materializes it as a project contact.
  async function addCustomerContact(customerId: string, c: { name: string; role?: string; phone?: string; email?: string }) {
    const name = (c.name || '').trim();
    if (!customerId || !name) return null;
    const dup = customerContacts.find((x) => x.client_id === customerId && (x.name || '').trim() === name);
    if (dup) return dup;
    const { data, error } = await supabase
      .from('client_contacts')
      .insert({ client_id: customerId, name, role: c.role?.trim() || null, phone: c.phone?.trim() || null, email: c.email?.trim() || null })
      .select('id, client_id, name, role, phone, email')
      .single();
    if (error || !data) { alert(`שגיאה בהוספת איש הקשר: ${error?.message || ''}`); return null; }
    setCustomerContacts((prev) => [...prev, data]);
    return data;
  }

  async function setQuoteCustomer(quoteId: string, customerId: string) {
    const value = customerId || null;
    // When a customer is chosen, reflect its name as the quote's recipient name.
    const name = value ? (customers.find((c) => c.id === value)?.name || null) : null;
    const patch: any = { customer_id: value, updated_at: new Date().toISOString() };
    if (name) patch.client_name = name;
    await supabase.from('quotes').update(patch).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, customer_id: value, ...(name ? { client_name: name } : {}) } : q));
  }

  // Re-link a quote to a different cost input (used on a duplicated draft
  // when the user wants to base it on another supplier quote). If the link
  // changes to a real cost input, the quote's items are replaced (after
  // confirmation) with rows derived from that cost input — using the quote's
  // own overheads/profit defaults to compute selling prices.
  async function setQuoteCostInput(quoteId: string, costInputId: string) {
    const value = costInputId || null;
    const quote = quotes.find((q) => q.id === quoteId);

    // Just clearing the link — keep the items, only update the field.
    if (!value) {
      await supabase.from('quotes').update({ cost_input_id: null, updated_at: new Date().toISOString() }).eq('id', quoteId);
      setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, cost_input_id: null } : q));
      return;
    }

    const currentItems = quoteItems[quoteId] || [];
    if (currentItems.length > 0 && !confirm('שינוי הקישור לתמחור יחליף את הפריטים בהצעה (תיאורים, כמויות ועלויות) על-פי התמחור החדש. להמשיך?')) return;

    // Pull the new cost input's items (prefer local cache, fall back to DB).
    let srcItems = costInputItems[value];
    if (!srcItems) {
      const { data } = await supabase.from('cost_input_items').select('*').eq('cost_input_id', value).order('sort_order');
      srcItems = data || [];
    }

    const oh = parseFloat(quote?.default_overheads_pct ?? '17') || 0;
    const pr = parseFloat(quote?.default_profit_pct ?? '25') || 0;
    const newItems = srcItems.map((ci: any, idx: number) => {
      const cost = parseFloat(ci.cost_price) || 0;
      const qty = parseFloat(ci.quantity) || 0;
      const unitPrice = calcSellingPrice(cost, oh, pr);
      const spec = resolvePnSn(ci.dn_size);
      return {
        quote_id: quoteId,
        product_name: ci.product_name || '',
        dn_size: ci.dn_size || null,
        quantity: qty,
        unit: ci.unit || 'מטר',
        cost_price: cost,
        overheads_pct: oh,
        profit_pct: pr,
        discount_pct: 0,
        unit_price: unitPrice,
        total_price: Math.round(qty * unitPrice * 100) / 100,
        notes: '',
        pn: ci.pn ?? spec.pn,
        sn: ci.sn ?? spec.sn,
        length_m: ci.length_m ?? null,
        sort_order: idx,
      };
    });

    const totalCost = newItems.reduce((s, i) => s + (i.cost_price * i.quantity), 0);
    const totalAmount = newItems.reduce((s, i) => s + i.total_price, 0);

    // Atomic replace: the RPC does DELETE+INSERT in one transaction, so a failed
    // insert rolls the delete back and the quote keeps its old items (instead of
    // ending up empty in the DB while the cache still shows the old rows).
    const { error: rpcErr } = await supabase.rpc('replace_quote_items', {
      p_quote_id: quoteId, p_items: newItems,
    });
    if (rpcErr) { alert(`שגיאה בהחלפת הפריטים: ${rpcErr.message}`); return; }

    // The new pricing may be pegged to a foreign rate — make sure the legal
    // notes carry the peg bullet (added once; the user can still delete it).
    const disclaimerText = withCurrencyPegNote(quote?.disclaimer_text, effectiveCurrency(costInputs.find((c) => c.id === value), srcItems));
    await supabase.from('quotes').update({
      cost_input_id: value, total_cost: totalCost, total_amount: totalAmount, disclaimer_text: disclaimerText, updated_at: new Date().toISOString(),
    }).eq('id', quoteId);

    const { data: reloaded } = await supabase.from('quote_items').select('*').eq('quote_id', quoteId).order('sort_order');
    setQuoteItems((prev) => ({ ...prev, [quoteId]: reloaded || [] }));
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, cost_input_id: value, total_cost: totalCost, total_amount: totalAmount, disclaimer_text: disclaimerText } : q));
    if (editingQuote === quoteId) setEditingQuote(null); // exit any in-progress edit so the new items show
    // Whole item set replaced → match every pipe spec against the library.
    await autoAttachSpecs(quoteId, reloaded || []);
  }

  // Pick a contract-terms template for a quote. Clears any quote-specific
  // overrides so the new template's content is rendered cleanly.
  async function setQuoteContractTemplate(quoteId: string, templateId: string) {
    const value = templateId || null;
    await supabase.from('quotes').update({
      contract_template_id: value, contract_overrides: null, updated_at: new Date().toISOString(),
    }).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, contract_template_id: value, contract_overrides: null } : q));
  }

  // Save quote-specific overrides of the contract terms (per-quote customization,
  // doesn't touch the template). Pass null to clear.
  async function setQuoteContractOverrides(quoteId: string, overrides: any) {
    await supabase.from('quotes').update({
      contract_overrides: overrides, updated_at: new Date().toISOString(),
    }).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, contract_overrides: overrides } : q));
  }

  // Toggle the unified field-works section ("עבודות שטח באתר הלקוח") on a quote:
  // resolve the quote's current sections (overrides > template > code fallback),
  // swap the section to its ON/OFF build (opening clause: כוללת / אינה כוללת),
  // renumber the document, and store as contract_overrides — so the preview,
  // the public page and the issue-time snapshot all see it.
  async function toggleFieldWorksTerms(quoteId: string, on: boolean) {
    const q = quotes.find((x) => x.id === quoteId);
    if (!q) return;
    let sections: any[] = Array.isArray(q.contract_overrides) && q.contract_overrides.length ? q.contract_overrides : [];
    if (!sections.length) {
      if (q.contract_template_id) {
        const tpl = await fetchTemplateContent(q.contract_template_id);
        sections = tpl?.content || [];
      } else {
        sections = CONTRACT_SECTIONS.map((s: any) => ({ title: s.title, clauses: s.clauses.map((c: any) => ({ ...c })) }));
      }
    }
    await setQuoteContractOverrides(quoteId, applyFieldWorks(sections, on));
  }

  // Fetch a template's full content (the list cache only holds id/name).
  async function fetchTemplateContent(templateId: string) {
    const { data, error } = await supabase.from('contract_term_templates').select('*').eq('id', templateId).single();
    if (error) { console.error('[contract template] fetch error', error); return null; }
    return data;
  }

  async function refreshContractTemplates() {
    const { data } = await supabase.from('contract_term_templates').select('id, name, description, is_default').order('is_default', { ascending: false }).order('name');
    setContractTemplates(data || []);
  }

  // Pulls fresh project-level attachments (drawings + specs) so newly uploaded
  // files show up in the quote-card linking checkboxes without a full reload.
  async function refreshProjectDrawings() {
    const { data } = await supabase
      .from('attachments')
      .select('id, file_name, file_url, drawing_number, file_type')
      .eq('project_id', projectId)
      .eq('entity_type', 'project')
      .in('file_type', ['drawing', 'spec'])
      .order('created_at');
    setProjectDrawings(data || []);
  }

  async function refreshCustomers() {
    // Reload BOTH the customer list and their contacts — a newly-added
    // client_contact must reach customerContacts, otherwise the quote's contact
    // picker keeps showing the stale list (missing the new contact).
    const [{ data: cl }, { data: cc }] = await Promise.all([
      supabase.from('clients').select('id, name').order('name'),
      supabase.from('client_contacts').select('id, client_id, name, role, phone, email').order('created_at'),
    ]);
    setCustomers(cl || []);
    setCustomerContacts(cc || []);
  }

  // Spec library → quote: attach the data sheet matching each pipe line
  // (family + DN/OD + PN + SN) to a DRAFT quote. A library sheet becomes a
  // project spec attachment (same storage object, no bytes copied) linked via
  // quote_drawings — the exact path a hand-picked spec takes, so the PDF and the
  // public share page need nothing special. `onlyKeys` limits the run to specs
  // that just appeared in the quote, so a sheet the user unticked isn't forced
  // back on every save.
  async function autoAttachSpecs(quoteId: string, items: any[], onlyKeys?: Set<string>) {
    const quote = quotes.find((x) => x.id === quoteId);
    if (quote && quote.status !== 'draft') return;
    if (onlyKeys && onlyKeys.size === 0) return;
    const { matched, missing } = matchQuoteItems(items, specLibrary, onlyKeys);
    if (!matched.length && !missing.length) return;

    const [{ data: projAtts }, { data: links }] = await Promise.all([
      supabase.from('attachments').select('id, file_name, file_url, drawing_number, file_type')
        .eq('project_id', projectId).eq('entity_type', 'project').eq('file_type', 'spec'),
      supabase.from('quote_drawings').select('attachment_id').eq('quote_id', quoteId),
    ]);
    const linked = new Set<string>((links || []).map((l: any) => l.attachment_id));
    const newAtts: any[] = [];
    const attached: string[] = [];
    let failure = '';
    for (const row of matched) {
      let att: any = (projAtts || []).find((a: any) => a.file_url === row.file_url);
      if (!att) {
        const { data, error } = await supabase.from('attachments').insert({
          entity_type: 'project', entity_id: projectId, project_id: projectId,
          file_name: row.file_name, file_url: row.file_url, file_type: 'spec',
        }).select('id, file_name, file_url, drawing_number, file_type').single();
        if (error || !data) { failure = error?.message || 'insert failed'; continue; }
        att = data;
        newAtts.push(data);
      }
      if (linked.has(att.id)) continue;
      const { error: linkErr } = await supabase.from('quote_drawings').insert({ quote_id: quoteId, attachment_id: att.id });
      if (linkErr) { failure = linkErr.message; continue; }
      linked.add(att.id);
      attached.push(row.title || row.file_name);
    }
    if (newAtts.length) setProjectDrawings((prev) => [...prev, ...newAtts]);
    setQuoteDrawings((prev) => ({ ...prev, [quoteId]: Array.from(linked) }));

    if (attached.length) {
      toast.show(`צורפו להצעה ${attached.length} מפרטים טכניים מהמאגר: ${attached.join(' · ')}`, { variant: 'success', duration: 6000 });
    }
    if (missing.length) {
      toast.show(`אין במאגר מפרט טכני ל: ${missing.map((m) => m.label).join(' · ')}`, { variant: 'warning', duration: 8000 });
    }
    if (failure) toast.show(`צירוף מפרט מהמאגר נכשל: ${failure}`, { variant: 'danger', duration: 8000 });
  }

  // "מפרט משלי": upload a spec straight from the quote card — saved as a
  // project spec (same path/shape as the project page's מפרטים tab) and linked
  // to this quote. A library sheet the user doesn't want is just unticked.
  async function uploadQuoteSpec(quoteId: string, file: File): Promise<boolean> {
    const path = `${projectId}/specs/${Date.now()}.${safeExt(file)}`;
    const { error: upErr } = await supabase.storage.from('project-files').upload(path, file, { contentType: file.type || 'application/octet-stream' });
    if (upErr) { toast.show(`העלאת המפרט נכשלה: ${upErr.message}`, { variant: 'danger' }); return false; }
    const { data: att, error: insErr } = await supabase.from('attachments').insert({
      entity_type: 'project', entity_id: projectId, project_id: projectId,
      file_name: file.name, file_url: path, file_type: 'spec', file_size_bytes: file.size,
    }).select('id, file_name, file_url, drawing_number, file_type').single();
    if (insErr || !att) {
      await supabase.storage.from('project-files').remove([path]);
      toast.show(`שמירת המפרט נכשלה: ${insErr?.message || ''}`, { variant: 'danger' });
      return false;
    }
    setProjectDrawings((prev) => [...prev, att]);
    const { error: linkErr } = await supabase.from('quote_drawings').insert({ quote_id: quoteId, attachment_id: att.id });
    if (linkErr) { toast.show(`המפרט נשמר בפרויקט אך לא צורף להצעה: ${linkErr.message}`, { variant: 'warning' }); return true; }
    setQuoteDrawings((prev) => ({ ...prev, [quoteId]: [...(prev[quoteId] || []), att.id] }));
    toast.show(`המפרט "${file.name}" צורף להצעה`, { variant: 'success' });
    return true;
  }

  async function toggleQuoteDrawing(quoteId: string, attachmentId: string) {
    const current = quoteDrawings[quoteId] || [];
    const isOn = current.includes(attachmentId);
    if (isOn) {
      await supabase.from('quote_drawings').delete().eq('quote_id', quoteId).eq('attachment_id', attachmentId);
      setQuoteDrawings((prev) => ({ ...prev, [quoteId]: (prev[quoteId] || []).filter((x) => x !== attachmentId) }));
    } else {
      await supabase.from('quote_drawings').insert({ quote_id: quoteId, attachment_id: attachmentId });
      setQuoteDrawings((prev) => ({ ...prev, [quoteId]: [...(prev[quoteId] || []), attachmentId] }));
    }
  }

  async function saveQuoteItems(quoteId: string) {
    setSaving(true);
    try {
      await supabase.from('quote_items').delete().eq('quote_id', quoteId);
      const valid = editingItems.filter((i) => i.product_name?.trim());
      const prevSpecKeys = specTargetKeys(quoteItems[quoteId] || []);
      const rows = valid.map((i, idx) => {
        const spec = resolvePnSn(i.dn_size);
        const hasPn = i.pn != null && i.pn !== '';
        const hasSn = i.sn != null && i.sn !== '';
        return {
          quote_id: quoteId, product_name: i.product_name, dn_size: i.dn_size || null,
          quantity: parseFloat(i.quantity) || 0, unit: i.unit || 'מטר',
          cost_price: parseFloat(i.cost_price) || 0, overheads_pct: parseFloat(i.overheads_pct) || 0,
          profit_pct: parseFloat(i.profit_pct) || 0, discount_pct: parseFloat(i.discount_pct) || 0,
          unit_price: parseFloat(i.unit_price) || 0, total_price: parseFloat(i.total_price) || 0,
          notes: i.notes || '',
          pn: hasPn ? parseFloat(i.pn) : spec.pn,
          sn: hasSn ? parseInt(i.sn) : spec.sn,
          length_m: i.length_m != null && i.length_m !== '' ? parseFloat(i.length_m) : null,
          sort_order: idx,
          requires_production: !!i.requires_production,
          production_input: i.requires_production ? (i.production_input || i.product_name || null) : null,
          production_notes: i.requires_production ? (i.production_notes || null) : null,
        };
      });
      if (rows.length > 0) await supabase.from('quote_items').insert(rows);
      const totalSell = valid.reduce((s, i) => s + (parseFloat(i.total_price) || 0), 0);
      const totalCost = valid.reduce((s, i) => s + ((parseFloat(i.cost_price) || 0) * (parseFloat(i.quantity) || 0)), 0);
      await supabase.from('quotes').update({ total_amount: totalSell, total_cost: totalCost, updated_at: new Date().toISOString() }).eq('id', quoteId);
      setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, total_amount: totalSell, total_cost: totalCost } : q));
      setQuoteItems((prev) => ({ ...prev, [quoteId]: valid }));
      setEditingQuote(null);
      // New pipe specs in this save → attach their sheets from the library.
      const newKeys = new Set(Array.from(specTargetKeys(rows)).filter((k) => !prevSpecKeys.has(k)));
      await autoAttachSpecs(quoteId, rows, newKeys);
    } catch (err: any) {
      alert(`שגיאה: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function updateQuoteStatus(quoteId: string, status: string, extra?: Record<string, any>) {
    const q = quotes.find((x) => x.id === quoteId);
    // Issue gate: a quote cannot go out with a line whose total quantity is not
    // a whole multiple of its unit length (fractional units — marked red in the
    // editor). Fix the quantity or the unit length first.
    if (status === 'sent') {
      const its = quoteItems[quoteId] || [];
      const offenders = its
        .map((i, idx) => {
          // Piece-counted parts (elbow / חיוץ / מצוף) are exempt — their length
          // is a spec, not a divisor, so a "fraction" there is not an error.
          if (!isLengthBased(i.item_type, i.product_name)) return null;
          const len = parseFloat(i.length_m) || 0;
          const qty = parseFloat(i.quantity) || 0;
          const units = len > 0 ? qty / len : 0;
          return len > 0 && qty > 0 && Math.abs(units - Math.round(units)) > 0.001
            ? `שורה ${idx + 1} (${i.product_name || ''}): ${qty} ÷ ${len} = ${Math.round(units * 100) / 100} יחידות`
            : null;
        })
        .filter(Boolean);
      if (offenders.length) {
        alert(`לא ניתן להוציא את ההצעה — יש שורות עם שברי יחידות (הכמות אינה כפולה שלמה של אורך היחידה):\n\n${offenders.join('\n')}\n\nעדכן את הכמות או את אורך היחידה בעורך הפריטים.`);
        return;
      }
      // A foreign-currency quote must carry the locked rate it is priced at.
      const cur = (q?.currency || 'ILS').toUpperCase();
      if (cur !== 'ILS' && !(parseFloat(q?.fx_rate) > 0)) {
        alert(`לא ניתן להוציא את ההצעה — חסר שער חליפין ל-${cur}. בחר מחדש את מטבע ההצעה כדי לנעול את השער.`);
        return;
      }
    }
    const now = new Date().toISOString();
    const patch: any = { status, updated_at: now, ...(extra || {}) };
    // Freeze the printed quote date the first time it's issued — updated_at keeps
    // moving on later back-office edits, sent_at must not.
    if ((status === 'sent' || status === 'signed') && q && !q.sent_at) {
      patch.sent_at = now;
      // Start the expiry clock: valid_until was never written anywhere, so all
      // the "פג תוקף" displays could never fire. 45 days unless already set.
      if (!q.valid_until) {
        const vu = new Date(now); vu.setDate(vu.getDate() + 45);
        patch.valid_until = vu.toISOString().slice(0, 10);
      }
    }
    await supabase.from('quotes').update(patch).eq('id', quoteId);
    setQuotes((prev) => prev.map((x) => x.id === quoteId ? { ...x, ...patch } : x));

    // Freeze the contact on the quote the first time it goes out, so later edits
    // to the contact (sync in either direction) don't change an issued quote.
    if (status === 'sent' || status === 'signed') {
      if (q && !q.contact_snapshot) {
        // Snapshot ONLY the explicitly linked addressee. Falling back to
        // contacts[0] would silently freeze the wrong person (often the planner)
        // when the linked contact was deleted between draft and send.
        const c = q.contact_id ? contacts.find((x) => x.id === q.contact_id) : null;
        if (c) {
          // Freeze the customer's ח.פ. into the snapshot too — the public share
          // page (anon) can't read the clients table, so this is its only source.
          let taxId: string | null = null;
          if (q.customer_id) {
            const { data: cl } = await supabase.from('clients').select('tax_id').eq('id', q.customer_id).single();
            taxId = cl?.tax_id || null;
          }
          const snap = {
            name: c.name || '', role: c.role || '', phone: c.phone || '', email: c.email || '',
            company: q.customer_id ? (customers.find((cu) => cu.id === q.customer_id)?.name || null) : null,
            tax_id: taxId,
          };
          await supabase.from('quotes').update({ contact_snapshot: snap }).eq('id', quoteId);
          setQuotes((prev) => prev.map((x) => x.id === quoteId ? { ...x, contact_snapshot: snap } : x));
        }
      }
      // Freeze the contract terms. Resolve the same way the preview does
      // (template content, else the hard-coded fallback sections) and snapshot
      // it — even without a template — so editing lib/contract-terms.ts can't
      // retroactively change an already-issued quote.
      if (q && !q.contract_overrides) {
        let content: any = null;
        if (q.contract_template_id) {
          const tpl = await fetchTemplateContent(q.contract_template_id);
          content = tpl?.content || null;
        }
        if (!content) content = CONTRACT_SECTIONS;
        if (content) {
          await supabase.from('quotes').update({ contract_overrides: content }).eq('id', quoteId);
          setQuotes((prev) => prev.map((x) => x.id === quoteId ? { ...x, contract_overrides: content } : x));
        }
      }
    }

    if (status === 'signed') {
      // Create the production order — but only once. Re-signing a quote (e.g.
      // toggling status back and forth) must not spawn duplicate orders.
      const alreadyOrdered = orders.some((o) => o.quote_id === quoteId);
      if (!alreadyOrdered) {
        const { data: existingOrd } = await supabase.from('orders').select('id').eq('quote_id', quoteId).maybeSingle();
        if (!existingOrd) {
          const orderNum = q?.quote_number ? q.quote_number.replace(/^HM/, 'HZ') : `HZ-${Date.now().toString(36).toUpperCase()}`;
          // Customer-order serial (מ"ס) — yearly running number, assigned by the DB.
          const { data: msNumber } = await supabase.rpc('next_doc_number', { p_kind: 'ms' });
          const { data: ord } = await supabase.from('orders').insert({
            project_id: projectId, quote_id: quoteId, order_number: orderNum,
            ms_number: msNumber || null,
            status: 'pending', total_amount: q?.total_amount || 0, advance_percent: 40,
          }).select().single();
          if (ord) {
            setOrders((prev) => [ord, ...prev]);
            // Lines marked "ייצור בישראל" become factory work items:
            // input (purchased material) → output (what the customer bought).
            const { data: prodLines } = await supabase.from('quote_items')
              .select('id, product_name, production_input, production_notes, quantity, unit, dn_size')
              .eq('quote_id', quoteId).eq('requires_production', true);
            if (prodLines && prodLines.length) {
              const { error: wiErr } = await supabase.from('production_work_items').insert(prodLines.map((li: any) => ({
                order_id: ord.id,
                quote_item_id: li.id,
                input_desc: li.production_input || li.product_name || '',
                output_desc: li.product_name || '',
                quantity: li.quantity ?? null,
                unit: li.unit || null,
                dn: parseInt(String(li.dn_size || '').replace(/\D/g, ''), 10) || null,
                notes: li.production_notes || null,
              })));
              if (wiErr) console.error('[sign] production_work_items insert failed:', wiErr.message);
            }
          }
        }
      }
      // The project total follows the signed quotes: flag every signed quote as
      // counting toward it and unflag the rest (a deal closed on these). The DB
      // trigger turns the flags into projects.order_value; the user can re-pick
      // by hand afterwards.
      const signedIds = quotes.filter((x) => x.id === quoteId || x.status === 'signed').map((x) => x.id);
      const dropIds = quotes.filter((x) => x.in_project_total && !signedIds.includes(x.id)).map((x) => x.id);
      const { error: markErr } = await supabase.from('quotes').update({ in_project_total: true }).in('id', signedIds);
      if (markErr) console.error('[sign] project-total flag failed:', markErr.message);
      else {
        if (dropIds.length > 0) await supabase.from('quotes').update({ in_project_total: false }).in('id', dropIds);
        setQuotes((prev) => prev.map((x) => ({ ...x, in_project_total: signedIds.includes(x.id) })));
      }

      // Hand off to the import module (server-side — the signer usually lacks
      // import.edit, so RLS would block a direct insert). The route decides
      // CONDITIONALLY whether to seed a draft: only for an external supplier in a
      // foreign currency. ILS/internal pricing returns { created:false, reason }
      // and no draft/alert is made. The production order above is created either
      // way. Best-effort: on failure the /import worklist still flags the quote.
      try {
        const res = await fetch('/api/import/from-quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quoteId }),
        });
        const out = await res.json().catch(() => null);
        if (out && out.created === false) {
          console.info('[from-quote] no import draft:', out.reason, '—', out.message);
        }
      } catch { /* non-fatal */ }
    }
  }

  async function deleteQuote(quoteId: string) {
    await supabase.from('quotes').delete().eq('id', quoteId);
    setQuotes((prev) => prev.filter((q) => q.id !== quoteId));
    if (editingQuote === quoteId) setEditingQuote(null);
  }

  async function updateGlobalDiscount(quoteId: string, pct: number) {
    await supabase.from('quotes').update({ global_discount_pct: pct, updated_at: new Date().toISOString() }).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, global_discount_pct: pct } : q));
  }

  // Flag/unflag a quote as counting toward the project total (סך הפרויקט). The
  // DB trigger recomputes projects.order_value from the flagged quotes.
  async function setQuoteInProjectTotal(quoteId: string, on: boolean) {
    const { error } = await supabase.from('quotes').update({ in_project_total: on }).eq('id', quoteId);
    if (error) { alert(`השמירה נכשלה: ${error.message}`); return; }
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, in_project_total: on } : q));
  }

  // Fixed-amount discount — denominated in the quote's own currency, applied
  // AFTER the percentage discount.
  async function updateDiscountAmount(quoteId: string, amount: number) {
    await supabase.from('quotes').update({ discount_amount: amount, updated_at: new Date().toISOString() }).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, discount_amount: amount } : q));
  }

  // Quote currency (edge case — normally ILS). Internal pricing stays in ILS;
  // picking USD/EUR only locks the BoI rate used to present the customer-facing
  // document in that currency. Locked at pick time so an issued quote's prices
  // never drift; refreshable while the quote is still a draft.
  async function setQuoteCurrency(quoteId: string, currency: string) {
    const cur = (currency || 'ILS').toUpperCase();
    if (cur === 'ILS') {
      await supabase.from('quotes').update({ currency: 'ILS', fx_rate: null, fx_rate_date: null, updated_at: new Date().toISOString() }).eq('id', quoteId);
      setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, currency: 'ILS', fx_rate: null, fx_rate_date: null } : q));
      return;
    }
    let info: ExchangeRateInfo;
    try {
      info = await fetchExchangeRate(cur as 'USD' | 'EUR' | 'GBP');
    } catch {
      alert(`לא ניתן למשוך את שער ה-${cur} מבנק ישראל. נסה שוב בעוד רגע.`);
      return;
    }
    const patch = { currency: cur, fx_rate: info.rate, fx_rate_date: info.date?.slice(0, 10) || null, updated_at: new Date().toISOString() };
    await supabase.from('quotes').update(patch).eq('id', quoteId);
    setQuotes((prev) => prev.map((q) => q.id === quoteId ? { ...q, ...patch } : q));
  }

  // Re-lock a draft quote's rate to today's BoI rate.
  async function refreshQuoteFxRate(quoteId: string) {
    const q = quotes.find((x) => x.id === quoteId);
    const cur = (q?.currency || 'ILS').toUpperCase();
    if (!q || cur === 'ILS') return;
    if (!confirm(`לעדכן את שער ה-${cur} לשער בנק ישראל של היום? מחירי ההצעה ללקוח ישתנו בהתאם.`)) return;
    await setQuoteCurrency(quoteId, cur);
  }

  async function refreshDisclaimer(quoteId: string) {
    const q = quotes.find((x) => x.id === quoteId);
    if (!q) return;
    const newText = withCurrencyPegNote(DISCLAIMER_TEMPLATES[q.disclaimer_type]?.text || '', costInputCurrency(q.cost_input_id));
    await supabase.from('quotes').update({ disclaimer_text: newText, updated_at: new Date().toISOString() }).eq('id', quoteId);
    setQuotes((prev) => prev.map((x) => x.id === quoteId ? { ...x, disclaimer_text: newText } : x));
  }

  function setQuoteField(quoteId: string, field: string, value: any) {
    setQuotes((prev) => prev.map((x) => x.id === quoteId ? { ...x, [field]: value } : x));
  }

  async function updateDisclaimerText(quoteId: string, text: string) {
    setQuoteField(quoteId, 'disclaimer_text', text);
    await supabase.from('quotes').update({ disclaimer_text: text, updated_at: new Date().toISOString() }).eq('id', quoteId);
  }

  async function updateDeliveryTime(quoteId: string, text: string) {
    setQuoteField(quoteId, 'delivery_time', text);
    await supabase.from('quotes').update({ delivery_time: text, updated_at: new Date().toISOString() }).eq('id', quoteId);
  }

  async function updatePaymentTerms(quoteId: string, text: string) {
    setQuoteField(quoteId, 'payment_terms', text);
    await supabase.from('quotes').update({ payment_terms: text, updated_at: new Date().toISOString() }).eq('id', quoteId);
  }

  async function updateOrderStatus(orderId: string, status: string) {
    await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', orderId);
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, status } : o));
  }

  function addEditingItem(defaults?: any) {
    const q = editingQuote ? quotes.find((x) => x.id === editingQuote) : null;
    setEditingItems((prev) => [...prev, {
      product_name: '', dn_size: '', quantity: 0, unit: 'מטר', cost_price: 0,
      overheads_pct: defaults?.overheads_pct ?? q?.default_overheads_pct ?? 17,
      profit_pct: defaults?.profit_pct ?? q?.default_profit_pct ?? 25,
      discount_pct: 0, unit_price: 0, total_price: 0, notes: '', ...defaults,
    }]);
  }

  function removeEditingItem(idx: number) {
    setEditingItems((prev) => prev.filter((_, i) => i !== idx));
  }

  // Duplicate a quote line right below its source. The copy is a NEW row (no
  // id) — replace_quote_items rebuilds all rows on save, so it just persists.
  function duplicateEditingItem(idx: number) {
    setEditingItems((prev) => {
      if (idx < 0 || idx >= prev.length) return prev;
      const { id, created_at, ...copy } = prev[idx];
      const next = prev.slice();
      next.splice(idx + 1, 0, { ...copy });
      return next;
    });
  }

  // Reorder a quote line by drag. sort_order is (re)assigned by array index on
  // save, so moving the item in the array is all that's needed to persist.
  function reorderEditingItems(from: number, to: number) {
    setEditingItems((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const next = prev.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function addCostItem() {
    const ci = editingCostInput ? costInputs.find((c) => c.id === editingCostInput) : null;
    setEditingCostItems((prev) => {
      // Effective currency (single source of truth) — picks up a foreign currency
      // from existing rows when the header is mistagged as ILS.
      const currency = effectiveCurrency(ci, prev);
      return [...prev, {
        product_name: '', dn_size: '', quantity: 0, unit: 'מטר', cost_price: 0, total_cost: 0,
        original_price: 0, original_currency: currency, item_type: '', length_m: null,
      }];
    });
  }

  function removeCostItem(idx: number) {
    setEditingCostItems((prev) => prev.filter((_, i) => i !== idx));
  }

  // Duplicate a cost line right below its source — stripped of id so
  // saveCostInputItems INSERTs it as a new row.
  function duplicateCostItem(idx: number) {
    setEditingCostItems((prev) => {
      if (idx < 0 || idx >= prev.length) return prev;
      const { id, created_at, ...copy } = prev[idx];
      const next = prev.slice();
      next.splice(idx + 1, 0, { ...copy });
      return next;
    });
  }

  // Reorder a cost line by drag — same persistence logic as reorderEditingItems.
  function reorderCostItems(from: number, to: number) {
    setEditingCostItems((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const next = prev.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  async function toggleArchiveCostInput(ciId: string) {
    const ci = costInputs.find((c) => c.id === ciId);
    if (!ci) return;
    const newVal = !ci.is_archived;
    await supabase.from('cost_inputs').update({ is_archived: newVal }).eq('id', ciId);
    setCostInputs((prev) => prev.map((c) => c.id === ciId ? { ...c, is_archived: newVal } : c));
  }

  return {
    costInputs, quotes, orders, quoteItems, costInputItems, attachments,
    exchangeRates, rateLoading, refreshRate, refreshCostInputRate,
    pricingTab, setPricingTab,
    showNewCostInput, setShowNewCostInput,
    showNewQuote, setShowNewQuote,
    newCostInput, setNewCostInput,
    newQuote, setNewQuote,
    editingQuote, editingItems,
    editingCostInput, editingCostItems,
    expandedQuote, setExpandedQuote,
    expandedCostInput, setExpandedCostInput,
    parsingCostFile, saving, uploadingFile,
    createCostInput, duplicateCostInput, copyCostInputToProject, parseCostFile, updateCostItem, saveCostInputItems,
    startEditCostInput, cancelEditCostInput, setEditingCostItems,
    contacts, customers, customerContacts, refreshCustomers, addCustomerContact, assignQuoteContact,
    contractTemplates, setQuoteContractTemplate, setQuoteContractOverrides, toggleFieldWorksTerms, fetchTemplateContent, refreshContractTemplates, refreshProjectDrawings,
    projectDrawings, pipeSpecs, resolvePnSn, quoteDrawings, toggleQuoteDrawing, specLibrary, autoAttachSpecs, uploadQuoteSpec,
    createQuote, duplicateQuote, startEditQuote, updateItem, bulkSetProfit, saveQuoteItems, setQuoteContact, setQuoteNotes, setQuoteCustomer, setQuoteCostInput,
    cancelEditQuote, updateQuoteStatus, deleteQuote, updateGlobalDiscount, updateDiscountAmount, setQuoteInProjectTotal, setQuoteCurrency, refreshQuoteFxRate, refreshDisclaimer, updateDisclaimerText, updateDeliveryTime, updatePaymentTerms, setQuoteField, updateOrderStatus,
    addEditingItem, removeEditingItem, duplicateEditingItem, reorderEditingItems, addCostItem, removeCostItem, duplicateCostItem, reorderCostItems,
    toggleArchiveCostInput, uploadAttachment, deleteAttachment, uploadCostInputAttachment, deleteCostInput,
  };
}
