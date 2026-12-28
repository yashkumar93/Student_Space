-- Apply after supabase-schema.sql, supabase-login.sql and supabase-quiz.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS private.chat_files (
  message_id bigint REFERENCES private.student_chat_messages ON DELETE CASCADE,
  ordinal integer CHECK (ordinal BETWEEN 1 AND 3),
  filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 200),
  mime text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
  PRIMARY KEY (message_id, ordinal)
);
CREATE TABLE IF NOT EXISTS private.chat_reactions (
  message_id bigint REFERENCES private.student_chat_messages ON DELETE CASCADE,
  student_id bigint REFERENCES public.students ON DELETE CASCADE,
  emoji text CHECK (emoji IN ('👍','❤️','😂','🎉','👀','🙏')),
  PRIMARY KEY (message_id,student_id,emoji)
);
CREATE TABLE IF NOT EXISTS private.chat_presence (
  student_id bigint PRIMARY KEY REFERENCES public.students ON DELETE CASCADE,
  seen bigint NOT NULL DEFAULT 0,
  typing_until timestamptz
);
REVOKE ALL ON private.chat_files, private.chat_reactions, private.chat_presence FROM PUBLIC, anon, authenticated;

-- Preserve the original text-only RPC and permit file-only messages via send_chat_message.
ALTER TABLE private.student_chat_messages DROP CONSTRAINT IF EXISTS student_chat_messages_body_check;
ALTER TABLE private.student_chat_messages ADD CONSTRAINT student_chat_messages_body_check
  CHECK (length(btrim(body)) <= 1000);
