import { createStudyHandler } from '../server/handler.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, sample, student, second, other, admin } from './quiz-db.mjs';

test('Space quiz lifecycle and permissions', async () => {
  const { db, rpc } = await setup();
  try {
    const quiz = await rpc('quiz_admin_save', admin, { ...sample, published: false });
    assert.deepEqual((await rpc('quiz_list', student)).quizzes, []);
    await rpc('quiz_admin_save', admin, { ...sample, id: quiz, violation_limit: 99 });
    await assert.rejects(rpc('quiz_list', 'invalid'), /Authentication/);
    for (const name of ['save', 'monitor', 'reopen', 'delete', 'lock', 'end'])
      await assert.rejects(rpc('quiz_admin_' + name, student, { quiz }), /Instructor/);
    const list = await rpc('quiz_list', student);
    assert.equal(list.bank, null);
    assert.equal(list.quizzes[0].violation_limit, 6);
    await assert.rejects(rpc('quiz_admin_save', student, sample), /Instructor/);
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.exec("set local role anon; select public.login_student('test','test')");
      }),
      /permission denied/,
    );
    assert.equal(
      (
        await db.query(
          "select has_function_privilege('service_role','public.login_student(text,text)','EXECUTE') allowed",
        )
      ).rows[0].allowed,
      true,
    );
    assert.equal(list.quizzes[0].total, undefined);
    assert.equal(list.quizzes[0].ids, undefined);
    const first = await rpc('quiz_start', student, { quiz });
    for (const name of ['get_class_links', 'get_class_link_count', 'read_student_chat', 'reserve_study_question']) {
      await assert.rejects(rpc(name, second), /Finish your quiz/);
      await rpc(name, other);
    }
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.exec('set local role anon');
        await tx.query("select public.post_student_chat($1,'test',gen_random_uuid())", [second]);
      }),
      /Finish your quiz/,
    );
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.exec('set local role anon; select * from private.quiz_answer_keys');
      }),
      /permission denied/,
    );
    const play = (op, run, data = {}, token = student) =>
      rpc('quiz_' + op, token, { attempt: run.attempt, secret: run.secret, ...data });
    await assert.rejects(play('heartbeat', first, {}, other), { code: 'PZ004' });
    assert.equal((await play('submit', first, { timed: true })).submitted, undefined);
    const bank = (await rpc('quiz_list', admin)).bank;
    for (const question of first.questions) {
      const item = (await play('get_question', first, { question })).question;
      assert.equal(item.solution, undefined);
      assert.equal(item.marks, undefined);
      const value = bank.find((b) => b.id === question).solution;
      await play('save_answer', first, {
        question,
        value: Array.isArray(value) ? value.toReversed() : value,
        version: 2,
        review: true,
      });
      await play('save_answer', first, { question, value: null, version: 1, review: false });
    }
    const next = await rpc('quiz_start', second, { quiz });
    assert.equal(next.deadline, first.deadline);
    assert.deepEqual(next.questions, first.questions);
    assert.equal(next.violations, 1);
    assert.equal(Object.keys(next.answers).length, 4);
    await assert.rejects(play('submit', first), { code: 'PZ002' });
    const event = (event) => play('record_violation', next, { event }, second);
    assert.equal((await event('blur')).violations, 1);
    await event('return');
    let result;
    for (let i = 2; i <= 6; i++) {
      await db.exec("update private.quiz_attempts set last_count=now()-interval '4 seconds'");
      assert.equal((await event('contextmenu')).violations, i - 1);
      result = await event('copy');
    }
    assert.deepEqual(Object.keys(result).sort(), ['attempt', 'last_violation', 'reason', 'submitted']);
    assert.equal(result.last_violation, 'copy');
    assert.equal(result.reason, 'Violation limit');
    assert.deepEqual(await play('submit', next), result);
    const report = async () =>
      (await rpc('quiz_admin_monitor', admin, { quiz })).students.find((s) => s.student === 2);
    const rejected = await play(
      'save_answer',
      next,
      { question: first.questions[0], value: null, version: 3, review: false },
      second,
    );
    assert.deepEqual(rejected, result);
    assert.equal((await report()).answered, 4);
    assert.equal((await report()).score, 8);
    await rpc('get_class_links', second);
    await rpc('quiz_admin_reopen', admin, { quiz, student: 2, minutes: 5, relaxed: true, reason: 'Test' });
    const resumed = await rpc('quiz_start', student, { quiz });
    assert.equal((await play('record_violation', resumed, { event: 'copy' })).violations, 1);
    await db.exec("update private.quiz_attempts set deadline=now()-interval '20 seconds'");
    const numeric = bank.find((b) => b.kind === 'numeric').id;
    await play('save_answer', resumed, { question: numeric, value: 9, version: 3, review: false });
    await db.exec(
      "update private.quiz_attempts set deadline=now()-interval '61 seconds';select private.quiz_sweep()",
    );
    assert.equal((await report()).score, 5.5);
    assert.equal((await report()).reason, 'Time expired');
  } finally {
    await db.close();
  }
});

