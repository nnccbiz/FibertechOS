-- Spec library — jacking force + per-sheet data reviewed from the PDFs themselves
-- (2026-12-09). Every value below was read off the data sheet / ISO 25780
-- structural analysis, not the file name. No rows are deleted: Subor sheets and
-- non-spec drawings are only deactivated (the project files stay untouched).

ALTER TABLE public.spec_library ADD COLUMN IF NOT EXISTS jacking_force_t numeric;
COMMENT ON COLUMN public.spec_library.jacking_force_t IS
  'Permissible jacking force in metric tons (jacking pipes only), from the ISO 25780 structural analysis';

-- ── Jacking pipes — Amiblu ISO 25780 structural analyses (18 sheets) ─────────
-- These are PROJECT-specific calculations (each names its project), so by
-- decision they are taken OUT of the library (active=false, never deleted).
-- Their data is still recorded for reference. The jacking_force_t column and
-- the jacking matcher stay for future generic jacking data sheets.
-- dn = nominal DN only where the OD sits on the Flowtite catalogue OD series
-- (1229 → DN1200, 1026 → DN1000); other jacking ODs are outside that catalogue.
UPDATE public.spec_library s SET
  family = 'jacking_pipe', manufacturer = 'Amiblu', pn = 1,
  dn = v.dn, od = v.od, sn = v.sn, jacking_force_t = v.jf, title = v.title,
  notes = 'ניתוח סטטי לפרויקט — הוצא מהמאגר · ' || v.notes, active = false
