import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, admin, student, other } from './quiz-db.mjs';

test('student chat keeps files private, retries idempotent, and presence scoped to the viewer', async t => {
  const { db, rpc } = await setup();
  t.after(() => db.close());
  const sql = readFileSync('supabase-student-chat.sql', 'utf8');
  await db.exec(sql);
  const draft = {
    requestId: crypto.randomUUID(),
    files: [{ name: 'class.txt', mime: 'text/plain', data: Buffer.from('notes').toString('base64') }],
  };
  const id = await rpc('send_chat_message', student, draft);
  await db.exec(sql);
  assert.equal(await rpc('send_chat_message', student, draft), id);
  const read = (token, args = {}) => rpc('read_chat_thread', token, args);
  const file = token => rpc('chat_file', token, { id, ordinal: 1 });
  await assert.rejects(file('bad-session'));
  assert.equal(await file(other), draft.files[0].data);
  await assert.rejects(rpc('send_chat_message', student, {
    requestId: crypto.randomUUID(), files: [{ ...draft.files[0], mime: 'text/html' }],
  }));
  await assert.rejects(rpc('send_chat_message', student, {
    requestId: crypto.randomUUID(), files: Array(3).fill({ ...draft.files[0], data: Buffer.alloc(720000).toString('base64') }),
  }));
  const first = await read(other, { seen: id, typing: true });
  assert.equal(first.messages.length, 1);
  assert.equal(first.messages[0].request_id, null);
  assert.equal(first.messages[0].files[0].size, 5);
  assert.equal(first.messages[0].files[0].data, undefined);
  assert.equal(first.presence.length, 0);
  const reaction = { id, emoji: String.fromCodePoint(0x1f44d), active: true };
  await rpc('react_student_chat', other, reaction);
  await rpc('react_student_chat', other, reaction);
  const shared = await read(student);
  assert.equal(shared.presence[0].typing, true);
  assert.equal(shared.presence[0].seen, id);
  assert.equal(shared.messages[0].reactions[0].count, 1);
  assert.equal(shared.messages[0].reactions[0].mine, false);
  assert.equal((await read(other)).messages[0].reactions[0].mine, true);
  await rpc('react_student_chat', other, { ...reaction, active: false });
  await db.exec("update private.chat_presence set typing_until = now() - interval '1 second'");
  assert.equal((await read(student)).presence[0].typing, false);
  await assert.rejects(db.query('select public.pin_student_chat($1,$2,true)', [student,id]));
  await assert.rejects(db.query('select public.delete_student_chat($1,$2)', [other,id]));
  await db.query('select public.pin_student_chat($1,$2,true)', [admin,id]);
  assert.equal((await read(student)).messages[0].pinned, true);
  await db.query('select public.delete_student_chat($1,$2)', [student,id]);
  assert.equal(await file(other), null);
  assert.equal((await read(student)).messages.length, 0);
});