CREATE OR REPLACE FUNCTION public.post_student_chat(p_session_token text, p_body text, p_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE viewer bigint := private.quiz_tool_user(p_session_token);
BEGIN
  IF coalesce(btrim(p_body),'') = '' THEN RAISE EXCEPTION 'Enter a message.' USING ERRCODE='PZ001'; END IF;
  INSERT INTO private.student_chat_messages(author_id, body, request_id)
  VALUES (viewer, btrim(p_body), p_request_id) ON CONFLICT (author_id, request_id) DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.send_chat_message(p_session_token text, p_data jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  viewer bigint := private.quiz_tool_user(p_session_token);
  body_text text := btrim(coalesce(p_data->>'text',''));
  files jsonb := coalesce(p_data->'files','[]');
  message bigint;
  item jsonb;
  bytes bytea;
  total integer := 0;
  idx integer := 0;
BEGIN
  IF length(body_text)>1000 OR jsonb_typeof(files)<>'array' OR jsonb_array_length(files)>3
     OR (body_text='' AND jsonb_array_length(files)=0) THEN
    RAISE EXCEPTION 'Send up to 1,000 characters and three files.' USING ERRCODE='PZ001';
  END IF;
  INSERT INTO private.student_chat_messages(author_id,body,request_id)
    VALUES(viewer,body_text,(p_data->>'requestId')::uuid)
    ON CONFLICT (author_id,request_id) DO NOTHING RETURNING id INTO message;
  IF message IS NULL THEN
    RETURN (SELECT id FROM private.student_chat_messages WHERE author_id=viewer AND request_id=(p_data->>'requestId')::uuid);
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(files) LOOP
    IF coalesce(item->>'mime','') NOT IN ('image/png','image/jpeg','image/webp','image/gif','application/pdf','text/plain')
      OR length(coalesce(item->>'data','')) NOT BETWEEN 1 AND 2796204
      OR length(coalesce(item->>'name','')) NOT BETWEEN 1 AND 200 THEN
      RAISE EXCEPTION 'Choose an image, PDF or text file.' USING ERRCODE='PZ001';
    END IF;
    bytes := decode(item->>'data','base64');
    total := total + octet_length(bytes);
    IF total > 2097152 OR octet_length(bytes)=0 THEN
      RAISE EXCEPTION 'Attach up to 2 MB in total.' USING ERRCODE='PZ001';
    END IF;
    idx := idx+1;
    INSERT INTO private.chat_files VALUES(message,idx,item->>'name',item->>'mime',bytes);
  END LOOP;
  UPDATE private.chat_presence SET typing_until=NULL WHERE student_id=viewer;
  RETURN message;
END $$;

CREATE OR REPLACE FUNCTION public.chat_file(p_session_token text, p_data jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.quiz_tool_user(p_session_token);
  RETURN (SELECT encode(content,'base64') FROM private.chat_files
          WHERE message_id=(p_data->>'id')::bigint AND ordinal=(p_data->>'ordinal')::integer);
END $$;

CREATE OR REPLACE FUNCTION public.react_student_chat(p_session_token text, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE viewer bigint := private.quiz_tool_user(p_session_token);
BEGIN
  IF (p_data->>'active')::boolean THEN
    INSERT INTO private.chat_reactions VALUES((p_data->>'id')::bigint,viewer,p_data->>'emoji')
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM private.chat_reactions WHERE message_id=(p_data->>'id')::bigint
      AND student_id=viewer AND emoji=p_data->>'emoji';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.read_chat_thread(p_session_token text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE viewer bigint := private.quiz_tool_user(p_session_token);
  mark bigint := (p_data->>'seen')::bigint;
  typing boolean := (p_data->>'typing')::boolean;
BEGIN
  IF mark IS NOT NULL AND NOT EXISTS (SELECT FROM private.student_chat_messages WHERE id=mark) THEN
    mark := NULL;
  END IF;
  IF mark IS NOT NULL OR typing IS NOT NULL THEN
    INSERT INTO private.chat_presence AS p(student_id,seen,typing_until)
    VALUES(viewer,coalesce(mark,0),CASE WHEN typing THEN now()+interval '5 seconds' END)
    ON CONFLICT(student_id) DO UPDATE SET seen=greatest(p.seen,excluded.seen),
      typing_until=CASE WHEN typing IS NULL THEN p.typing_until ELSE excluded.typing_until END
    WHERE excluded.seen>p.seen OR typing IS NOT NULL;
  END IF;
  -- Typing heartbeats do not need to transfer the entire transcript.
  IF typing IS NOT NULL AND mark IS NULL THEN RETURN '{}'::jsonb; END IF;
  RETURN (
    WITH recent AS MATERIALIZED (
      SELECT m.id,m.author_id,m.body,m.created_at,m.pinned,s.username,s.avatar_variant,s.avatar_color,
        CASE WHEN m.author_id=viewer THEN m.request_id END AS request_id
      FROM private.student_chat_messages m JOIN public.students s ON s.id=m.author_id
      WHERE m.pinned OR m.id IN (SELECT id FROM private.student_chat_messages ORDER BY id DESC LIMIT 100)
    ), messages AS (
      SELECT r.*,
        (SELECT jsonb_agg(jsonb_build_object('name',filename,'mime',mime,'ordinal',ordinal,
          'size',octet_length(content)) ORDER BY ordinal) FROM private.chat_files WHERE message_id=r.id) AS files,
        (SELECT jsonb_agg(to_jsonb(reaction) ORDER BY emoji) FROM
          (SELECT emoji,count(*) AS count,bool_or(student_id=viewer) AS mine
           FROM private.chat_reactions WHERE message_id=r.id GROUP BY emoji) reaction) AS reactions
      FROM recent r
    )
    SELECT jsonb_build_object(
      'messages',coalesce((SELECT jsonb_agg(m ORDER BY m.id) FROM messages m),'[]'),
      'presence',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.username,
        'typing',p.typing_until>now(),'seen',(SELECT max(id) FROM recent WHERE id<=p.seen)))
        FROM private.chat_presence p JOIN public.students s ON s.id=p.student_id
        WHERE p.student_id<>viewer AND (p.typing_until>now() OR p.seen >= (SELECT min(id) FROM recent))),'[]'))
  );
END $$;

CREATE OR REPLACE FUNCTION public.pin_student_chat(p_session_token text,p_id bigint,p_pinned boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT private.can_manage_links(private.quiz_tool_user(p_session_token)) THEN
    RAISE EXCEPTION 'Instructor only.' USING ERRCODE='PZ001';
  END IF;
  UPDATE private.student_chat_messages SET pinned=p_pinned WHERE id=p_id;
END $$;
CREATE OR REPLACE FUNCTION public.delete_student_chat(p_session_token text,p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE viewer bigint := private.quiz_tool_user(p_session_token);
BEGIN
  DELETE FROM private.student_chat_messages WHERE id=p_id AND (author_id=viewer OR private.can_manage_links(viewer));
  IF NOT FOUND THEN RAISE EXCEPTION 'Cannot delete this message.' USING ERRCODE='PZ001'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.send_chat_message(text,jsonb),public.chat_file(text,jsonb),
  public.react_student_chat(text,jsonb),public.read_chat_thread(text,jsonb),
  public.pin_student_chat(text,bigint,boolean),public.delete_student_chat(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_chat_message(text,jsonb),public.chat_file(text,jsonb),
  public.react_student_chat(text,jsonb),public.read_chat_thread(text,jsonb),
  public.pin_student_chat(text,bigint,boolean),public.delete_student_chat(text,bigint) TO anon, authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