FROM (VALUES
  ('1b0e34a0-a8b1-4352-8acf-d097bc61da2d'::uuid, 1000, 1026, 220000, 352, 'Jacking Pipe OD1026 SN220000 JF352t — GRP Sleeve', 'פרויקט: תל אביב שפיר · עובי דופן 59.8 מ״מ · ID 906.4 · מחבר GRP Sleeve · אורך יחידה 2.0 מ׳'),
  ('1d584348-efce-4037-8f09-fff0a591fafd'::uuid, NULL, 550, 265000, 90, 'Jacking Pipe OD550 SN265000 JF90t — GRP Sleeve (Rev 1)', 'פרויקט: בוכמן נתניה (Rev 1) · עובי דופן 33 מ״מ · ID 484 · מחבר GRP Sleeve · אורך יחידה 1.2 מ׳'),
  ('22f20576-6510-4500-b75c-ef6e2bb2e023'::uuid, NULL, 1499, 80000, 500, 'Jacking Pipe OD1499 SN80000 JF500t — GRP Sleeve', 'פרויקט: מאסף רח׳ האשלג · עובי דופן 61.2 מ״מ · ID 1376.6 · מחבר GRP Sleeve · אורך יחידה 4.0 מ׳'),
  ('461079b9-f013-43a9-b5c4-84422a45ae8f'::uuid, NULL, 1020, 106000, 252, 'Jacking Pipe OD1020 SN106000 JF252t — GRP Sleeve', 'פרויקט: קרית גת · עובי דופן 46.8 מ״מ · ID 926.4 · מחבר GRP Sleeve · אורך יחידה 2.0 מ׳'),
  ('4a1d1ed8-1acb-4e3b-bf9d-a3856a62c046'::uuid, 1200, 1229, 67100, 289, 'Jacking Pipe OD1229 SN67100 JF289t — GRP Sleeve', 'עובי דופן 46 מ״מ · ID 1137 · מחבר GRP Sleeve · אורך יחידה 4.0 מ׳'),
  ('4f41ca72-e518-411d-b879-75e79905b672'::uuid, NULL, 1280, 80000, 350, 'Jacking Pipe OD1280 SN80000 JF350t — GRP Sleeve', 'פרויקט: מאסף רח׳ האשלג חיפה · עובי דופן 51.6 מ״מ · ID 1176.8 · מחבר GRP Sleeve · אורך יחידה 4.0 מ׳'),
  ('a6dff857-19f4-40bf-9424-11ff6571d419'::uuid, NULL, 550, 700000, 152, 'Jacking Pipe OD550 SN700000 JF152t — Steel Sleeve', 'פרויקט: גבעתיים · עובי דופן 47 מ״מ · ID 456 · מחבר פלדה (Steel) · אורך יחידה 2.0 מ׳'),
  ('a824f904-54a1-491b-a0e7-2b8b82a2c5cc'::uuid, NULL, 1020, 42000, 152, 'Jacking Pipe OD1020 SN42000 JF152t — GRP Sleeve', 'פרויקט: קרית גת · עובי דופן 33.8 מ״מ · ID 952.4 · מחבר GRP Sleeve · אורך יחידה 2.0 מ׳'),
  ('a9ef6ab4-f8c1-40a1-975d-d90665748fd8'::uuid, NULL, 1499, 35100, 302, 'Jacking Pipe OD1499 SN35100 JF302t — GRP Sleeve', 'פרויקט: קרית גת · עובי דופן 44 מ״מ · ID 1411 · מחבר GRP Sleeve · אורך יחידה 4.0 מ׳'),
  ('bce3c909-8056-40d9-a008-2788c8775df2'::uuid, NULL, 650, 452000, 190, 'Jacking Pipe OD650 SN452000 JF190t — Steel Sleeve', 'פרויקט: גבעתיים · עובי דופן 48.5 מ״מ · ID 553 · מחבר פלדה (Steel) · אורך יחידה 2.0 מ׳'),
  ('c3582662-9157-4d0b-a596-27e917f15bc8'::uuid, NULL, 860, 80000, 152, 'Jacking Pipe OD860 SN80000 JF152t — GRP Sleeve', 'פרויקט: Sludge jacking · עובי דופן 35 מ״מ · ID 790 · מחבר GRP Sleeve · אורך יחידה 2.0 מ׳'),
  ('c6a58889-ff32-4906-b0fc-68f84bc5662c'::uuid, 1200, 1229, 35100, 251, 'Jacking Pipe OD1229 SN35100 JF251t — GRP Sleeve', 'פרויקט: קרית גת · עובי דופן 42 מ״מ · ID 1145 · מחבר GRP Sleeve · אורך יחידה 4.0 מ׳'),
  ('c7d13285-0cca-40f7-adbd-49e1849fa45a'::uuid, 1200, 1229, 91000, 351, 'Jacking Pipe OD1229 SN91000 JF351t — GRP Sleeve', 'פרויקט: תל אביב שפיר & HGM · עובי דופן 52.6 מ״מ · ID 1123.8 · מחבר GRP Sleeve · אורך יחידה 2.0 מ׳'),
  ('d23f6c31-fb11-4aa0-bbf6-52f1a3ba5148'::uuid, NULL, 2550, 22000, 1048, 'Jacking Pipe OD2550 SN22000 JF1048t — Steel Sleeve', 'פרויקט: נמרוד · עובי דופן 64 מ״מ · ID 2422 · מחבר פלדה (Steel) · אורך יחידה 2.0 מ׳'),
  ('dd048e9e-9c16-44f2-8338-0e7eddfbe2ac'::uuid, NULL, 1720, 29000, 501, 'Jacking Pipe OD1720 SN29000 JF501t — Steel Sleeve', 'פרויקט: תל אביב שפיר · עובי דופן 48.2 מ״מ · ID 1623.6 · מחבר פלדה (Steel) · אורך יחידה 2.0 מ׳'),
  ('ea25b7e5-e408-4688-8485-33e8cf847317'::uuid, NULL, 1720, 34100, 419, 'Jacking Pipe OD1720 SN34100 JF419t — GRP Sleeve', 'פרויקט: קרית גת · עובי דופן 50 מ״מ · ID 1620 · מחבר GRP Sleeve · אורך יחידה 4.0 מ׳'),
  ('ed759474-dc73-43be-8a3a-438bc54cd275'::uuid, NULL, 750, 424000, 256, 'Jacking Pipe OD750 SN424000 JF256t — Steel Sleeve', 'פרויקט: גבעתיים · עובי דופן 55 מ״מ · ID 640 · מחבר פלדה (Steel) · אורך יחידה 2.0 מ׳'),
  ('ef800d61-c881-4e1f-aeeb-5c2de6798a05'::uuid, NULL, 550, 400600, 109, 'Jacking Pipe OD550 SN400600 JF109t — GRP Sleeve', 'פרויקט: בוכמן נתניה · עובי דופן 38 מ״מ · ID 474 · מחבר GRP Sleeve · אורך יחידה 1.2 מ׳')
) AS v(id, dn, od, sn, jf, title, notes)
WHERE s.id = v.id;

