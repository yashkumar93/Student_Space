import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoginHandler } from '../server/login.js';
import { setup } from './quiz-db.mjs';

const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://quiz.invalid', SUPABASE_SECRET_KEY: 'sb_secret_local_only' };
const valid = { username: ' Maya Shah ', password: ' example ' };
async function post(handler, body = valid, headers = {}) {
  const req = { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body };
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    end(data) { this.data = JSON.parse(data); },
  };
  await handler(req, res);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  return res;
}

test('rejects invalid and cross-site requests before sending credentials', async () => {
  let calls = 0;
  const handler = createLoginHandler(env, () => { calls++; });
  assert.equal((await post(handler, '{')).statusCode, 400);
  assert.equal((await post(handler, { ...valid, password: 42 })).statusCode, 400);
  assert.equal((await post(handler, valid, { 'sec-fetch-site': 'cross-site' })).statusCode, 403);
  assert.equal((await post(handler, valid, { 'content-type': 'text/plain' })).statusCode, 415);
  assert.equal((await post(handler, valid, { 'content-length': '9000' })).statusCode, 413);
  assert.equal((await post(createLoginHandler({}, () => { calls++; }))).statusCode, 503);
  assert.equal(calls, 0);
});

test('returns only session fields and hides upstream details', async () => {
  const result = {
    authenticated: true, student: { username: 'Maya Shah', password_hash: 'private' },
    session_token: 'a'.repeat(64), expires_at: new Date(Date.now() + 60000).toISOString(),
    extra: env.SUPABASE_SECRET_KEY,
  };
  let sent;
  const handler = createLoginHandler(env, (_, options) => {
    sent = options;
    return Response.json(result);
  });
  const response = await post(handler);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(sent.body), { p_username: 'Maya Shah', p_password: ' example ' });
  assert.deepEqual(response.data, {
    student: { username: 'Maya Shah' }, session_token: result.session_token, expires_at: result.expires_at,
  });
  for (const [status, reply] of [
    [503, () => { throw Error('private'); }],
    [503, () => Response.json({ error: 'private' }, { status: 401 })],
    [503, () => Response.json({ authenticated: true })],
    [401, () => Response.json({ authenticated: false, error: 'private' })],
    [429, () => Response.json({ authenticated: false, rate_limited: true })],
  ]) {
    const res = await post(createLoginHandler(env, reply));
    assert.equal(res.statusCode, status);
    assert.doesNotMatch(JSON.stringify(res.data), /private/);
  }
});

test('login grants, failure limit, reset and session validation', async () => {
  const { db, login, rpc } = await setup();
  try {
    for (const role of ['anon', 'authenticated']) {
      const check = await db.query("select has_function_privilege($1,'public.login_student(text,text)','EXECUTE') allowed", [role]);
      assert.equal(check.rows[0].allowed, false);
    }
    await login('Maya Shah', 'wrong');
    const session = await login('Maya Shah', 'example');
    assert.equal(session.authenticated, true);
    assert.equal((await rpc('verify_student_session', session.session_token)).student.id, 2);
    for (let i = 0; i < 10; i++) {
      const failed = await login(' MAYA shah ', 'wrong');
      assert.equal(failed.authenticated, false);
      assert.equal(failed.rate_limited, undefined);
    }
    assert.equal((await login('Maya Shah', 'example')).rate_limited, true);
    assert.equal((await login('other', 'wrong')).rate_limited, undefined);
    await db.exec("update private.login_attempts set reset_at = now() - interval '1 second'");
    assert.equal((await login('Maya Shah', 'example')).authenticated, true);
  } finally {
    await db.close();
  }
});
