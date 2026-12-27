-- Apply after supabase-schema.sql. Reapply this file after updating the base RPCs.
begin;

create table if not exists private.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('single','multiple','boolean','numeric')),
  prompt text not null check(length(trim(prompt)) between 1 and 4000),
  options jsonb not null,
  topic text not null default '', difficulty text not null check(difficulty in ('Easy','Medium','Hard')),
  marks numeric not null check(marks between 0.01 and 1000),
  created_at timestamptz not null default now()
);
create table if not exists private.quiz_answer_keys (
  question uuid primary key references private.quiz_questions, solution jsonb not null
);
create table if not exists private.quizzes (
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(trim(title)) between 1 and 160),
  minutes int not null check(minutes between 1 and 480),
  opens timestamptz not null, closes timestamptz not null check(closes>opens),
  penalty numeric not null check(penalty between 0 and 1000),
  violation_limit int not null check(violation_limit between 1 and 100),
  questions uuid[] not null check(cardinality(questions) between 1 and 200),
  published boolean not null default false,
  monitor_topic uuid not null default gen_random_uuid()
);
alter table private.quizzes add column if not exists ended_at timestamptz;
create table if not exists private.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz uuid not null references private.quizzes,
  student bigint not null references public.students,
  unique(quiz,student),
  token_hash bytea, questions uuid[] not null, started timestamptz not null default now(),
  deadline timestamptz not null, last_seen timestamptz not null default now(),
  violations int not null default 0, last_count timestamptz, away_since timestamptz,
  submitted timestamptz, reason text, score numeric
);
alter table private.quiz_attempts add column if not exists locked boolean not null default false;
alter table private.quiz_attempts add column if not exists lock_generation int not null default 0;
create index if not exists quiz_pending on private.quiz_attempts(student,deadline) where submitted is null;
create index if not exists quiz_attempts_active_quiz on private.quiz_attempts(quiz) where submitted is null;
create table if not exists private.quiz_answers (
  attempt uuid references private.quiz_attempts, question uuid references private.quiz_questions,
  value jsonb, review boolean not null, version bigint not null, saved timestamptz not null default now(),
  primary key(attempt,question)
);
create index if not exists quiz_answers_valued_idx on private.quiz_answers(attempt) where value is not null;
create table if not exists private.quiz_violations (
  attempt uuid not null references private.quiz_attempts, event text not null,
  logged timestamptz not null default now(), counted boolean not null
);
create index if not exists quiz_events on private.quiz_violations(attempt,logged);
create table if not exists private.quiz_audit_log (
  actor bigint not null references public.students, action text not null, quiz uuid references private.quizzes,
  student bigint references public.students, detail text not null, logged timestamptz not null default now()
);
create index if not exists quiz_audit_quiz_idx on private.quiz_audit_log(quiz,logged desc);
create table if not exists private.quiz_limits (
  student bigint primary key references public.students, bucket timestamptz, requests int
);
create table if not exists private.quiz_adjustments (
  quiz uuid references private.quizzes, student bigint references public.students,
  minutes int not null check(minutes between 0 and 480), relaxed boolean not null,
  primary key(quiz,student)
);

do $$
declare tab text;
begin
  foreach tab in array array['quizzes','quiz_questions','quiz_answer_keys','quiz_attempts',
      'quiz_answers','quiz_violations','quiz_audit_log','quiz_limits','quiz_adjustments'] loop
    execute format('alter table private.%I enable row level security',tab);
    execute format('revoke all on private.%I from public,anon,authenticated',tab);
  end loop;
end $$;

-- Keep the existing tool permissions, including across distinct login sessions.
create or replace function private.quiz_tool_user(p_session_token text) returns bigint
language plpgsql set search_path=pg_catalog as $$
declare uid bigint := private.require_valid_student_session(p_session_token);
begin
  if exists(select from private.quiz_attempts where student=uid and submitted is null
      and now()<deadline+interval '60 seconds') then
    raise exception 'Finish your quiz before using this tool.' using errcode='PZ001';
  end if;
  return uid;
end $$;