-- ── Regular pipes — values as printed on each sheet ─────────────────────────
UPDATE public.spec_library s SET
  family = 'pipe', manufacturer = v.mfr, dn = v.dn, od = v.od, pn = v.pn, sn = v.sn, notes = v.notes, active = true,
  title = COALESCE(v.title, s.title)
FROM (VALUES
  ('592319cc-12e4-4412-893c-6c4415af6b39'::uuid, 'Flowtite', 300, 324, 16::numeric, 5000, NULL, 'מים בלחץ · עובי דופן 4.7 מ״מ'),
  ('a7884a47-bc8d-4a9e-ac95-dba00e0f0a08'::uuid, 'Flowtite', 300, 324, 6, 10000, NULL, 'מים בלחץ · עובי דופן 6.3 מ״מ'),
  ('4f149d7a-ec0c-40f3-857f-91f03e408f17'::uuid, 'Flowtite', 300, 324, 1, 10000, 'Flowtite Sewer DN300 PN1 SN10000 — FS3.0', 'ביוב · עובי דופן 6.8 מ״מ · אורך יחידה 5.85 מ׳ · מחבר FSC2.0 (שם הקובץ שגוי — OD בפועל 324.5)'),
  ('ac909324-8466-4c64-9ace-031f6b5244c4'::uuid, 'Flowtite', 400, 427, 1, 10000, NULL, 'ביוב בגרביטציה · עובי דופן 9.1 מ״מ'),
  ('cfd62e9f-fad6-442b-9327-be9d64dde883'::uuid, 'Flowtite', 400, 427, 16, 5000, NULL, 'מים בלחץ · עובי דופן 6.0 מ״מ'),
  ('04d0c558-2859-4ff8-9788-d877a16d6578'::uuid, 'Flowtite', 400, 427, 6, 10000, NULL, 'מים בלחץ · עובי דופן 8.3 מ״מ'),
  ('990a301a-7011-4357-ac07-97d7fe72d102'::uuid, 'Flowtite', 400, 427, 6, 15000, NULL, 'Technical Datasheet · מים בלחץ · עובי דופן 9.46 מ״מ'),
  ('ac7d030d-e5e9-48b3-9fdc-80e5cc70c6bb'::uuid, 'Flowtite', 500, 530, 16, 5000, NULL, 'מים בלחץ · עובי דופן 7.3 מ״מ'),
  ('5413d1d8-6431-4328-9fd5-8607ed509895'::uuid, 'Flowtite', 500, 530, 1, 10000, NULL, 'ביוב בגרביטציה · עובי דופן 11.1 מ״מ'),
  ('38f19be0-a956-4fee-95da-1dea6b9070cd'::uuid, 'Flowtite', 500, 530, 1, 10000, 'Flowtite Pipe DN500 PN1 SN10000', 'ביוב בגרביטציה · עובי דופן 11.1 מ״מ (שם הקובץ מספרי — זהה בתוכן לגיליון DN500 PN1)'),
  ('d5e99c29-acb5-459d-80cd-9b4265e512a7'::uuid, 'Flowtite', 500, 530, 6, 10000, NULL, 'מים בלחץ · עובי דופן 10.2 מ״מ'),
  ('e9c3be9b-bfaa-4334-aa16-9cff4dcc14ea'::uuid, 'Flowtite', 500, 530, 6, 15000, NULL, 'Technical Datasheet · מים בלחץ · עובי דופן 11.68 מ״מ'),
  ('237c6066-8db8-4f73-999d-d45f002b2f7b'::uuid, 'Flowtite', 600, 617, 1, 10000, NULL, 'ביוב בגרביטציה · עובי דופן 12.4 מ״מ'),
  ('8ef28eb1-9959-4c70-a627-e9b7433ee2f9'::uuid, 'Flowtite', 600, 617, 6, 10000, NULL, 'מים בלחץ · עובי דופן 11.6 מ״מ'),
  ('e9ee4d22-9d8a-414f-956b-b4f41fd6bbca'::uuid, 'Flowtite', 600, 617, 16, 5000, NULL, 'מים בלחץ · עובי דופן 8.4 מ״מ'),
  ('eb252d91-8f28-4a45-901e-e1cfcb0c0368'::uuid, 'Flowtite', 600, 617, 6, 15000, NULL, 'Technical Datasheet · מים בלחץ · עובי דופן 13.43 מ״מ'),
  ('a1767a69-644b-4b8c-b6a8-e49cdd551202'::uuid, 'Flowtite', 700, 719, 1, 10000, NULL, 'ביוב בגרביטציה · עובי דופן 14.4 מ״מ'),
  ('9f521b74-4965-4ad4-878f-55ca5115d62f'::uuid, 'Flowtite', 700, 719, 6, 10000, NULL, 'מים בלחץ · עובי דופן 13.4 מ״מ'),
  ('27cc2bf8-f72e-4e44-bf93-00851f40df35'::uuid, 'Flowtite', 700, 719, 16, 5000, NULL, 'מים בלחץ · עובי דופן 9.6 מ״מ'),
  ('fbb43085-00fc-469a-b7b3-88dc8b483f7f'::uuid, 'Flowtite', 700, 719, 6, 15000, NULL, 'Technical Datasheet · מים בלחץ · עובי דופן 15.52 מ״מ'),
  ('c5ac8d7c-411d-4641-984b-c30e32d5acdc'::uuid, 'Flowtite', 800, 821, 16, 5000, NULL, 'מים בלחץ · עובי דופן 10.9 מ״מ'),
  ('7ad090dd-710e-4742-82b2-37262a60f776'::uuid, 'Flowtite', 1200, 1229, 1, 10000, NULL, 'ביוב בגרביטציה · עובי דופן 23.7 מ״מ'),
  ('d07bf91e-f09b-4905-8d4f-0777a7f1fb32'::uuid, 'Flowtite', 1800, 1841, 1, 10000, NULL, 'ביוב FS3.0 · עובי דופן 34.9 מ״מ · אורך יחידה 6 מ׳ · מחבר FSC2.5'),
  ('1562d3b1-480a-4875-b9ef-c2262fd61272'::uuid, 'Flowtite', 2000, 2045, 10, 10000, NULL, 'מים בלחץ · עובי דופן 36.7 מ״מ'),
  ('3d889867-0db5-4ae2-8ebe-1d7748e0c487'::uuid, 'Flowtite', 2000, 2045, 1, 10000, NULL, 'ביוב FS3.0 · עובי דופן 38.4 מ״מ · אורך יחידה 6 מ׳ · מחבר FSC2.5'),
  ('59fe5779-4eb0-4851-ae97-8268cc89b61b'::uuid, 'Flowtite', 2400, 2453, 1, 5000, NULL, 'מים בגרביטציה · עובי דופן 36.9 מ״מ'),
  -- Hobas (Amiblu) CC relining pipes: the Hobas series names the size by its OD (DN1720 = OD1720)
  ('f98de603-3ea3-4521-98c2-4a8d8b1768bf'::uuid, 'Hobas', 1720, 1720, 1, 20000, NULL, 'Relining · עובי ספיגוט 28.45 מ״מ · אורך יחידה 1 מ׳ · שרוול נירוסטה'),
  ('50a65162-5cbd-40c3-82ad-886bd74439fd'::uuid, 'Hobas', 1720, 1720, 1, 20000, NULL, 'Relining · עובי ספיגוט 28.45 מ״מ · אורך יחידה 2 מ׳ · שרוול נירוסטה'),
  ('0129f206-bf5c-446d-bff7-91125778d0d6'::uuid, 'Hobas', 1720, 1720, 1, 20000, NULL, 'Relining · עובי ספיגוט 28.45 מ״מ · אורך יחידה 2 מ׳ · שרוול נירוסטה · 3 נחירי דיוס'),
  ('084803e3-57d0-4d21-bb22-c7962f50b0d5'::uuid, 'Hobas', 2000, 2047, 2, 20000, NULL, 'Relining בלחץ · עובי דופן 50.14 מ״מ · אורך יחידה 5.8 מ׳ · שרוול נירוסטה + מחבר PJC')
) AS v(id, mfr, dn, od, pn, sn, title, notes)
WHERE s.id = v.id;

-- ── Out of the library (deactivated, never deleted) ─────────────────────────
UPDATE public.spec_library SET active = false, manufacturer = 'Subor', family = 'pipe',
  notes = 'Subor — הוצא מהמאגר (לא בשימוש)'
WHERE id IN ('5c911dc9-fb59-4066-890a-9188b5390211', 'e619b635-41c1-42e8-b82a-12124dc06549');

UPDATE public.spec_library SET active = false, family = 'other', notes = 'שרטוט — לא מפרט טכני'
WHERE id IN ('f54e9844-64ad-4e93-ba7f-e281b2593e1f', '12a19d90-a00c-4b3c-933c-5d4142f17a51');
