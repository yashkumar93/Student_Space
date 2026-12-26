-- Grant the instructor dashboard and assessment permissions to yash@niat.in.
-- Run this after supabase-schema.sql and supabase-login.sql.
BEGIN;

INSERT INTO private.class_link_instructor (singleton, student_id)
SELECT true, s.id
FROM public.students AS s
WHERE s.is_active
  AND lower(btrim(s.username)) = lower(btrim('yash@niat.in'))
ON CONFLICT (singleton) DO UPDATE
SET student_id = EXCLUDED.student_id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.students
    WHERE is_active
      AND lower(btrim(username)) = lower(btrim('yash@niat.in'))
  ) THEN
    RAISE EXCEPTION 'Active student account yash@niat.in was not found.';
  END IF;
END;
$$;

COMMIT;