CREATE OR REPLACE FUNCTION public.get_class_links(p_session_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions, pg_catalog
AS $$
BEGIN
  PERFORM private.quiz_tool_user(p_session_token);

  RETURN (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', cl.id,
          'title', cl.title,
          'url', cl.url,
          'description', cl.description,
          'tag', cl.tag,
          'category', cl.category,
          'pinned', cl.pinned,
          'added_at', cl.added_at,
          'created_at', cl.created_at
        )
        ORDER BY cl.pinned DESC, cl.created_at DESC
      ),
      '[]'::jsonb
    )
    FROM public.class_links cl
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_class_link_count(p_session_token text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.quiz_tool_user(p_session_token);
  RETURN (SELECT count(*) FROM public.class_links);
END;
$$;
REVOKE ALL ON FUNCTION public.get_class_link_count(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_class_link_count(text) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.read_student_chat(p_session_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.quiz_tool_user(p_session_token);
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id), '[]'::jsonb)
    FROM (SELECT c.id, c.author_id, s.username, c.body, c.created_at, c.pinned
      FROM private.student_chat_messages c JOIN public.students s ON s.id = c.author_id
      WHERE c.pinned OR c.id IN (SELECT id FROM private.student_chat_messages ORDER BY id DESC LIMIT 100)) m);
END;
$$;