test('Instructor locks an individual attempt, unlocks it, and deletes a live quiz', async () => {
  const { db, rpc } = await setup();
  try {
    const quiz = await rpc('quiz_admin_save', admin, sample);
    const first = await rpc('quiz_start', student, { quiz });
    const peer = await rpc('quiz_start', other, { quiz });
    const attempt = { attempt: first.attempt, secret: first.secret };
    const question = (await rpc('quiz_list', admin)).bank.find((q) => q.kind === 'numeric').id;
    const edit = { ...attempt, question, value: 8, review: false, version: 1 };
    await rpc('quiz_save_answer', student, edit);
    const lock = (locked) => rpc('quiz_admin_lock', admin, { quiz, attempt: first.attempt, locked });
    await lock(true);
    await lock(true);
    for (const op of ['heartbeat', 'get_question', 'save_answer', 'record_violation', 'submit'])
      await assert.rejects(rpc('quiz_' + op, student, { ...edit, event: 'copy' }), { code: 'PZ003' });
    await assert.rejects(rpc('quiz_start', second, { quiz }), { code: 'PZ003' });
    assert.equal((await rpc('quiz_list', student)).quizzes[0].locked, true);
    await rpc('quiz_heartbeat', other, peer);
    await lock(false);
    await assert.rejects(rpc('quiz_save_answer', student, edit), { code: 'PZ002' });
    const resumed = await rpc('quiz_start', second, { quiz });
    assert.equal(resumed.deadline, first.deadline);
    assert.equal(resumed.answers[question].value, 8);
    assert.equal(resumed.violations, 0);
    assert.equal(resumed.generation, 1);
    await assert.rejects(rpc('quiz_save_answer', second, { ...edit, secret: resumed.secret }), { code: 'PZ005' });
    const flag = await rpc('quiz_record_violation', second, { ...resumed, event: 'hidden' });
    assert.equal(flag.last_violation, 'hidden');
    const report = await rpc('quiz_admin_monitor', admin, { quiz });
    assert.equal(report.audit.filter((e) => e.action === 'Locked').length, 1);
    await rpc('quiz_admin_delete', admin, { quiz });
    await rpc('quiz_admin_delete', admin, { quiz });
    for (const token of [student, admin]) assert.deepEqual((await rpc('quiz_list', token)).quizzes, []);
    assert.equal((await rpc('quiz_list', admin)).bank.length, sample.questions.length);
    await assert.rejects(rpc('quiz_heartbeat', other, peer), { code: 'PZ004' });
    await assert.rejects(rpc('quiz_start', student, { quiz }), { code: 'PZ004' });
    await rpc('get_class_links', student);
  } finally {
    await db.close();
  }
});

