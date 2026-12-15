-- Anonymous storage read was open to the WHOLE project-files bucket
-- (019_quote_share_tokens.sql: USING (bucket_id = 'project-files')) — anyone
-- holding the public anon key could list and download every file (supplier
-- quotes, signed orders, invoices, drawings).
--
-- Scope it to files whose public.attachments row is visible to anon. That
-- table's anon RLS (anon_read_shared_attachments) already limits rows to files
-- of a quote shared through a NON-EXPIRED token — quote uploads and the
-- drawings/specs linked via quote_drawings — so storage now follows the same
-- rule. The right(...) branch covers legacy rows that stored a full URL.
--
-- Authenticated policies are untouched. Signed URLs and service-role routes
-- (/api/delivery-sign, /api/production/order-context) don't go through RLS.
-- Applied 2026-12-15; verified with the anon key: 157 visible objects → 13,
-- a cost-input file returns 400, a shared-quote file returns 200.

DROP POLICY "anon_read_shared_files" ON storage.objects;

CREATE POLICY "anon_read_shared_files" ON storage.objects
FOR SELECT TO anon
USING (
  bucket_id = 'project-files'
  AND EXISTS (
    SELECT 1 FROM public.attachments a
    WHERE a.file_url = storage.objects.name
       OR right(a.file_url, length(storage.objects.name) + 15)
          = '/project-files/' || storage.objects.name
  )
);
