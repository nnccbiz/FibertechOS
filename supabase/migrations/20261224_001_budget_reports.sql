-- Weekly budget report — saved weeks (דוח תקציב שבועי).
--
-- One row per saved report: budget year + running week number (1, 2, 3…). The
-- report itself is frozen in `snapshot` (lib/budget-report.ts BudgetSnapshot),
-- so an old week opens as it was even after projects change.
-- `extra_project_ids` = jobs added by hand; the next week starts from them.
--
-- Read: `reports` view. Write: `reports` edit (admins pass both via
-- has_module_permission). The Friday cron writes with the service role.
-- No existing table or policy is touched.
--
-- Rollback: DROP TABLE public.budget_reports;

CREATE TABLE public.budget_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year        int  NOT NULL,
  week_number int  NOT NULL,
  title       text,
  extra_project_ids uuid[] NOT NULL DEFAULT '{}',
  snapshot    jsonb NOT NULL,
  auto_generated boolean NOT NULL DEFAULT false,
  created_by  uuid REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (year, week_number)
);

ALTER TABLE public.budget_reports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_reports TO authenticated;

CREATE POLICY budget_reports_read ON public.budget_reports FOR SELECT TO authenticated
  USING (has_module_permission('reports'::app_module, 'view'::permission_level));

CREATE POLICY budget_reports_write ON public.budget_reports FOR ALL TO authenticated
  USING      (has_module_permission('reports'::app_module, 'edit'::permission_level))
  WITH CHECK (has_module_permission('reports'::app_module, 'edit'::permission_level));
