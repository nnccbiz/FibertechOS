-- Copy a cost input (row + all items) to ANOTHER project, atomically.
-- Extends duplicate_cost_input with an optional target project:
--   p_target_project_id NULL  → same-project duplicate (unchanged behaviour,
--                               name gets " (העתק)")
--   p_target_project_id set   → the copy lands in that project with the
--                               source name as-is.
-- SECURITY INVOKER (as before) — RLS on cost_inputs / cost_input_items still
-- decides whether the caller may read the source and write into the target.
-- The old one-arg signature is dropped first: adding a defaulted parameter via
-- CREATE OR REPLACE would create a second overload and make one-arg calls
-- ambiguous. Existing callers ({ p_ci_id }) keep working through the default.

DROP FUNCTION IF EXISTS public.duplicate_cost_input(uuid);

CREATE OR REPLACE FUNCTION public.duplicate_cost_input(p_ci_id uuid, p_target_project_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_new_id uuid;
BEGIN
  IF p_target_project_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM projects WHERE id = p_target_project_id) THEN
    RAISE EXCEPTION 'target project % not found or not visible', p_target_project_id;
  END IF;

  INSERT INTO cost_inputs (project_id, source_type, source_name, notes, currency, exchange_rate, exchange_rate_date, payment_terms)
  SELECT COALESCE(p_target_project_id, project_id), source_type,
         CASE WHEN p_target_project_id IS NULL OR p_target_project_id = project_id
              THEN source_name || ' (העתק)' ELSE source_name END,
         notes, currency, exchange_rate, exchange_rate_date, payment_terms
  FROM cost_inputs WHERE id = p_ci_id
  RETURNING id INTO v_new_id;

  IF v_new_id IS NULL THEN
    RAISE EXCEPTION 'cost_input % not found or not visible', p_ci_id;
  END IF;

  INSERT INTO cost_input_items (
    cost_input_id, product_name, dn_size, quantity, unit, cost_price, total_cost,
    notes, sort_order, original_price, original_currency, item_type, sn, pn, length_m
  )
  SELECT v_new_id, product_name, dn_size, quantity, unit, cost_price, total_cost,
         notes, sort_order, original_price, original_currency, item_type, sn, pn, length_m
  FROM cost_input_items WHERE cost_input_id = p_ci_id;

  RETURN v_new_id;
END; $$;

REVOKE EXECUTE ON FUNCTION public.duplicate_cost_input(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duplicate_cost_input(uuid, uuid) TO authenticated;
