'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { formatILS, MONTH_NAMES } from '@/lib/revenue';
import KpiCard from '@/components/dashboard/KpiCard';
import AlertsList from '@/components/dashboard/AlertsList';
import ProjectsTable from '@/components/dashboard/ProjectsTable';
import Pipeline from '@/components/dashboard/Pipeline';
import TeamStatus from '@/components/dashboard/TeamStatus';
import InventoryWidget from '@/components/dashboard/InventoryWidget';
import OpenQuotesWidget from '@/components/dashboard/OpenQuotesWidget';
import ActivityLog from '@/components/ai/ActivityLog';
import Icon from '@/components/ui/Icon';
import PendingInvoicesWidget from '@/components/dashboard/PendingInvoicesWidget';
import CollectionsWidget from '@/components/dashboard/CollectionsWidget';

interface DashboardData {
  projects: any[];
  alerts: any[];
  projectNames: Record<string, string>;
  leads: any[];
  teamMembers: any[];
  shipments: any[];
  monthlyBreakdown: { id: string; name: string; amount: number }[];
  importDraftOrders: any[];
  kpi: {
    activeProjects: number;
    monthlyRevenue: number;
    openAlerts: number;
    openQuotes: number;
    importDrafts: number;
    shipmentsEnRoute: number;
  };
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showQuickUpdate, setShowQuickUpdate] = useState(false);
  const [allProjects, setAllProjects] = useState<any[]>([]);
  const [projectSearch, setProjectSearch] = useState('');
  const [selectedProject, setSelectedProject] = useState<any>(null);
  const [quickUpdate, setQuickUpdate] = useState({ update_date: new Date().toISOString().substring(0, 10), people: '', title: '', description: '', tasks: '' });
  const [savingUpdate, setSavingUpdate] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportData, setReportData] = useState<any>(null);
  const [reportCopied, setReportCopied] = useState(false);
  const [kpiDetail, setKpiDetail] = useState<'projects' | 'invoices' | 'alerts' | 'importDrafts' | 'shipments' | null>(null);

  useEffect(() => {
    async function fetchData() {
      const supabase = createClient();
      try {
        setLoading(true);
        setError(null);

        const [projectsRes, alertsRes, leadsRes, teamRes, detailsRes, shipmentsRes, openQuotesRes, importDraftsRes] = await Promise.all([
          supabase.from('projects').select('*'),
          supabase.from('alerts').select('*').order('created_at', { ascending: false }),
          supabase.from('leads').select('*'),
          supabase.from('team_members').select('*'),
          supabase.from('project_details').select('project_id, winning_contractor, delivery_months_list'),
          // Real operational counts. RLS silently filters these to [] for users
          // without the relevant module permission — that's fine, show 0.
          supabase.from('import_shipments').select('id, vessel_name, bl_number, eta, status').in('status', ['booked', 'sailing']),
          supabase.from('quotes').select('id, status').in('status', ['draft', 'sent']),
          supabase.from('import_orders').select('id, order_number, supplier, project_id').eq('status', 'draft'),
        ]);

        if (projectsRes.error) throw projectsRes.error;
        if (alertsRes.error) throw alertsRes.error;
        if (leadsRes.error) throw leadsRes.error;
        if (teamRes.error) throw teamRes.error;

        const projects = projectsRes.data || [];
        const alerts = alertsRes.data || [];
        const leads = leadsRes.data || [];
        const teamMembers = teamRes.data || [];
        const details = detailsRes.data || [];

        // id → name over ALL projects (not just active) so a task can name and
        // link its project regardless of the project's stage.
        const projectNames: Record<string, string> = {};
        projects.forEach((p: any) => { projectNames[p.id] = p.name; });

        // Active projects = have winning_contractor AND not yet at completion stage (8+)
        const projectsWithContractor = new Set(
          details
            .filter((d: any) => d.winning_contractor && d.winning_contractor.trim() !== '')
            .map((d: any) => d.project_id)
        );
        const COMPLETED_STAGES = ['ח׳ דוח גמר', 'ט׳ אחריות', 'י׳ סיכום שיווקי', 'תעודת גמר', 'אחריות', 'סיכום'];
        const activeProjects = projects.filter((p) => {
          if (['הסתיים', 'בוטל'].includes(p.realization_status)) return false;
          if (!projectsWithContractor.has(p.id)) return false;
          const stage = (p.stage_label || '').trim();
          if (COMPLETED_STAGES.some((s) => stage.includes(s))) return false;
          if (typeof p.current_stage === 'number' && p.current_stage >= 8) return false;
          return true;
        });

        const openAlerts = alerts.filter((a) => !a.is_resolved);

        // Monthly revenue = sum of (order_value / total_delivery_months) for projects delivering this month
        const now = new Date();
        const thisMonthKey = `${now.getFullYear()}-${now.getMonth() + 1}`;
        const detMap: Record<string, string> = {};
        details.forEach((d: any) => { if (d.delivery_months_list) detMap[d.project_id] = d.delivery_months_list; });

        // Per-project breakdown of this month's expected billing (drives the
        // KPI value AND the tile's floating detail list).
        const monthlyBreakdown: { id: string; name: string; amount: number }[] = [];
        projects.forEach((p) => {
          if (['הסתיים', 'בוטל'].includes(p.realization_status)) return;
          const monthsList = detMap[p.id];
          if (!monthsList) return;
          const entries = monthsList.split(',').filter(Boolean);
          if (!entries.includes(thisMonthKey)) return;
          const totalMonths = entries.length;
          monthlyBreakdown.push({ id: p.id, name: p.name, amount: (p.order_value || 0) / totalMonths });
        });
        monthlyBreakdown.sort((a, b) => b.amount - a.amount);
        const monthlyRevenue = monthlyBreakdown.reduce((sum, m) => sum + m.amount, 0);

        const shipments = shipmentsRes.data || [];

        setData({
          projects: activeProjects,
          alerts,
          projectNames,
          leads,
          teamMembers,
          shipments,
          monthlyBreakdown,
          importDraftOrders: importDraftsRes.data || [],
          kpi: {
            activeProjects: activeProjects.length,
            monthlyRevenue,
            openAlerts: openAlerts.length,
            openQuotes: (openQuotesRes.data || []).length,
            importDrafts: (importDraftsRes.data || []).length,
            shipmentsEnRoute: shipments.length,
          },
        });
      } catch (err: any) {
        console.error('Error fetching dashboard data:', err);
        setError(err.message || 'שגיאה בטעינת נתונים');
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  async function openQuickUpdate() {
    const supabase = createClient();
    setShowQuickUpdate(true);
    setSelectedProject(null);
    setProjectSearch('');
    setQuickUpdate({ update_date: new Date().toISOString().substring(0, 10), people: '', title: '', description: '', tasks: '' });
    const { data: projs } = await supabase.from('projects').select('id, name, developer_name, planning_office, last_updated_at').order('last_updated_at', { ascending: false });
    setAllProjects(projs || []);
  }

  async function saveQuickUpdate() {
    if (!selectedProject || !quickUpdate.title.trim()) return;
    const supabase = createClient();
    setSavingUpdate(true);
    const { error } = await supabase.from('project_updates').insert({
      project_id: selectedProject.id,
      update_date: quickUpdate.update_date,
      people: quickUpdate.people,
      title: quickUpdate.title,
      description: quickUpdate.description,
      tasks: quickUpdate.tasks,
    });
    setSavingUpdate(false);
    if (error) {
      alert(`שגיאה בשמירה: ${error.message}`);
    } else {
      setShowQuickUpdate(false);
    }
  }

  async function openReport() {
    const supabase = createClient();
    setShowReport(true);
    setReportLoading(true);
    setReportCopied(false);
    try {
      const currentYear = new Date().getFullYear();
      const yearStart = `${currentYear}-01-01`;
      const yearEnd = `${currentYear}-12-31`;

      // Report week number (Sunday-based weeks; week 1 is the week containing
      // Jan 1). From Thursday onwards the report is prepared for the coming
      // week, so it carries next week's number.
      const weekAnchor = new Date();
      if (weekAnchor.getDay() >= 4) weekAnchor.setDate(weekAnchor.getDate() + 7);
      const jan1 = new Date(weekAnchor.getFullYear(), 0, 1);
      const week1Sunday = new Date(jan1);
      week1Sunday.setDate(jan1.getDate() - jan1.getDay());
      const weekNumber = Math.floor(Math.round((weekAnchor.getTime() - week1Sunday.getTime()) / 86400000) / 7) + 1;
      const weekYear = weekAnchor.getFullYear();

      const [projRes, detRes] = await Promise.all([
        supabase.from('projects').select('id, name, developer_name, order_value, realization_status, probability_percent, order_execution_date, status'),
        supabase.from('project_details').select('project_id, delivery_months_list'),
      ]);

      // Archived projects (הסתיים/בוטל) are excluded from the management report.
      const allProj = (projRes.data || []).filter((p: any) => !['הסתיים', 'בוטל'].includes(p.realization_status));
      const allDet = detRes.data || [];
      const detMap: Record<string, string> = {};
      allDet.forEach((d: any) => { if (d.delivery_months_list) detMap[d.project_id] = d.delivery_months_list; });

      // 1. Expected revenue for every remaining month until the end of the year
      const now = new Date();
      const currentMonth = now.getMonth() + 1;
      const monthsUntilYearEnd: { month: number; year: number; key: string; label: string }[] = [];
      for (let m = currentMonth; m <= 12; m++) {
        monthsUntilYearEnd.push({ month: m, year: currentYear, key: `${currentYear}-${m}`, label: `${MONTH_NAMES[m]} ${currentYear}` });
      }

      const monthlyRevenueData: { month: string; projects: { name: string; value: number }[]; total: number }[] = [];
      monthsUntilYearEnd.forEach((nm) => {
        const monthProjects: { name: string; value: number }[] = [];
        allProj.forEach((p: any) => {
          const monthsList = detMap[p.id];
          if (!monthsList) return;
          const entries = monthsList.split(',').filter(Boolean);
          if (!entries.includes(nm.key)) return;
          const totalMonths = entries.length || 1;
          const perMonth = (p.order_value || 0) / totalMonths;
          monthProjects.push({ name: p.name, value: perMonth });
        });
        const total = monthProjects.reduce((s, mp) => s + mp.value, 0);
        monthlyRevenueData.push({ month: nm.label, projects: monthProjects, total });
      });
      const totalUntilYearEnd = monthlyRevenueData.reduce((s, m) => s + m.total, 0);

      // 2. 100% certain (realization_status = 'הזמנה') — all, not just this year
      const certain = allProj.filter((p: any) => p.realization_status === 'הזמנה');
      const totalCertain = certain.reduce((s: number, p: any) => s + (p.order_value || 0), 0);

      // 3. High probability (realization_status = 'גבוהה')
      const highProb = allProj.filter((p: any) => p.realization_status === 'גבוהה');
      const totalHighProb = highProb.reduce((s: number, p: any) => s + (p.order_value || 0), 0);

      setReportData({
        currentYear,
        weekNumber,
        weekYear,
        monthlyRevenueData,
        totalUntilYearEnd,
        certain,
        totalCertain,
        highProb,
        totalHighProb,
      });
    } catch (err: any) {
      console.error('Report error:', err);
    } finally {
      setReportLoading(false);
    }
  }

  function generateReportText() {
    if (!reportData) return '';
    const r = reportData;
    const fmtILS = (v: number) => new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(v);

    let text = `📊 דוח הנהלה — שבוע ${r.weekNumber}, ${r.weekYear}\n`;
    text += `תאריך הפקה: ${new Date().toLocaleDateString('he-IL')}\n`;
    text += `${'═'.repeat(40)}\n\n`;

    text += `📋 הכנסות צפויות עד סוף שנת ${r.currentYear}\n`;
    text += `${'─'.repeat(30)}\n`;
    if (r.totalUntilYearEnd > 0) {
      r.monthlyRevenueData.forEach((m: any) => {
        if (m.total > 0) {
          text += `${m.month}: ${fmtILS(Math.round(m.total))}`;
          if (m.projects.length <= 3) text += ` (${m.projects.map((p: any) => p.name).join(', ')})`;
          text += '\n';
        }
      });
      text += `סה"כ עד סוף השנה: ${fmtILS(Math.round(r.totalUntilYearEnd))}\n`;
    } else {
      text += `אין אספקות צפויות\n`;
    }

    text += `\n💯 פרויקטים בסטטוס "הזמנה" (100%)\n`;
    text += `${'─'.repeat(30)}\n`;
    r.certain.forEach((p: any) => { text += `• ${p.name} — ${fmtILS(p.order_value || 0)}\n`; });
    text += `סה"כ: ${fmtILS(r.totalCertain)}\n`;

    text += `\n📈 פרויקטים בהסתברות גבוהה לביצוע\n`;
    text += `${'─'.repeat(30)}\n`;
    if (r.highProb.length > 0) {
      r.highProb.forEach((p: any) => { text += `• ${p.name} — ${fmtILS(p.order_value || 0)}\n`; });
      text += `סה"כ צפוי: ${fmtILS(r.totalHighProb)}\n`;
    } else {
      text += `אין פרויקטים בהסתברות גבוהה\n`;
    }

    return text;
  }

  function copyReport() {
    const text = generateReportText();
    navigator.clipboard.writeText(text);
    setReportCopied(true);
    setTimeout(() => setReportCopied(false), 2000);
  }

  function emailReport() {
    const text = generateReportText();
    const subject = encodeURIComponent(`דוח הנהלה — שבוע ${reportData?.weekNumber}, ${reportData?.weekYear}`);
    const body = encodeURIComponent(text);
    window.open(`mailto:?subject=${subject}&body=${body}`);
  }

  function whatsappReport() {
    const text = generateReportText();
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`);
  }

  const filteredProjects = allProjects.filter((p) => {
    if (!projectSearch) return true;
    const q = projectSearch.toLowerCase();
    return (p.name || '').toLowerCase().includes(q) ||
      (p.developer_name || '').toLowerCase().includes(q) ||
      (p.planning_office || '').toLowerCase().includes(q);
  });

  function formatCompact(value: number): string {
    if (!value) return '₪0';
    if (value >= 1_000_000) return `₪${(value / 1_000_000).toFixed(2)}M`;
    if (value >= 1_000) return `₪${(value / 1_000).toFixed(0)}K`;
    return `₪${value.toFixed(0)}`;
  }

  const kpiCards = [
    {
      title: 'פרויקטים פעילים',
      value: data?.kpi.activeProjects ?? '—',
      icon: 'projects' as const,
      color: '#15427e',
      onClick: () => setKpiDetail('projects'),
    },
    {
      title: `חשבוניות ${MONTH_NAMES[new Date().getMonth() + 1]}`,
      value: data
        ? formatCompact(data.kpi.monthlyRevenue)
        : '—',
      icon: 'money' as const,
      color: '#1e8a5a',
      onClick: () => setKpiDetail('invoices'),
    },
    {
      title: 'התראות פתוחות',
      value: data?.kpi.openAlerts ?? '—',
      icon: 'warning' as const,
      color: '#c0392b',
      onClick: () => setKpiDetail('alerts'),
    },
    {
      title: 'הצעות מחיר פתוחות',
      value: data?.kpi.openQuotes ?? '—',
      icon: 'note' as const,
      color: '#1a73b8',
      onClick: () => {
        document.getElementById('open-quotes-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    },
    {
      title: 'טיוטות יבוא לבדיקה',
      value: data?.kpi.importDrafts ?? '—',
      icon: 'ship' as const,
      color: '#c9821a',
      onClick: () => setKpiDetail('importDrafts'),
    },
    {
      title: 'משלוחים בדרך',
      value: data?.kpi.shipmentsEnRoute ?? '—',
      icon: 'ship' as const,
      color: '#2aa7c4',
      onClick: () => setKpiDetail('shipments'),
    },
  ];

  // Rows for the floating KPI detail card — one shape for all tiles.
  const KPI_DETAIL_TITLES: Record<string, string> = {
    projects: 'פרויקטים פעילים',
    invoices: `חשבוניות ${MONTH_NAMES[new Date().getMonth() + 1]}`,
    alerts: 'התראות פתוחות',
    importDrafts: 'טיוטות יבוא לבדיקה',
    shipments: 'משלוחים בדרך',
  };

  const kpiDetailRows: { id: string; label: string; sub?: string; value?: string; href?: string }[] = (() => {
    if (!data || !kpiDetail) return [];
    switch (kpiDetail) {
      case 'projects':
        return [...data.projects]
          .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'he'))
          .map((p) => ({ id: p.id, label: p.name, sub: p.developer_name || undefined, href: `/projects/${p.id}` }));
      case 'invoices':
        return data.monthlyBreakdown.map((m) => ({
          id: m.id,
          label: m.name,
          value: formatILS(Math.round(m.amount)),
          href: `/finance/collections?project=${m.id}`,
        }));
      case 'alerts':
        return data.alerts
          .filter((a) => !a.is_resolved)
          .map((a) => ({
            id: a.id,
            label: a.message,
            sub: a.project_id ? data.projectNames[a.project_id] : undefined,
            href: a.project_id ? `/projects/${a.project_id}` : undefined,
          }));
      case 'importDrafts':
        return data.importDraftOrders.map((o) => ({
          id: o.id,
          label: o.order_number || 'טיוטת יבוא',
          sub: [o.supplier, o.project_id ? data.projectNames[o.project_id] : null].filter(Boolean).join(' · ') || undefined,
          href: '/procurement',
        }));
      case 'shipments':
        return data.shipments.map((s) => ({
          id: s.id,
          label: s.vessel_name || s.bl_number || 'משלוח',
          sub: `${s.status === 'sailing' ? 'בהפלגה' : 'שוריין'}${s.eta ? ` · ETA ${new Date(s.eta).toLocaleDateString('he-IL')}` : ''}`,
          href: '/import',
        }));
      default:
        return [];
    }
  })();

  return (
    <div className="min-h-screen" dir="rtl">
        {/* Header */}
        <header className="bg-white border-b border-line-subtle px-5 py-4 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-content-strong">לוח בקרה</h1>
              <p className="text-[13px] text-neutral-400">
                {new Date().toLocaleDateString('he-IL', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>
            <div className="md:hidden">
              <span className="text-2xl font-bold text-primary">FibertechOS</span>
            </div>
          </div>
        </header>

        <div className="max-w-7xl mx-auto px-4 md:px-6 pt-5">
          {/* Error banner */}
          {error && (
            <div className="bg-danger-soft border border-danger rounded-xl p-4 mb-5 flex items-center gap-3">
              <span className="text-danger"><Icon name="error" size={24} /></span>
              <div>
                <p className="text-lg font-semibold text-danger">שגיאת חיבור</p>
                <p className="text-sm text-danger">{error}</p>
              </div>
              <button
                onClick={() => window.location.reload()}
                className="mr-auto text-sm bg-danger-soft text-danger px-3 py-1 rounded-lg hover:bg-danger-soft transition-colors"
              >
                נסה שוב
              </button>
            </div>
          )}

          {/* Action buttons — a 2×2 grid on a phone (one row cut the last button off screen), one row from sm up */}
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:gap-3 mb-5 animate-fade-in-up">
            <button
              onClick={() => router.push('/projects/new')}
              className="flex items-center justify-center sm:justify-start gap-2 bg-primary text-white text-base sm:text-lg font-medium px-3 sm:px-4 py-2.5 rounded-lg hover:bg-primary-700 transition-colors"
            >
              <Icon name="add" size={20} />
              <span>פרויקט חדש</span>
            </button>
            <button
              onClick={openQuickUpdate}
              className="flex items-center justify-center sm:justify-start gap-2 bg-white border border-line-subtle text-content-body text-base sm:text-lg font-medium px-3 sm:px-4 py-2.5 rounded-lg hover:bg-neutral-50 transition-colors"
            >
              <Icon name="note" size={20} />
              <span>עדכון פרויקט</span>
            </button>
            <button
              onClick={openReport}
              className="flex items-center justify-center sm:justify-start gap-2 bg-white border border-line-subtle text-content-body text-base sm:text-lg font-medium px-3 sm:px-4 py-2.5 rounded-lg hover:bg-neutral-50 transition-colors"
            >
              <Icon name="reports" size={20} />
              <span>יצירת דוחות</span>
            </button>
            <Link
              href="/reports/budget"
              className="flex items-center justify-center sm:justify-start gap-2 bg-white border border-line-subtle text-content-body text-base sm:text-lg font-medium px-3 sm:px-4 py-2.5 rounded-lg hover:bg-neutral-50 transition-colors"
            >
              <Icon name="calendar" size={20} />
              <span>דוח תקציב שבועי</span>
            </Link>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-5 animate-fade-in-up">
            {kpiCards.map((card) => (
              <KpiCard key={card.title} {...card} loading={loading} />
            ))}
          </div>

          {/* Main body — two columns */}
          <div className="flex flex-col lg:flex-row gap-5">
            {/* Left column — wide */}
            <div className="flex-1 space-y-5 min-w-0">
              <div className="animate-fade-in-up-delay-1">
                <AlertsList alerts={data?.alerts || []} projectNames={data?.projectNames || {}} loading={loading} />
              </div>
              <div className="animate-fade-in-up-delay-2">
                <ProjectsTable projects={data?.projects || []} loading={loading} />
              </div>
              <div id="open-quotes-section" className="animate-fade-in-up-delay-2 scroll-mt-24">
                <OpenQuotesWidget />
              </div>
              <div className="animate-fade-in-up-delay-3">
                <Pipeline leads={data?.leads || []} loading={loading} />
              </div>
            </div>

            {/* Right column — narrow (320px) */}
            <div className="w-full lg:w-[320px] flex-shrink-0 space-y-5">
              {/* AI Activity Log */}
              <div className="animate-fade-in-up-delay-1">
                <ActivityLog refreshTrigger={0} />
              </div>

              {/* Collections — open customer debt */}
              <div className="animate-fade-in-up-delay-2">
                <CollectionsWidget />
              </div>

              {/* Delivered, awaiting invoice */}
              <div className="animate-fade-in-up-delay-2">
                <PendingInvoicesWidget />
              </div>

              {/* Shipments en route */}
              <div className="animate-fade-in-up-delay-2">
                <div className="bg-white rounded-xl border border-line-subtle p-5">
                  <h3 className="text-lg font-bold text-content-body mb-3"><Icon name="ship" size={20} /> משלוחים בדרך</h3>
                  {loading ? (
                    <div className="space-y-2">
                      {[1, 2].map((i) => (
                        <div key={i} className="skeleton h-10 w-full" />
                      ))}
                    </div>
                  ) : (data?.shipments || []).length > 0 ? (
                    <div className="space-y-2">
                      {(data?.shipments || []).map((s: any) => (
                        <a
                          key={s.id}
                          href="/import"
                          className="block bg-azure-100 border border-azure rounded-lg px-3 py-2 no-underline hover:bg-azure-100 transition-colors"
                        >
                          <p className="text-sm font-medium text-content-body" dir="ltr">
                            {s.vessel_name || s.bl_number || 'משלוח'}
                          </p>
                          <p className="text-[12px] text-content-muted">
                            {s.status === 'sailing' ? 'בהפלגה' : 'שוריין'}
                            {s.eta ? ` · ETA ${new Date(s.eta).toLocaleDateString('he-IL')}` : ''}
                          </p>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="text-lg text-neutral-400 text-center py-3">אין משלוחים פעילים</p>
                  )}
                </div>
              </div>

              {/* Inventory — above team */}
              <div className="animate-fade-in-up-delay-3">
                <InventoryWidget />
              </div>

              {/* Team status */}
              <div className="animate-fade-in-up-delay-4">
                <TeamStatus members={data?.teamMembers || []} loading={loading} />
              </div>
            </div>
          </div>
        </div>

        {/* KPI floating detail */}
        {kpiDetail && (
          <div className="ft-overlay fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-20 md:pt-28 px-4" onClick={() => setKpiDetail(null)}>
            <div className="ft-overlay-card bg-white rounded-2xl shadow-2xl w-full max-w-[440px] max-h-[70vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-3.5 border-b border-line-subtle flex items-center justify-between flex-shrink-0">
                <h3 className="text-lg font-bold text-content-body">
                  {KPI_DETAIL_TITLES[kpiDetail]}
                  <span className="text-sm font-normal text-neutral-400 mr-2">({kpiDetailRows.length})</span>
                </h3>
                <button onClick={() => setKpiDetail(null)} className="text-neutral-400 hover:text-content-body">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </button>
              </div>
              {kpiDetail === 'invoices' && (
                <p className="px-5 pt-2 text-[12px] text-content-muted flex-shrink-0">
                  תחזית חיוב לפי חודשי אספקה — לחיצה פותחת את מעקב הגבייה של הפרויקט
                </p>
              )}
              <div className="px-3 py-3 overflow-y-auto flex-1 space-y-1">
                {kpiDetailRows.length === 0 ? (
                  <p className="text-sm text-neutral-400 text-center py-6">אין נתונים להצגה</p>
                ) : (
                  kpiDetailRows.map((row) => {
                    const inner = (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-content-strong truncate">{row.label}</p>
                          {row.sub && <p className="text-[12px] text-neutral-400 truncate">{row.sub}</p>}
                        </div>
                        {row.value && <span className="text-sm font-bold text-success flex-shrink-0">{row.value}</span>}
                      </div>
                    );
                    return row.href ? (
                      <button
                        key={row.id}
                        onClick={() => { setKpiDetail(null); router.push(row.href!); }}
                        className="w-full text-right px-3 py-2.5 rounded-lg hover:bg-azure-100 transition-colors"
                      >
                        {inner}
                      </button>
                    ) : (
                      <div key={row.id} className="px-3 py-2.5 rounded-lg">
                        {inner}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Quick update modal */}
        {showQuickUpdate && (
          <div className="ft-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowQuickUpdate(false)}>
            <div className="ft-overlay-card bg-white rounded-2xl shadow-2xl w-[90vw] max-w-[520px] max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-line-subtle flex items-center justify-between flex-shrink-0">
                <h3 className="text-lg font-bold text-content-body"><Icon name="note" size={20} /> עדכון מהיר לפרויקט</h3>
                <button onClick={() => setShowQuickUpdate(false)} className="text-neutral-400 hover:text-content-body">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </button>
              </div>

              <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">
                {/* Project selector */}
                {!selectedProject ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      placeholder="חפש פרויקט, יזם או מתכנן..."
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      className="w-full border border-line-subtle rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary"
                      autoFocus
                    />
                    <div className="max-h-[300px] overflow-y-auto space-y-1">
                      {filteredProjects.slice(0, 20).map((p) => (
                        <button
                          key={p.id}
                          onClick={() => setSelectedProject(p)}
                          className="w-full text-right px-3 py-2.5 rounded-lg hover:bg-azure-100 transition-colors flex items-center justify-between group"
                        >
                          <div>
                            <p className="text-sm font-medium text-content-strong">{p.name}</p>
                            <p className="text-[12px] text-neutral-400">
                              {p.developer_name || '—'}{p.planning_office ? ` · ${p.planning_office}` : ''}
                            </p>
                          </div>
                          {p.last_updated_at && (
                            <span className="text-[11px] text-neutral-300 group-hover:text-neutral-400">
                              {new Date(p.last_updated_at).toLocaleDateString('he-IL')}
                            </span>
                          )}
                        </button>
                      ))}
                      {filteredProjects.length === 0 && (
                        <p className="text-sm text-neutral-400 text-center py-4">לא נמצאו פרויקטים</p>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Selected project header */}
                    <div className="flex items-center justify-between bg-azure-100 rounded-lg px-3 py-2">
                      <div>
                        <p className="text-sm font-bold text-primary">{selectedProject.name}</p>
                        <p className="text-[12px] text-navy-500">{selectedProject.developer_name || ''}</p>
                      </div>
                      <button onClick={() => setSelectedProject(null)} className="text-[12px] text-primary hover:underline">
                        שנה פרויקט
                      </button>
                    </div>

                    {/* Update form */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[12px] font-semibold text-content-muted mb-1">תאריך</label>
                        <input type="date" value={quickUpdate.update_date} onChange={(e) => setQuickUpdate({ ...quickUpdate, update_date: e.target.value })} className="w-full border border-line-subtle rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-100" />
                      </div>
                      <div>
                        <label className="block text-[12px] font-semibold text-content-muted mb-1">אנשים נוגעים בעניין</label>
                        <input type="text" placeholder="שמות, מופרדים בפסיק" value={quickUpdate.people} onChange={(e) => setQuickUpdate({ ...quickUpdate, people: e.target.value })} className="w-full border border-line-subtle rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-100" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-content-muted mb-1">כותרת</label>
                      <input type="text" placeholder="למשל: פגישה עם מנהל הפרויקט" value={quickUpdate.title} onChange={(e) => setQuickUpdate({ ...quickUpdate, title: e.target.value })} className="w-full border border-line-subtle rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-100" />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-content-muted mb-1">תיאור מלא</label>
                      <textarea placeholder="פירוט הפגישה / העדכון..." value={quickUpdate.description} onChange={(e) => setQuickUpdate({ ...quickUpdate, description: e.target.value })} className="w-full border border-line-subtle rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-100 min-h-[80px]" />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-content-muted mb-1">משימות לביצוע</label>
                      <textarea placeholder="משימה 1, משימה 2..." value={quickUpdate.tasks} onChange={(e) => setQuickUpdate({ ...quickUpdate, tasks: e.target.value })} className="w-full border border-line-subtle rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-100 min-h-[50px]" />
                    </div>
                    <button
                      onClick={saveQuickUpdate}
                      disabled={savingUpdate || !quickUpdate.title.trim()}
                      className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50"
                    >
                      {savingUpdate ? 'שומר...' : 'שמור עדכון'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Management Report Modal */}
        {showReport && (
          <div className="ft-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowReport(false)}>
            <div className="ft-overlay-card bg-white rounded-2xl shadow-2xl w-[90vw] max-w-[700px] max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
              {/* Header */}
              <div className="px-5 py-4 border-b border-line-subtle flex items-center justify-between flex-shrink-0">
                <h3 className="text-lg font-bold text-content-body"><Icon name="chart" size={20} /> דוח הנהלה — {reportData ? `שבוע ${reportData.weekNumber}, ${reportData.weekYear}` : new Date().getFullYear()}</h3>
                <div className="flex items-center gap-2">
                  {reportData && (
                    <>
                      <button onClick={copyReport} className="text-sm bg-neutral-100 text-content-body px-3 py-1.5 rounded-lg hover:bg-neutral-200 transition-colors">
                        {reportCopied ? <><Icon name="confirm" size={16} /> הועתק</> : <><Icon name="copy" size={16} /> העתק</>}
                      </button>
                      <button onClick={emailReport} className="text-sm bg-azure-100 text-primary px-3 py-1.5 rounded-lg hover:bg-azure-100 transition-colors">
                        <Icon name="email" size={16} /> מייל
                      </button>
                      <button onClick={whatsappReport} className="text-sm bg-success-soft text-success px-3 py-1.5 rounded-lg hover:bg-success-soft transition-colors">
                        <Icon name="whatsapp" size={16} /> WhatsApp
                      </button>
                    </>
                  )}
                  <button onClick={() => setShowReport(false)} className="text-neutral-400 hover:text-content-body mr-2">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                  </button>
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
                {reportLoading ? (
                  <div className="flex items-center justify-center py-16">
                    <div className="text-center space-y-3">
                      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
                      <p className="text-sm text-content-muted">טוען נתונים...</p>
                    </div>
                  </div>
                ) : reportData ? (
                  <>
                    {/* Summary cards */}
                    <div className="grid grid-cols-3 gap-3">
                      <div className="bg-success-soft border border-success rounded-xl p-3 text-center">
                        <p className="text-[12px] text-success font-semibold">עד סוף {reportData.currentYear}</p>
                        <p className="text-lg font-bold text-success">{formatILS(Math.round(reportData.totalUntilYearEnd))}</p>
                        <p className="text-[11px] text-success">הכנסות צפויות</p>
                      </div>
                      <div className="bg-azure-100 border border-azure rounded-xl p-3 text-center">
                        <p className="text-[12px] text-azure-600 font-semibold">סה"כ הזמנות (100%)</p>
                        <p className="text-lg font-bold text-azure-600">{formatILS(reportData.totalCertain)}</p>
                        <p className="text-[11px] text-azure">{reportData.certain.length} פרויקטים</p>
                      </div>
                      <div className="bg-primary-50 border border-primary rounded-xl p-3 text-center">
                        <p className="text-[12px] text-primary font-semibold">הסתברות גבוהה</p>
                        <p className="text-lg font-bold text-primary">{formatILS(reportData.totalHighProb)}</p>
                        <p className="text-[11px] text-navy-500">{reportData.highProb.length} פרויקטים</p>
                      </div>
                    </div>

                    {/* Expected revenue — every remaining month until year end */}
                    <div className="bg-white border border-line-subtle rounded-xl p-4">
                      <h4 className="text-sm font-bold text-content-body mb-3 flex items-center gap-2">
                        <Icon name="clipboard" size={18} /> הכנסות צפויות עד סוף שנת {reportData.currentYear}
                      </h4>
                      {reportData.totalUntilYearEnd > 0 ? (
                        <div className="space-y-2">
                          {reportData.monthlyRevenueData.filter((m: any) => m.total > 0).map((m: any, idx: number) => (
                            <div key={idx} className="rounded-lg border border-success overflow-hidden">
                              <div className="flex items-center justify-between bg-success-soft px-3 py-2">
                                <span className="text-sm font-bold text-success">{m.month}</span>
                                <span className="text-sm font-bold text-success">{formatILS(Math.round(m.total))}</span>
                              </div>
                              {m.projects.length > 0 && (
                                <div className="px-3 py-1.5 space-y-1">
                                  {m.projects.map((p: any, j: number) => (
                                    <div key={j} className="flex items-center justify-between text-[12px]">
                                      <span className="text-content-body">{p.name}</span>
                                      <span className="text-content-muted">{formatILS(Math.round(p.value))}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                          <div className="flex items-center justify-between pt-2 border-t border-success">
                            <p className="text-sm font-bold text-content-body">סה"כ עד סוף השנה</p>
                            <p className="text-sm font-bold text-success">{formatILS(Math.round(reportData.totalUntilYearEnd))}</p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-400 text-center py-3">אין אספקות צפויות עד סוף השנה</p>
                      )}
                    </div>

                    {/* 100% Certain */}
                    <div className="bg-white border border-line-subtle rounded-xl p-4">
                      <h4 className="text-sm font-bold text-content-body mb-3 flex items-center gap-2">
                        <Icon name="percent" size={18} /> פרויקטים בסטטוס "הזמנה" (100%)
                      </h4>
                      {reportData.certain.length > 0 ? (
                        <div className="space-y-1.5">
                          {reportData.certain.map((p: any) => (
                            <div key={p.id} className="flex items-center justify-between bg-azure-100 rounded-lg px-3 py-2">
                              <p className="text-sm font-medium text-content-body">{p.name}</p>
                              <p className="text-sm font-bold text-azure-600">{formatILS(p.order_value || 0)}</p>
                            </div>
                          ))}
                          <div className="flex items-center justify-between pt-2 border-t border-azure">
                            <p className="text-sm font-bold text-content-body">סה"כ</p>
                            <p className="text-sm font-bold text-azure-600">{formatILS(reportData.totalCertain)}</p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-400 text-center py-3">אין פרויקטים בסטטוס הזמנה</p>
                      )}
                    </div>

                    {/* High probability */}
                    <div className="bg-white border border-line-subtle rounded-xl p-4">
                      <h4 className="text-sm font-bold text-content-body mb-3 flex items-center gap-2">
                        <Icon name="trend" size={18} /> פרויקטים בהסתברות גבוהה לביצוע
                      </h4>
                      {reportData.highProb.length > 0 ? (
                        <div className="space-y-1.5">
                          {reportData.highProb.map((p: any) => (
                            <div key={p.id} className="flex items-center justify-between bg-primary-50 rounded-lg px-3 py-2">
                              <p className="text-sm font-medium text-content-body">{p.name}</p>
                              <p className="text-sm font-bold text-primary">{formatILS(p.order_value || 0)}</p>
                            </div>
                          ))}
                          <div className="flex items-center justify-between pt-2 border-t border-primary">
                            <p className="text-sm font-bold text-content-body">סה"כ צפוי</p>
                            <p className="text-sm font-bold text-primary">{formatILS(reportData.totalHighProb)}</p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-400 text-center py-3">אין פרויקטים בהסתברות גבוהה</p>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-danger text-center py-8">שגיאה בטעינת הדוח</p>
                )}
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
