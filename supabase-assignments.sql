-- Run after supabase-schema.sql and supabase-login.sql.
BEGIN;

ALTER TABLE private.assessments
  ADD COLUMN IF NOT EXISTS fields jsonb NOT NULL DEFAULT
    '[{"label":"Submission link","kind":"link","required":false},{"label":"Submission PDF","kind":"pdf","required":false}]',
  ADD COLUMN IF NOT EXISTS resources jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS request_id uuid UNIQUE;

CREATE TABLE IF NOT EXISTS private.assignment_submissions (
  assessment_id uuid REFERENCES private.assessments ON DELETE CASCADE,
  student_id bigint REFERENCES public.students ON DELETE CASCADE,
  answers jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (assessment_id, student_id)
);
CREATE TABLE IF NOT EXISTS private.assignment_pdfs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES private.assessments ON DELETE CASCADE,
  -- NULL identifies instructor-provided reading material.
  student_id bigint REFERENCES public.students ON DELETE CASCADE,
  filename text NOT NULL,
  content bytea NOT NULL
);
ALTER TABLE private.assignment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.assignment_pdfs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.assignment_submissions, private.assignment_pdfs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.assignment_link(value text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  IF value IS NULL OR length(value) > 4096 OR value !~* '^https?://[^/[:space:]?#]+([/?#][^[:space:]]*)?$' THEN
    RAISE EXCEPTION 'Enter a complete http or https link.';
  END IF;
  RETURN value;
END $$;

CREATE OR REPLACE FUNCTION private.save_assignment_pdf(aid uuid, owner_id bigint, file jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  bytes bytea;
  file_id uuid;
  name text := btrim(file->>'name');
BEGIN
  IF name IS NULL OR length(name) NOT BETWEEN 1 AND 255 OR
     coalesce(length(file->>'content'), 0) NOT BETWEEN 8 AND 6990508 THEN
    RAISE EXCEPTION 'Choose a PDF of up to 5 MB.';
  END IF;
  bytes := decode(file->>'content', 'base64');
  IF octet_length(bytes) > 5242880 OR substring(bytes FROM 1 FOR 5) <> convert_to('%PDF-', 'UTF8') THEN
    RAISE EXCEPTION 'Choose a valid PDF of up to 5 MB.';
  END IF;
  INSERT INTO private.assignment_pdfs(assessment_id,student_id,filename,content)
    VALUES(aid,owner_id,name,bytes) RETURNING id INTO file_id;
  RETURN jsonb_build_object('kind','pdf','id',file_id,'name',name,'size',octet_length(bytes));
END $$;

CREATE OR REPLACE FUNCTION public.create_assignment_form(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  aid uuid;
  request_key uuid := (p_data->>'request_id')::uuid;
  field jsonb;
  resource jsonb;
  saved jsonb;
  form_fields jsonb := '[]';
  form_resources jsonb := '[]';
  total_bytes bigint := 0;
BEGIN
  PERFORM private.require_link_instructor(p_session_token);
  IF request_key IS NULL THEN RAISE EXCEPTION 'Missing form identifier.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(request_key::text,0));
  SELECT id INTO aid FROM private.assessments WHERE request_id = request_key;
  IF FOUND THEN RETURN to_jsonb(aid); END IF;
  IF jsonb_typeof(p_data->'fields') IS DISTINCT FROM 'array' OR
     jsonb_array_length(p_data->'fields') NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'Add between 1 and 12 submission fields.';
  END IF;
  FOR field IN SELECT value FROM jsonb_array_elements(p_data->'fields') LOOP
    IF coalesce(field->>'kind','') NOT IN ('link','pdf','text') OR
       length(btrim(coalesce(field->>'label',''))) NOT BETWEEN 1 AND 120 OR
       jsonb_typeof(field->'required') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Give each submission field a label and a valid type.';
    END IF;
    form_fields := form_fields || jsonb_build_object('kind',field->>'kind','label',btrim(field->>'label'),'required',field->'required');
  END LOOP;
  IF jsonb_typeof(p_data->'resources') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'resources') > 12 THEN
    RAISE EXCEPTION 'Add up to 12 resources.';
  END IF;
  aid := (public.create_instructor_assessment(p_session_token,p_data - 'resource_url')->>'id')::uuid;
  FOR resource IN SELECT value FROM jsonb_array_elements(p_data->'resources') LOOP
    IF resource->>'kind' = 'link' THEN
      saved := jsonb_build_object('kind','link','url',private.assignment_link(resource->>'url'));
    ELSIF resource->>'kind' = 'pdf' THEN
      saved := private.save_assignment_pdf(aid,NULL,resource);
      total_bytes := total_bytes + (saved->>'size')::integer;
      IF total_bytes > 10485760 THEN RAISE EXCEPTION 'PDFs must total 10 MB or less.'; END IF;
    ELSE
      RAISE EXCEPTION 'Unknown resource type.';
    END IF;
    form_resources := form_resources || saved;
  END LOOP;
  UPDATE private.assessments SET fields = form_fields,
    resources = form_resources, request_id = request_key WHERE id = aid;
  RETURN to_jsonb(aid);
END $$;

CREATE OR REPLACE FUNCTION public.publish_assignment_form(p_session_token text, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.require_link_instructor(p_session_token);
  UPDATE private.assessments SET status = 'published', updated_at = now()
    WHERE id = (p_data->>'id')::uuid AND status IN ('draft','published');
  IF NOT FOUND THEN RAISE EXCEPTION 'This assessment is unavailable.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.update_assignment_form(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE updated private.assessments;
BEGIN
  PERFORM private.require_link_instructor(p_session_token);
  UPDATE private.assessments SET
    title = coalesce(nullif(btrim(p_data->>'title'), ''), title),
    track = coalesce(nullif(btrim(p_data->>'track'), ''), track),
    assessment_type = coalesce(nullif(btrim(p_data->>'assessment_type'), ''), assessment_type),
    description = coalesce(p_data->>'description', description),
    instructions = coalesce(p_data->>'instructions', instructions),
    due_at = CASE WHEN p_data ? 'due_at' THEN nullif(p_data->>'due_at','')::timestamptz ELSE due_at END,
    points = coalesce(nullif(p_data->>'points','')::integer, points),
    updated_at = now()
  WHERE id = (p_data->>'id')::uuid
  RETURNING * INTO updated;
  IF NOT FOUND THEN RAISE EXCEPTION 'This assessment is unavailable.'; END IF;
  RETURN to_jsonb(updated);
END $$;

CREATE OR REPLACE FUNCTION public.delete_assignment_form(p_session_token text, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.require_link_instructor(p_session_token);
  DELETE FROM private.assessments WHERE id = (p_data->>'id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'This assessment is unavailable.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.read_assignment_forms(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE viewer bigint := private.require_valid_student_session(p_session_token);
BEGIN
  RETURN (SELECT coalesce(jsonb_agg((to_jsonb(a) - 'request_id' - 'created_by') ||
      jsonb_build_object('submission', CASE WHEN s.student_id IS NOT NULL THEN
        jsonb_build_object('answers',s.answers,'submitted_at',s.submitted_at) END)
      ORDER BY a.created_at DESC), '[]')
    FROM private.assessments a LEFT JOIN private.assignment_submissions s
      ON s.assessment_id = a.id AND s.student_id = viewer
    WHERE a.status = 'published' AND a.track IN (p_data->>'track','General'));
END $$;

CREATE OR REPLACE FUNCTION public.submit_assignment_form(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  viewer bigint := private.require_valid_student_session(p_session_token);
  brief private.assessments;
  receipt private.assignment_submissions;
  answers jsonb := '[]';
  field jsonb;
  answer jsonb;
  saved jsonb;
  total_bytes bigint := 0;
  answered boolean := false;
BEGIN
  SELECT * INTO brief FROM private.assessments WHERE id = (p_data->>'id')::uuid AND status='published' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This assessment is unavailable.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(brief.id::text || ':' || viewer::text,0));
  SELECT * INTO receipt FROM private.assignment_submissions WHERE assessment_id = brief.id AND student_id = viewer;
  IF NOT FOUND THEN
    IF brief.due_at <= clock_timestamp() THEN RAISE EXCEPTION 'The submission deadline has passed.'; END IF;
    IF jsonb_typeof(p_data->'answers') IS DISTINCT FROM 'array' OR
       jsonb_array_length(p_data->'answers') <> jsonb_array_length(brief.fields) THEN
      RAISE EXCEPTION 'Complete the fields in this assignment.';
    END IF;
    FOR i IN 0..jsonb_array_length(brief.fields)-1 LOOP
      field := brief.fields->i;
      answer := p_data->'answers'->i;
      IF answer = 'null'::jsonb THEN
        IF (field->>'required')::boolean THEN RAISE EXCEPTION '% is required.', field->>'label'; END IF;
        saved := 'null';
      ELSIF field->>'kind' = 'pdf' THEN
        saved := private.save_assignment_pdf(brief.id,viewer,answer);
        total_bytes := total_bytes + (saved->>'size')::integer;
        IF total_bytes > 10485760 THEN RAISE EXCEPTION 'PDFs must total 10 MB or less.'; END IF;
        answered := true;
      ELSIF field->>'kind' = 'text' THEN
        IF jsonb_typeof(answer) IS DISTINCT FROM 'object' OR length(coalesce(answer->>'text','')) NOT BETWEEN 1 AND 10000 THEN
          RAISE EXCEPTION '% must contain between 1 and 10000 characters.', field->>'label';
        END IF;
        saved := jsonb_build_object('kind','text','text',answer->>'text');
        answered := true;
      ELSE
        saved := jsonb_build_object('kind','link','url',private.assignment_link(answer->>'url'));
        answered := true;
      END IF;
      answers := answers || jsonb_build_array(saved);
    END LOOP;
    IF NOT answered THEN RAISE EXCEPTION 'Add at least one link or PDF before submitting.'; END IF;
    INSERT INTO private.assignment_submissions(assessment_id,student_id,answers)
      VALUES(brief.id,viewer,answers) RETURNING * INTO receipt;
  END IF;
  RETURN jsonb_build_object('answers',receipt.answers,'submitted_at',receipt.submitted_at);
END $$;

CREATE OR REPLACE FUNCTION public.read_assignment_submissions(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.require_link_instructor(p_session_token);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('student_id',s.student_id,'username',u.username,
      'roll_number',u.roll_number,'answers',s.answers,'submitted_at',s.submitted_at) ORDER BY s.submitted_at DESC),'[]')
    FROM private.assignment_submissions s JOIN public.students u ON u.id=s.student_id
    WHERE assessment_id = (p_data->>'id')::uuid);
END $$;

CREATE OR REPLACE FUNCTION public.read_assignment_pdf(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  viewer bigint := private.require_valid_student_session(p_session_token);
  result jsonb;
BEGIN
  SELECT jsonb_build_object('name',f.filename,'content',encode(f.content,'base64')) INTO result
    FROM private.assignment_pdfs f JOIN private.assessments a ON a.id=f.assessment_id
    WHERE f.id=(p_data->>'id')::uuid AND (private.can_manage_links(viewer) OR
      (a.status='published' AND (f.student_id IS NULL OR f.student_id=viewer)));
  IF result IS NULL THEN RAISE EXCEPTION 'This PDF is unavailable.'; END IF;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.get_active_viewer_count(p_session_token text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.require_valid_student_session(p_session_token);
  RETURN (SELECT count(DISTINCT ss.student_id)::integer
    FROM private.student_sessions ss
    JOIN public.students s ON s.id = ss.student_id
    WHERE ss.expires_at > now() AND s.is_active);
END $$;

REVOKE ALL ON FUNCTION private.assignment_link(text), private.save_assignment_pdf(uuid,bigint,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_assignment_form(text,jsonb), public.publish_assignment_form(text,jsonb), public.update_assignment_form(text,jsonb), public.delete_assignment_form(text,jsonb),
  public.read_assignment_forms(text,jsonb), public.submit_assignment_form(text,jsonb),
  public.read_assignment_submissions(text,jsonb), public.read_assignment_pdf(text,jsonb),
  public.get_active_viewer_count(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_assignment_form(text,jsonb), public.publish_assignment_form(text,jsonb), public.update_assignment_form(text,jsonb), public.delete_assignment_form(text,jsonb),
  public.read_assignment_forms(text,jsonb), public.submit_assignment_form(text,jsonb),
  public.read_assignment_submissions(text,jsonb), public.read_assignment_pdf(text,jsonb),
  public.get_active_viewer_count(text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
