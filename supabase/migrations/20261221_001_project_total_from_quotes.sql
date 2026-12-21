-- סך הפרויקט מהצעות מחיר מסומנות (2026-12-21)
--
-- quotes.in_project_total      — ההצעה נכללת בסך הפרויקט.
-- projects.order_value_manual  — הסכום שהוקלד ידנית (נשמר גם כשהצעות דורסות אותו).
-- projects.order_value         — נשאר השדה שכל המערכת קוראת: סכום ההצעות המסומנות
--                                (לפני מע"מ, אחרי הנחות ההצעה, בשקלים), ואם אין מסומנות — הסכום הידני.
--
-- העדכון האוטומטי נשען על trg_touch_project (quotes → UPDATE projects) שכבר קיים:
-- כל שינוי בהצעה מעדכן את שורת הפרויקט, והטריגר כאן מחשב מחדש.
-- אין שינוי ב-RLS. הצעות קיימות אינן מסומנות — שום סך קיים לא משתנה.
--
-- Rollback:
--   DROP TRIGGER trg_projects_order_value ON public.projects;
--   DROP FUNCTION public.sync_project_order_value();
--   ALTER TABLE public.projects DROP COLUMN order_value_manual;
--   ALTER TABLE public.quotes DROP COLUMN in_project_total;

-- 1. עמודות חדשות
ALTER TABLE public.quotes   ADD COLUMN in_project_total boolean NOT NULL DEFAULT false;
ALTER TABLE public.projects ADD COLUMN order_value_manual numeric;

-- 2. שמירת הסכום הנוכחי כ"סכום ידני" (בלי להקפיץ את עמודת "עדכון" בכל הפרויקטים)
ALTER TABLE public.projects DISABLE TRIGGER trg_projects_stamp;
UPDATE public.projects SET order_value_manual = order_value;
ALTER TABLE public.projects ENABLE TRIGGER trg_projects_stamp;

-- 3. סך הפרויקט = סכום ההצעות המסומנות, ואם אין — הסכום הידני
CREATE FUNCTION public.sync_project_order_value() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE marked_n int; marked_sum numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.order_value_manual := COALESCE(NEW.order_value_manual, NEW.order_value);
    RETURN NEW;
  END IF;
  -- מסכים ישנים שכותבים ישירות ל-order_value: המספר שהוקלד נשמר כסכום הידני
  IF NEW.order_value_manual IS NOT DISTINCT FROM OLD.order_value_manual
     AND NEW.order_value IS DISTINCT FROM OLD.order_value THEN
    NEW.order_value_manual := NEW.order_value;
  END IF;
  SELECT count(*),
         COALESCE(sum(GREATEST(0,
           COALESCE(q.total_amount,0) * (1 - COALESCE(q.global_discount_pct,0)/100)
           - COALESCE(q.discount_amount,0)
             * CASE WHEN COALESCE(q.currency,'ILS') <> 'ILS' THEN COALESCE(q.fx_rate,0) ELSE 1 END)), 0)
    INTO marked_n, marked_sum
    FROM quotes q WHERE q.project_id = NEW.id AND q.in_project_total;
  NEW.order_value := CASE WHEN marked_n > 0 THEN round(marked_sum, 2) ELSE NEW.order_value_manual END;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.sync_project_order_value() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_projects_order_value
  BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.sync_project_order_value();
