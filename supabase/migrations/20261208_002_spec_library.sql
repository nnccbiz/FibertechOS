-- Technical-spec library (מאגר מפרטים טכניים).
-- One central row per data sheet, keyed by family + DN/OD + PN + SN, so a draft
-- quote can auto-attach the matching spec instead of re-uploading the same PDF
-- in every project. Rows point at the SAME storage object the project upload
-- already holds (no bytes copied) — the delete paths check spec_library before
-- removing a blob.

CREATE TABLE IF NOT EXISTS public.spec_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  manufacturer text,                    -- Flowtite / Amiblu / Subor
  family text NOT NULL DEFAULT 'pipe',  -- pipe / jacking_pipe / coupling / other
  dn integer,
  od integer,
  pn numeric,
  sn integer,
  file_url text NOT NULL,               -- storage path in the project-files bucket
  file_name text NOT NULL,
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS spec_library_match_idx ON public.spec_library (family, dn, od) WHERE active;
CREATE INDEX IF NOT EXISTS spec_library_file_url_idx ON public.spec_library (file_url);

ALTER TABLE public.spec_library ENABLE ROW LEVEL SECURITY;

CREATE POLICY spec_library_read ON public.spec_library FOR SELECT TO authenticated
  USING (public.has_module_permission('projects', 'view') OR public.has_module_permission('marketing', 'view'));

CREATE POLICY spec_library_write ON public.spec_library FOR ALL TO authenticated
  USING (public.has_module_permission('projects', 'edit') OR public.has_module_permission('settings', 'edit'))
  WITH CHECK (public.has_module_permission('projects', 'edit') OR public.has_module_permission('settings', 'edit'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.spec_library TO authenticated;

-- Seed: every distinct spec already uploaded to a project (newest copy of each
-- file name wins). DN/OD/PN/SN are parsed from the file name — Flowtite sheets
-- encode them as DN_OD_PN_SN ("0600_0617_6_10000_…"), others as "DN700 PN6
-- SN15000" / "OD1499 Jacking Pipe". SN written in kN/m² ("SN10") is scaled to
-- N/m² (10000). Only pipe / jacking-pipe sheets with a recognised size start
-- active; couplings, project-specific analyses and unrecognised names start
-- inactive for manual review.
WITH src AS (
  SELECT DISTINCT ON (lower(regexp_replace(a.file_name, '\s*\(\d+\)', '', 'g')))
         a.file_name, a.file_url, a.uploaded_by, a.created_at
  FROM public.attachments a
  WHERE a.file_type = 'spec' AND a.entity_type = 'project' AND a.file_url IS NOT NULL
  ORDER BY lower(regexp_replace(a.file_name, '\s*\(\d+\)', '', 'g')), a.created_at DESC
), parsed AS (
  SELECT s.*,
         regexp_match(s.file_name, '^(\d{3,4})_(\d{3,4})_(\d+(?:\.\d+)?)_(\d+)_') AS ft
  FROM src s
), vals AS (
  SELECT p.file_name, p.file_url, p.uploaded_by, p.created_at,
         COALESCE(p.ft[1]::int, (regexp_match(p.file_name, 'DN\s*(\d+)', 'i'))[1]::int) AS dn,
         COALESCE(p.ft[2]::int, (regexp_match(p.file_name, 'OD\s*(\d+)', 'i'))[1]::int) AS od,
         COALESCE(p.ft[3]::numeric, (regexp_match(p.file_name, 'PN\s*0*(\d+(?:\.\d+)?)', 'i'))[1]::numeric) AS pn,
         COALESCE(p.ft[4]::int,
           NULLIF(regexp_replace((regexp_match(p.file_name, 'SN\s*(\d[\d.,]*)', 'i'))[1], '[^\d]', '', 'g'), '')::int) AS sn_raw,
         CASE
           WHEN p.file_name ~* 'jacking' THEN 'jacking_pipe'
           WHEN p.file_name ~* 'sleeve|coupling' THEN 'coupling'
           WHEN p.file_name ~* 'structural|analysis|חבישה|מגלש' THEN 'other'
           WHEN p.ft IS NOT NULL OR p.file_name ~* '(DN|OD)\s*\d' THEN 'pipe'
           ELSE 'other'
         END AS family,
         CASE
           WHEN p.file_name ~* 'flowtite' THEN 'Flowtite'
           WHEN p.file_name ~* 'amiblu' THEN 'Amiblu'
           WHEN p.file_name ~* 'subor' THEN 'Subor'
         END AS manufacturer
  FROM parsed p
)
INSERT INTO public.spec_library (title, manufacturer, family, dn, od, pn, sn, file_url, file_name, active, created_by, created_at)
SELECT regexp_replace(v.file_name, '\.[A-Za-z0-9]+$', ''),
       v.manufacturer, v.family, v.dn, v.od, v.pn,
       CASE WHEN v.sn_raw IS NOT NULL AND v.sn_raw < 1000 THEN v.sn_raw * 1000 ELSE v.sn_raw END,
       v.file_url, v.file_name,
       v.family IN ('pipe', 'jacking_pipe') AND COALESCE(v.dn, v.od) IS NOT NULL,
       v.uploaded_by, v.created_at
FROM vals v
WHERE NOT EXISTS (SELECT 1 FROM public.spec_library l WHERE l.file_url = v.file_url);