CREATE OR REPLACE FUNCTION public.post_student_chat(p_session_token text, p_body text, p_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_id bigint := private.quiz_tool_user(p_session_token);
BEGIN
  INSERT INTO private.student_chat_messages(author_id, body, request_id)
  VALUES (account_id, btrim(p_body), p_request_id)
  ON CONFLICT (author_id, request_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.pin_student_chat(p_session_token text, p_id bigint, p_pinned boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM private.quiz_tool_user(p_session_token);
  UPDATE private.student_chat_messages SET pinned = p_pinned WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_study_question(p_session_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO private.study_usage AS usage VALUES (
    private.quiz_tool_user(p_session_token), date_trunc('minute', now()), 1
  ) ON CONFLICT (student_id) DO UPDATE SET minute = excluded.minute,
    requests = CASE WHEN usage.minute = excluded.minute THEN usage.requests + 1 ELSE 1 END
    WHERE usage.minute < excluded.minute OR usage.requests < 8;
  RETURN FOUND;
END;
$$;

create or replace function private.quiz_user(token text) returns bigint
language plpgsql set search_path=pg_catalog as $$
declare uid bigint := private.require_valid_student_session(token);
begin
  insert into private.quiz_limits as l values(uid,date_trunc('minute',now()),1)
  on conflict(student) do update set bucket=excluded.bucket,
    requests=case when l.bucket=excluded.bucket then l.requests+1 else 1 end
    where l.bucket<excluded.bucket or l.requests<300;
  if not found then raise exception 'Too many quiz requests. Retry in a minute.'; end if;
  return uid;
end $$;

-- Option indices are zero based. Multiple selections are stored in canonical order.
create or replace function private.quiz_normalize(kind text, options jsonb, val jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $$
declare selected jsonb; len int; num numeric;
begin
  if kind='numeric' then
    if jsonb_typeof(val)='number' then return val; end if;
  elsif jsonb_typeof(val)='array' and jsonb_array_length(val) between 1 and 10 then
    len := jsonb_array_length(options);
    if jsonb_array_length(val)=1 and jsonb_typeof(val->0)='number' then
      num := (val->>0)::numeric;
      if num>=0 and num<len and num=trunc(num) then return jsonb_build_array(num::int); end if;
    end if;
    select jsonb_agg(distinct n order by n) into selected from generate_series(0,len-1) n
      where val @> to_jsonb(n);
    if jsonb_array_length(selected)=jsonb_array_length(val) and (kind='multiple' or jsonb_array_length(val)=1)
      then return selected; end if;
  end if;
  raise exception 'Check the answer format and select a valid answer.';
end $$;

create or replace function public.quiz_admin_save(p_session_token text,p_data jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare
  uid bigint := private.quiz_user(p_session_token);
  qid uuid := (p_data->>'id')::uuid;
  item jsonb; ids uuid[] := '{}'; question_id uuid;
  opts jsonb; typ text; publish boolean := coalesce((p_data->>'published')::boolean,false);
begin
  if not private.can_manage_links(uid) then raise exception 'Instructor only.'; end if;
  if qid is not null then
    perform from private.quizzes where id=qid and not published for update;
    if not found then raise exception 'Only drafts can be changed.'; end if;
  end if;
  for item in select value from jsonb_array_elements(p_data->'questions') loop
    question_id := (item->>'id')::uuid;
    if question_id is null then
      typ := item->>'kind';
      opts := case typ when 'boolean' then '["True","False"]'::jsonb when 'numeric' then '[]'::jsonb else item->'options' end;
      if typ in ('single','multiple') and (jsonb_array_length(opts) not between 2 and 10 or
        exists(select from jsonb_array_elements(opts) x where jsonb_typeof(x)<>'string' or length(trim(x#>>'{}')) not between 1 and 800)
        or (select count(distinct lower(trim(x))) from jsonb_array_elements_text(opts) x)<>jsonb_array_length(opts))
        then raise exception 'Use 2 to 10 distinct options.'; end if;
      insert into private.quiz_questions(kind,prompt,options,topic,difficulty,marks)
        values(typ,trim(item->>'prompt'),opts,left(coalesce(item->>'topic',''),100),item->>'difficulty',(item->>'marks')::numeric)
        returning id into question_id;
      insert into private.quiz_answer_keys values(question_id,private.quiz_normalize(typ,opts,item->'solution'));
    end if;
    if question_id=any(ids) or not exists(select from private.quiz_questions where id=question_id)
      then raise exception 'Choose distinct questions from the bank.'; end if;
    ids := array_append(ids,question_id);
  end loop;
  if publish and (p_data->>'closes')::timestamptz<=now() then raise exception 'Choose a future closing time.'; end if;
  insert into private.quizzes as q(id,title,minutes,opens,closes,penalty,violation_limit,questions,published)
    values(coalesce(qid,gen_random_uuid()),trim(p_data->>'title'),(p_data->>'minutes')::int,
      (p_data->>'opens')::timestamptz,(p_data->>'closes')::timestamptz,(p_data->>'penalty')::numeric,
      6,ids,publish)
    on conflict(id) do update set title=excluded.title,minutes=excluded.minutes,opens=excluded.opens,
      closes=excluded.closes,penalty=excluded.penalty,violation_limit=excluded.violation_limit,
      questions=ids,published=publish where not q.published
    returning id into qid;
  insert into private.quiz_audit_log(actor,action,quiz,detail)
    values(uid,case when publish then 'Published' else 'Saved draft' end,qid,p_data->>'title');
  return qid;
end $$;

create or replace function private.quiz_ping(qid uuid) returns void language plpgsql set search_path=pg_catalog as $$
begin
  perform realtime.send('{}'::jsonb,'refresh',monitor_topic::text,false) from private.quizzes where id=qid;
exception when others then
  -- Monitoring also polls. Realtime outages must never roll back a submission.
  null;
end $$;

-- All state changes serialize on the attempt row.
create or replace function private.quiz_finish(aid uuid, why text) returns void
language plpgsql set search_path=pg_catalog as $$
begin
  update private.quiz_attempts a set submitted=now(),reason=why,away_since=null,locked=false,
    score=(select coalesce(sum(case when ans.value=k.solution then b.marks else -q.penalty end),0)
      from private.quiz_answers ans join private.quiz_questions b on b.id=ans.question
      join private.quiz_answer_keys k on k.question=b.id where ans.attempt=a.id and ans.value is not null)
    from private.quizzes q where a.id=aid and a.submitted is null and a.quiz=q.id;
  -- Ending the whole quiz sends one monitor refresh after all attempts are final.
  if found and why<>'Ended by instructor' then
    perform private.quiz_ping((select quiz from private.quiz_attempts where id=aid));
  end if;
end $$;

create or replace function private.quiz_event(aid uuid, kind text, stamp timestamptz default now())
returns void language plpgsql set search_path=pg_catalog as $$
declare a private.quiz_attempts; counts boolean;
begin
  select * into a from private.quiz_attempts where id=aid for update;
  if a.submitted is not null or a.locked or stamp>a.deadline then return; end if;
  counts := kind not in ('contextmenu','connection') and
    (a.last_count is null or stamp>=a.last_count+interval '3 seconds');
  insert into private.quiz_violations values(aid,kind,stamp,counts);
  update private.quiz_attempts set
    violations=violations+counts::int, last_count=case when counts then stamp else last_count end,
    away_since=case when kind in ('hidden','blur','fullscreen') then coalesce(away_since,stamp) else away_since end
    where id=aid;
  if counts and a.violations+1>=6 then perform private.quiz_finish(aid,'Violation limit');
  elsif counts then perform private.quiz_ping(a.quiz); end if;
end $$;

create or replace function private.quiz_tick(aid uuid) returns void
language plpgsql set search_path=pg_catalog as $$
declare a private.quiz_attempts;
begin
  select * into a from private.quiz_attempts where id=aid for update;
  -- Also finalize attempts left open under the old configurable limit.
  if a.submitted is null and a.violations>=6 then
    perform private.quiz_finish(aid,'Violation limit');
    return;
  end if;
  while a.submitted is null and a.away_since+interval '30 seconds'<=least(now(),a.deadline) loop
    update private.quiz_attempts set away_since=away_since+interval '30 seconds' where id=aid;
    perform private.quiz_event(aid,'away',a.away_since+interval '30 seconds');
    select * into a from private.quiz_attempts where id=aid;
  end loop;
  if a.submitted is null and now()>=a.deadline+interval '60 seconds' then
    perform private.quiz_finish(aid,'Time expired');
  end if;
end $$;

create or replace function private.quiz_sweep() returns void language plpgsql set search_path=pg_catalog as $$
declare item record;
begin
  for item in select * from private.quiz_attempts where submitted is null and
    (violations>=6 or now()>=deadline+interval '60 seconds' or away_since is not null or last_seen<now()-interval '35 seconds')
    for update skip locked loop
    if item.last_seen<now()-interval '35 seconds' and not exists(select from private.quiz_violations
      where attempt=item.id and event='connection' and logged>=item.last_seen) then
      perform private.quiz_event(item.id,'connection');
    end if;
    perform private.quiz_tick(item.id);
  end loop;
  delete from private.quiz_violations where logged<now()-interval '6 months';
end $$;

create or replace function public.quiz_list(p_session_token text) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare uid bigint := private.quiz_user(p_session_token); admin boolean := private.can_manage_links(uid); aid uuid;
begin
  for aid in select id from private.quiz_attempts where student=uid and submitted is null
    and (violations>=6 or away_since is not null or now()>=deadline+interval '60 seconds') loop
    perform private.quiz_tick(aid);
  end loop;
  return jsonb_build_object('now',now(),'admin',admin,
    'quizzes',coalesce((select jsonb_agg(jsonb_build_object(
      'id',q.id,'title',q.title,'published',q.published,'minutes',q.minutes,
      'opens',q.opens,'closes',q.closes,'ended_at',q.ended_at,'violation_limit',6,'penalty',q.penalty,
      'count',cardinality(q.questions),
      'attempt',a.id,'deadline',a.deadline,'submitted',a.submitted,'reason',a.reason,'locked',a.locked,
      'last_violation',case when a.reason='Violation limit' then (select event from private.quiz_violations
        where attempt=a.id and counted order by logged desc limit 1) end,
      'extra',coalesce(ad.minutes,0))
      || case when admin then jsonb_build_object('ids',q.questions,'total',(select sum(marks) from private.quiz_questions where id=any(q.questions))) else '{}'::jsonb end
      order by (a.id is not null and a.submitted is null) desc,q.closes>now() desc,q.opens desc)
      from private.quizzes q left join private.quiz_attempts a on a.quiz=q.id and a.student=uid
      left join private.quiz_adjustments ad on ad.quiz=q.id and ad.student=uid
      where q.published or admin),'[]'::jsonb),
    'bank',case when admin then coalesce((select jsonb_agg(to_jsonb(b)||jsonb_build_object('solution',k.solution)
      order by created_at desc) from private.quiz_questions b join private.quiz_answer_keys k on b.id=k.question),'[]'::jsonb) end);
end $$;

create or replace function private.quiz_play(token text, op text, payload jsonb) returns jsonb
language plpgsql set search_path=pg_catalog as $$
declare
  uid bigint := private.quiz_user(token);
  a private.quiz_attempts; q private.quizzes; b private.quiz_questions;
  question_id uuid := (payload->>'question')::uuid;
  secret text; secret_hash bytea; expires timestamptz; result jsonb := '{}'; val jsonb;
  extra int; event_type text := payload->>'event';
  need_reload boolean := false;
begin
  if private.can_manage_links(uid) then raise exception 'Use the instructor preview.'; end if;
  if op='start' then
    select * into q from private.quizzes where id=(payload->>'quiz')::uuid and published for share;
    if not found then raise exception 'This quiz is no longer available.' using errcode='PZ004'; end if;
    select * into a from private.quiz_attempts where student=uid and quiz=q.id for update;
    secret := encode(extensions.gen_random_bytes(32),'hex');
    secret_hash := extensions.digest(secret,'sha256');
    if a.id is null then
      if q.ended_at is not null then raise exception 'Your instructor has ended this quiz.'; end if;
      if now()<q.opens or now()>=q.closes then raise exception 'This quiz is outside its scheduled window.'; end if;
      select minutes into extra from private.quiz_adjustments where student=uid and quiz=q.id;
      -- Persist the permutation once. Option display order uses the same attempt's ID.
      insert into private.quiz_attempts(quiz,student,token_hash,questions,deadline)
        values(q.id,uid,secret_hash,array(select x from unnest(q.questions) x order by random()),
          least(q.closes,now()+make_interval(mins=>q.minutes))+make_interval(mins=>coalesce(extra,0)))
        returning * into a;
      perform private.quiz_ping(q.id);
    else
      if a.submitted is null and (a.violations>=6 or a.away_since is not null or now()>=a.deadline+interval '60 seconds') then
        perform private.quiz_tick(a.id);
        select * into a from private.quiz_attempts where id=a.id;
      end if;
      if a.submitted is null then
        if a.locked then raise exception 'Your instructor has locked this attempt. The timer is running.' using errcode='PZ003'; end if;
        if a.token_hash is not null then perform private.quiz_event(a.id,'reconnect'); end if;
        update private.quiz_attempts set token_hash=secret_hash,away_since=null,last_seen=now()
          where id=a.id and submitted is null;
        select * into a from private.quiz_attempts where id=a.id;
      end if;
    end if;
    result := jsonb_build_object('secret',secret,'generation',a.lock_generation,'questions',a.questions,'answers',
      coalesce((select jsonb_object_agg(question,jsonb_build_object('value',value,'version',version,'review',review))
      from private.quiz_answers where attempt=a.id),'{}'::jsonb));
  else
    select * into a from private.quiz_attempts where id=(payload->>'attempt')::uuid and student=uid for update;
    if not found then raise exception 'This quiz is no longer available.' using errcode='PZ004'; end if;
    if a.token_hash is null or a.token_hash is distinct from extensions.digest(payload->>'secret','sha256')
      then raise exception 'This attempt was resumed or unlocked. Return to Quizzes to continue.' using errcode='PZ002'; end if;
    if a.submitted is null and (a.violations>=6 or a.away_since is not null or now()>=a.deadline+interval '60 seconds') then
      perform private.quiz_tick(a.id);
      select * into a from private.quiz_attempts where id=a.id;
    end if;
  end if;

  if a.locked then raise exception 'Your instructor has locked this attempt. The timer is running.' using errcode='PZ003'; end if;
  if a.submitted is null and op in ('save_answer','record_violation') and coalesce((payload->>'generation')::int,0)<>a.lock_generation then
    raise exception 'This queued change predates an instructor lock.' using errcode='PZ005';
  end if;
  if a.submitted is null then
    if op in ('get_question','save_answer') and question_id=any(a.questions) then
      select * into strict b from private.quiz_questions where id=question_id;
      if op='get_question' and now()<a.deadline then
        result := jsonb_build_object('question',jsonb_build_object('id',b.id,'prompt',b.prompt,'kind',b.kind,
          'options',coalesce((select jsonb_agg(jsonb_build_object('index',n-1,'label',label)
            order by md5(a.id::text||b.id::text||n::text))
            from jsonb_array_elements_text(b.options) with ordinality o(label,n)),'[]'::jsonb)));
      elsif op='save_answer' then
        -- The grace interval is bounded by quiz_tick. No new prompts during grace.
        val := nullif(payload->'value','null'::jsonb);
        if val is not null then val := private.quiz_normalize(b.kind,b.options,val); end if;
        insert into private.quiz_answers as old(attempt,question,value,review,version)
          values(a.id,b.id,val,(payload->>'review')::boolean,(payload->>'version')::bigint)
          on conflict(attempt,question) do update set value=excluded.value,review=excluded.review,
            version=excluded.version,saved=now() where excluded.version>old.version;
      end if;
    elsif op='record_violation' then
      if event_type not in ('fullscreen','hidden','blur','copy','paste','cut','shortcut','contextmenu','return')
         or event_type is null then raise exception 'Unknown quiz event.'; end if;
      if event_type='return' then update private.quiz_attempts set away_since=null where id=a.id;
      else perform private.quiz_event(a.id,event_type); end if;
      need_reload := true;
    elsif op='heartbeat' then
      if a.last_seen<now()-interval '35 seconds' and not exists(select from private.quiz_violations
        where attempt=a.id and event='connection' and logged>=a.last_seen) then
        perform private.quiz_event(a.id,'connection');
      end if;
      update private.quiz_attempts set last_seen=now() where id=a.id;
      expires := public.record_student_activity(token,now());
      need_reload := true;
    elsif op='submit' then
      if now()>=a.deadline or not coalesce((payload->>'timed')::boolean,false) then
        perform private.quiz_finish(a.id,case when now()>=a.deadline then 'Time expired' else 'Submitted' end);
        need_reload := true;
      end if;
    elsif op<>'start' then raise exception 'Invalid question or request.'; end if;
  end if;
  if need_reload then
    select * into a from private.quiz_attempts where id=a.id;
  end if;
  if a.submitted is not null then
    result := jsonb_build_object('attempt',a.id,'submitted',a.submitted,'reason',a.reason);
  else
    result := result||jsonb_build_object('attempt',a.id,'now',now(),'deadline',a.deadline,
      'violations',a.violations,'expires',expires);
  end if;
  if a.violations>0 then
    result := result||jsonb_build_object('last_violation',(select event from private.quiz_violations
      where attempt=a.id and counted order by logged desc limit 1));
  end if;
  return result;
end $$;

create or replace function public.quiz_start(p_session_token text,p_data jsonb) returns jsonb
language sql security definer set search_path=pg_catalog as $$
  select private.quiz_play(p_session_token,'start',p_data);
$$;

create or replace function public.quiz_get_question(p_session_token text,p_data jsonb) returns jsonb
language sql security definer set search_path=pg_catalog as $$
  select private.quiz_play(p_session_token,'get_question',p_data);
$$;

create or replace function public.quiz_save_answer(p_session_token text,p_data jsonb) returns jsonb
language sql security definer set search_path=pg_catalog as $$
  select private.quiz_play(p_session_token,'save_answer',p_data);
$$;

create or replace function public.quiz_record_violation(p_session_token text,p_data jsonb) returns jsonb
language sql security definer set search_path=pg_catalog as $$
  select private.quiz_play(p_session_token,'record_violation',p_data);
$$;

create or replace function public.quiz_heartbeat(p_session_token text,p_data jsonb) returns jsonb
language sql security definer set search_path=pg_catalog as $$
  select private.quiz_play(p_session_token,'heartbeat',p_data);
$$;

create or replace function public.quiz_submit(p_session_token text,p_data jsonb) returns jsonb
language sql security definer set search_path=pg_catalog as $$
  select private.quiz_play(p_session_token,'submit',p_data);
$$;

create or replace function public.quiz_admin_monitor(p_session_token text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare uid bigint := private.quiz_user(p_session_token); qid uuid := (p_data->>'quiz')::uuid; aid uuid;
begin
  if not private.can_manage_links(uid) then raise exception 'Instructor only.'; end if;
  for aid in select id from private.quiz_attempts where quiz=qid and submitted is null
    and (violations>=6 or away_since is not null or now()>=deadline+interval '60 seconds') loop
    perform private.quiz_tick(aid);
  end loop;
  return jsonb_build_object('topic',(select monitor_topic from private.quizzes where id=qid),
    'ended_at',(select ended_at from private.quizzes where id=qid),
    'students',coalesce((
      with ans as (
        select qa.attempt, count(*) as answered
        from private.quiz_answers qa
        join private.quiz_attempts at on at.id=qa.attempt
        where at.quiz=qid and qa.value is not null
        group by qa.attempt
      ),
      ev as (
        select v.attempt, jsonb_agg(to_jsonb(v)-'attempt' order by v.logged desc) as events
        from private.quiz_violations v
        join private.quiz_attempts at on at.id=v.attempt
        where at.quiz=qid and (not (p_data ? 'review_student') or at.student=(p_data->>'review_student')::bigint)
        group by v.attempt
      ),
      latest as (
        select distinct on (v.attempt) v.attempt, v.event
        from private.quiz_violations v join private.quiz_attempts at on at.id=v.attempt
        where at.quiz=qid and at.violations>0 and v.counted
        order by v.attempt, v.logged desc
      )
      select jsonb_agg(jsonb_build_object(
        'student',s.id,'name',s.username,'roll',s.roll_number,'attempt',a.id,'deadline',a.deadline,
        'last_seen',a.last_seen,'offline',a.last_seen<now()-interval '35 seconds',
        'started',a.started,'submitted',a.submitted,'reason',a.reason,'score',a.score,'locked',a.locked,
        'extra',coalesce(ad.minutes,0),
        'violations',a.violations,'answered',coalesce(ans.answered,0),
        'latest_violation',latest.event,
        'events',ev.events)
        order by s.username)
      from public.students s
      left join private.quiz_attempts a on a.student=s.id and a.quiz=qid
      left join private.quiz_adjustments ad on ad.student=s.id and ad.quiz=qid
      left join ans on ans.attempt=a.id
      left join ev on ev.attempt=a.id
      left join latest on latest.attempt=a.id
      where s.id<>uid and (s.is_active or a.id is not null)),'[]'::jsonb),
    'audit',case when coalesce((p_data->>'include_audit')::boolean,true) then
      (select jsonb_agg(to_jsonb(l) order by logged desc) from private.quiz_audit_log l where quiz=qid) end);
end $$;

create or replace function public.quiz_admin_lock(p_session_token text,p_data jsonb) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare uid bigint := private.quiz_user(p_session_token); a private.quiz_attempts;
  desired boolean := (p_data->>'locked')::boolean;
begin
  if not private.can_manage_links(uid) then raise exception 'Instructor only.'; end if;
  perform from private.quizzes where id=(p_data->>'quiz')::uuid and published for share;
  if not found then raise exception 'This quiz is no longer available.'; end if;
  select * into a from private.quiz_attempts where id=(p_data->>'attempt')::uuid and quiz=(p_data->>'quiz')::uuid for update;
  if not found or desired is null or a.submitted is not null or now()>=a.deadline then
    raise exception 'Choose an in-progress attempt before its deadline.';
  end if;
  if a.locked=desired then return; end if;
  perform private.quiz_tick(a.id);
  if exists(select from private.quiz_attempts where id=a.id and submitted is not null) then return; end if;
  update private.quiz_attempts set locked=desired, away_since=null,
    lock_generation=lock_generation+desired::int,
    token_hash=case when desired then token_hash else null end where id=a.id;
  insert into private.quiz_audit_log(actor,action,quiz,student,detail)
    values(uid,case when desired then 'Locked' else 'Unlocked' end,a.quiz,a.student,'Instructor action');
  perform private.quiz_ping(a.quiz);
end $$;

create or replace function public.quiz_admin_end(p_session_token text,p_data jsonb) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare uid bigint := private.quiz_user(p_session_token); qid uuid := (p_data->>'quiz')::uuid;
  q private.quizzes; aid uuid; finished int := 0;
begin
  if not private.can_manage_links(uid) then raise exception 'Instructor only.'; end if;
  select * into q from private.quizzes where id=qid and published for update;
  if not found then raise exception 'Choose a published quiz.'; end if;
  if q.ended_at is not null then return; end if;
  update private.quizzes set ended_at=now() where id=qid;
  for aid in select id from private.quiz_attempts where quiz=qid and submitted is null order by id for update loop
    perform private.quiz_finish(aid,'Ended by instructor');
    finished := finished+1;
  end loop;
  insert into private.quiz_audit_log(actor,action,quiz,detail)
    values(uid,'Ended quiz',qid,format('Active attempts submitted: %s',finished));
  perform private.quiz_ping(qid);
end $$;

create or replace function public.quiz_admin_delete(p_session_token text,p_data jsonb) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare uid bigint := private.quiz_user(p_session_token); qid uuid := (p_data->>'quiz')::uuid;
begin
  if not private.can_manage_links(uid) then raise exception 'Instructor only.'; end if;
  perform from private.quizzes where id=qid for update;
  if not found then return; end if;
  perform from private.quiz_attempts where quiz=qid order by id for update;
  delete from private.quiz_answers where attempt in (select id from private.quiz_attempts where quiz=qid);
  delete from private.quiz_violations where attempt in (select id from private.quiz_attempts where quiz=qid);
  delete from private.quiz_adjustments where quiz=qid;
  delete from private.quiz_audit_log where quiz=qid;
  delete from private.quiz_attempts where quiz=qid;
  delete from private.quizzes where id=qid;
end $$;

create or replace function public.quiz_admin_reopen(p_session_token text,p_data jsonb) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare
  uid bigint := private.quiz_user(p_session_token); qid uuid := (p_data->>'quiz')::uuid;
  sid bigint := (p_data->>'student')::bigint; mins int := (p_data->>'minutes')::int;
  why text := trim(p_data->>'reason');
  a private.quiz_attempts; activity text;
begin
  if not private.can_manage_links(uid) then raise exception 'Instructor only.'; end if;
  if coalesce(why,'')='' or mins is null or mins not between 0 and 480 then raise exception 'Enter minutes and a reason.'; end if;
  perform from private.quizzes where id=qid and published for update;
  if not found then raise exception 'Publish the quiz first.'; end if;
  if exists(select from private.quizzes where id=qid and ended_at is not null) then
    raise exception 'This quiz has ended.';
  end if;
  perform from public.students where id=sid and is_active and id<>uid for update;
  if not found then raise exception 'Choose an active student.'; end if;
  select * into a from private.quiz_attempts where quiz=qid and student=sid for update;
  if a.id is not null then
    perform private.quiz_tick(a.id);
    select * into a from private.quiz_attempts where id=a.id;
  end if;
  if a.submitted is not null and mins=0 then raise exception 'Add time to reopen this attempt.'; end if;
  if a.id is null then
    activity := 'Set accommodation';
  elsif a.submitted is not null then
    activity := 'Reopened';
    update private.quiz_attempts set submitted=null,reason=null,score=null,violations=0,last_count=null,
      token_hash=null,deadline=now()+make_interval(mins=>mins),last_seen=now() where id=a.id;
  else
    activity := 'Adjusted';
    update private.quiz_attempts set deadline=greatest(deadline,now())+make_interval(mins=>mins) where id=a.id;
  end if;
  insert into private.quiz_adjustments values(qid,sid,mins,false)
    on conflict(quiz,student) do update set minutes=mins,relaxed=false;
  insert into private.quiz_audit_log(actor,action,quiz,student,detail)
    values(uid,activity,qid,sid,format('%s min. %s',mins,why));
  perform private.quiz_ping(qid);
end $$;

do $$
declare fn record;
begin
  for fn in select p.oid::regprocedure as signature,n.nspname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('private','public') and p.proname ~ '^quiz_' loop
    execute format('revoke all on function %s from public,anon,authenticated',fn.signature);
    if fn.nspname='public' then
      execute format('grant execute on function %s to anon,authenticated',fn.signature);
    end if;
  end loop;
  if exists(select from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
  end if;
  if exists(select from pg_extension where extname='pg_cron') then
    perform cron.schedule('space-quiz-expiry','* * * * *','select private.quiz_sweep()');
  else
    raise warning 'Enable pg_cron and rerun supabase-quiz.sql for unattended expiry and retention.';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
