-- Authenticated storage access on project-files was open to every logged-in
-- user (read / upload / delete anything, regardless of the permission matrix).
-- Tie each folder to its module, mirroring the table-level RLS. Admins pass via
-- has_module_permission / is_admin. The anon policy (20261215_001) is untouched.
--
--   {project_id}/… , nopid/… , spec-library/…   read: projects|marketing|import|production view
--                                               write/delete: projects|marketing edit
--                                               (spec-library also settings edit)
--   import/ , deliveries/ , finance/            read: import view · write: import edit · delete: import full
--   orders/ , production/ , fittings/           read: production|projects|import view
--                                               write/delete: production|projects edit
--   anything else                               admins only
--
-- A NEW top-level folder must be added here, or only admins can use it.
-- Applied 2026-12-15. Rollback = recreate the three policies with
-- USING / WITH CHECK (bucket_id = 'project-files').

CREATE OR REPLACE FUNCTION public.can_access_project_file(p_name text, p_action text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_name ~ '^([0-9a-f-]{36}|nopid|spec-library)/' THEN
      CASE WHEN p_action = 'read' THEN
        has_module_permission('projects','view') OR has_module_permission('marketing','view')
        OR has_module_permission('import','view') OR has_module_permission('production','view')
      ELSE
        has_module_permission('projects','edit') OR has_module_permission('marketing','edit')
        OR (p_name LIKE 'spec-library/%' AND has_module_permission('settings','edit'))
      END
    WHEN p_name ~ '^(import|deliveries|finance)/' THEN
      CASE p_action
        WHEN 'read'  THEN has_module_permission('import','view')
        WHEN 'write' THEN has_module_permission('import','edit')
        ELSE has_module_permission('import','full')
      END
    WHEN p_name ~ '^(orders|production|fittings)/' THEN
      CASE WHEN p_action = 'read' THEN
        has_module_permission('production','view') OR has_module_permission('projects','view')
        OR has_module_permission('import','view')
      ELSE
        has_module_permission('production','edit') OR has_module_permission('projects','edit')
      END
    ELSE is_admin()
  END;
$$;

DROP POLICY "auth_read_project_files"   ON storage.objects;
DROP POLICY "auth_upload_project_files" ON storage.objects;
DROP POLICY "auth_delete_project_files" ON storage.objects;

CREATE POLICY "auth_read_project_files" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'project-files' AND public.can_access_project_file(name, 'read'));

CREATE POLICY "auth_upload_project_files" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'project-files' AND public.can_access_project_file(name, 'write'));

CREATE POLICY "auth_delete_project_files" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'project-files' AND public.can_access_project_file(name, 'delete'));