test('Ending a quiz grades saved answers once and preserves receipts and events', async () => {
  const { db, rpc } = await setup();
  try {
    const quiz = await rpc('quiz_admin_save', admin, sample);
    const run = await rpc('quiz_start', student, { quiz });
    const question = (await rpc('quiz_list', admin)).bank.find((q) => q.kind === 'numeric').id;
    const edit = { ...run, question, value: 8, review: false, version: 1 };
    await rpc('quiz_save_answer', student, edit);
    await rpc('quiz_record_violation', student, { ...run, event: 'copy' });
    await rpc('quiz_admin_lock', admin, { quiz, attempt: run.attempt, locked: true });
    const peer = await rpc('quiz_start', other, { quiz });
    const earlier = await rpc('quiz_submit', other, peer);
    await rpc('quiz_admin_end', admin, { quiz });
    await rpc('quiz_admin_end', admin, { quiz });
    const receipt = await rpc('quiz_save_answer', student, { ...edit, value: 4, version: 2 });
    assert.equal(receipt.reason, 'Ended by instructor');
    assert.deepEqual(await rpc('quiz_start', second, { quiz }), receipt);
    assert.deepEqual(await rpc('quiz_heartbeat', other, peer), earlier);
    const report = await rpc('quiz_admin_monitor', admin, { quiz });
    assert.ok(report.ended_at);
    assert.equal(report.audit.filter((e) => e.action === 'Ended quiz').length, 1);
    const row = report.students.find((s) => s.attempt === run.attempt);
    assert.equal(row.score, 2);
    assert.equal(row.locked, false);
    assert.equal(row.events[0].event, 'copy');
    const summary = await rpc('quiz_admin_monitor', admin, { quiz, review_student: null, include_audit: false });
    const summaryRow = summary.students.find((s) => s.student === row.student);
    assert.equal(summaryRow.latest_violation, 'copy');
    assert.equal(summaryRow.events, null);
    assert.equal(summary.audit, null);
    const review = await rpc('quiz_admin_monitor', admin, { quiz, review_student: row.student, include_audit: true });
    assert.deepEqual(review.students.find((s) => s.student === row.student).events, row.events);
    assert.deepEqual(review.audit, report.audit);
    await assert.rejects(rpc('quiz_admin_reopen', admin, { quiz, student: 2, minutes: 5, reason: 'Review' }), /ended/);
    const empty = await rpc('quiz_admin_save', admin, sample);
    await rpc('quiz_admin_end', admin, { quiz: empty });
    await assert.rejects(rpc('quiz_start', student, { quiz: empty }), /ended/);
    assert.ok((await rpc('quiz_list', student)).quizzes.every((q) => q.ended_at));
  } finally {
    await db.close();
  }
});

test('Study Assistant refuses an open quiz before contacting the provider', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'PZ001' }, { status: 400 }),
  );
  let status;
  await createStudyHandler({ GROQ_API_KEY: 'test', NEXT_PUBLIC_SUPABASE_URL: 'https://quiz.invalid' })(
    { method: 'POST', body: { question: 'What is HTML?' }, headers: { authorization: 'Bearer ' + student } },
    {
      writeHead: (code) => {
        status = code;
      },
      end: () => {},
    },
  );
  assert.equal(status, 403);
  assert.equal(fetch.mock.callCount(), 1);
});

test('75 independent accounts can start, save and submit without shared state', async () => {
  const { db, rpc } = await setup();
  try {
    await db.exec(`
      insert into public.students(account_code,username)
        select 'test-'||i,'Tester '||i from generate_series(1,75) i;
      insert into private.student_sessions(student_id,token_hash,expires_at)
        select id,encode(extensions.digest(account_code,'sha256'),'hex'),now()+interval '30 minutes'
        from public.students where account_code like 'test-%';
    `);
    const quiz = await rpc('quiz_admin_save', admin, sample);
    const tokens = Array.from({ length: 75 }, (_, i) => 'test-' + (i + 1));
    const runs = await Promise.all(tokens.map((token) => rpc('quiz_start', token, { quiz })));
    assert.equal(new Set(runs.map((x) => x.attempt)).size, 75);
    assert.ok(new Set(runs.map((r) => r.questions.join())).size > 1);
    const { bank } = await rpc('quiz_list', admin);
    const single = bank.find((q) => q.kind === 'single').id;
    const options = await Promise.all(
      runs.map(({ attempt, secret }, i) =>
        rpc('quiz_get_question', tokens[i], { attempt, secret, question: single }),
      ),
    );
    assert.ok(new Set(options.map((r) => JSON.stringify(r.question.options))).size > 1);
    const question = bank.find((q) => q.kind === 'numeric').id;
    const timings = await Promise.all(
      runs.map(async ({ attempt, secret }, i) => {
        const start = performance.now();
        await rpc('quiz_save_answer', tokens[i], {
          attempt,
          secret,
          question,
          value: i,
          review: false,
          version: 1,
        });
        return performance.now() - start;
      }),
    );
    console.log('In-process PGlite batch save p95 (ms)', Math.round(timings.sort((a, b) => a - b)[71]));
    await Promise.all(
      runs.map(({ attempt, secret }, i) => rpc('quiz_submit', tokens[i], { attempt, secret })),
    );
    const report = await rpc('quiz_admin_monitor', admin, { quiz });
    assert.equal(report.students.filter((s) => s.submitted).length, 75);
    assert.equal(report.students.filter((s) => s.score === 2).length, 1);
    assert.equal(report.students.filter((s) => s.score === -0.5).length, 74);
  } finally {
    await db.close();
  }
});
