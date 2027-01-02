import { chromium } from 'playwright-core';
import { startPortal } from './next-server.mjs';
import assert from 'node:assert/strict';
import { setup, sample, student, admin } from './quiz-db.mjs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://quiz.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'local-tests-only';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_local_test_only';
const { db, rpc, login } = await setup();
// Use the fixture database for the login handler in the browser scenario.
const { createLoginHandler } = await import('../server/login.js');
const fixtureLogin = createLoginHandler(process.env, async (url, options) => {
  assert.equal(String(url), 'https://quiz.invalid/rest/v1/rpc/login_student');
  assert.equal(options.headers.apikey, process.env.SUPABASE_SECRET_KEY);
  assert.equal(options.headers.Authorization, undefined);
  const { p_username, p_password } = JSON.parse(options.body);
  return Response.json(await login(p_username, p_password));
});
const server = await startPortal(3192);
const address = server.address;
const quiz = await rpc('quiz_admin_save', admin, sample);
const browser = await chromium.launch({ channel: process.env.QUIZ_BROWSER || 'chrome', headless: true });
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  screen: { width: 1366, height: 768 },
});
page.setDefaultTimeout(15000);
await page.routeWebSocket('**/*', (socket) => socket.close());
let offline = false;
page.on('pageerror', (e) => console.error(e.message));
async function routePortal(route) {
  const request = route.request(),
    url = request.url();
  if (url === address + 'api/login') {
    const headers = {};
    let body;
    const res = { setHeader(name, value) { headers[name] = value; }, end(value) { body = value; } };
    await fixtureLogin({ method: request.method(), headers: request.headers(), body: request.postData() }, res);
    return route.fulfill({ status: res.statusCode, headers, body });
  }
  if (url.startsWith(address)) return route.continue();
  if (!url.includes('/rest/v1/rpc/')) return route.abort();
  const name = url.split('/').pop();
  if (offline) return route.abort();
  const { p_session_token: token, p_data: data } = request.postDataJSON();
  try {
    const json =
      name === 'record_student_activity'
        ? new Date(Date.now() + 1800000).toISOString()
        : name === 'read_presentations'
          ? { live_id: null }
          : await rpc(name, token, data);
    return route.fulfill({ json });
  } catch (e) {
    console.error(name, e.message);
    return route.fulfill({ status: 400, json: { code: e.code, message: e.message } });
  }
}
await page.route('**/*', routePortal);
async function signIn(token, target = page) {
  const { student, expires_at } = await rpc('verify_student_session', token);
  await target.evaluate((session) => localStorage.setItem('niat_student_session_v1', JSON.stringify(session)), {
    student,
    token,
    expiresAt: expires_at,
  });
  await target.reload();
}
const button = (name) => page.getByRole('button', { name, exact: true });
const shot = async (name) => {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.QUIZ_SHOTS)
    await page.screenshot({ path: join(tmpdir(), 'space-' + name + '.png'), fullPage: true });
};
try {
  await page.goto(address + '#quizzes', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.locator('input[type=password]').first().waitFor();
  assert.equal(await page.locator('.quiz').count(), 0);
  await page.locator('#login-username').fill('Maya Shah');
  await page.locator('#login-password').fill('incorrect');
  await button('Sign in').click();
  await page.getByText('Invalid username or password.').waitFor();
  await page.locator('#login-password').fill('example');
  await button('Sign in').click();
  await button('Workspace').click();
  await page.getByRole('link', { name: 'Quizzes' }).click();
  await button('Get ready').waitFor();
  assert.equal(await button('New quiz').count(), 0);
  assert.equal(await button('Upload CSV').count(), 0);
  await button('Get ready').click();
  await shot('rules');
  await page.getByRole('checkbox').check();
  await button('Start in fullscreen').click();
  const input = page.locator('fieldset input').first();
  await input.waitFor();
  await shot('player');
  assert.equal(await page.locator('.portal-header').count(), 0);
  await button('Mark for review').click();
  await page.getByText('All changes saved').waitFor();
  offline = true;
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  if ((await input.getAttribute('type')) === 'number') await input.fill('8');
  else await input.check();
  await page.getByText('1 of 4 answered').waitFor();
  await page.waitForTimeout(400);
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText('All changes saved').waitFor();
  const report = async () =>
    (await rpc('quiz_admin_monitor', admin, { quiz })).students.find((s) => s.student === 2);
  assert.equal((await report()).answered, 1);
  assert.equal((await report()).violations, 0);
  await page.evaluate(() => document.exitFullscreen());
  await page.getByText('Violation 1', { exact: true }).waitFor();
  await page.getByText('Left fullscreen', { exact: true }).waitFor();
  assert.equal(await page.locator('fieldset').count(), 0);
  await button('Return to quiz').click();
  await input.waitFor();
  assert.equal((await report()).violations, 1);
  await page.reload();
  await button('Resume').click();
  await page.getByRole('checkbox').check();
  await button('Resume in fullscreen').click();
  await button('Return to quiz').click();
  await page.getByText('1 of 4 answered').waitFor();
  await button('Marked for review').waitFor();
  await button('Next').click();
  await input.waitFor();
  await button('Submit quiz').click();
  await button('Submit answers').click();
  await page.getByText('Quiz submitted').waitFor();
  assert(!/marks|score|correct answer/i.test(await page.locator('body').innerText()));
  await signIn(admin);
  await button('New quiz').click();
  await page.getByLabel('Quiz title').fill('Web basics');
  await button('Add question').click();
  await page.getByLabel('Question', { exact: true }).fill('Which element represents a link?');
  await page.getByLabel('Option 1', { exact: true }).fill('<a>');
  await page.getByLabel('Option 2', { exact: true }).fill('<p>');
  await page.getByLabel('Correct option 1').check();
  await button('Done').click();
  const file = page.locator('input[type=file]');
  await file.setInputFiles({
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('type,question,answer\nnumeric,Value,invalid'),
  });
  await page.getByText(/Row 2/).waitFor();
  await file.setInputFiles('public/quiz-template.csv');
  await button('Add 4 questions').waitFor();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await shot('csv');
  await button('Add 4 questions').click();
  await page.getByText('5 questions', { exact: true }).waitFor();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await shot('builder');
  await button('Preview quiz').click();
  await page.getByText('Answer: 8', { exact: true }).waitFor();
  const publishRequest = page.waitForRequest((request) =>
    request.method() === 'POST' && request.url().endsWith('/rest/v1/rpc/quiz_admin_save'),
  );
  await button('Publish to all students').click();
  assert.equal((await publishRequest).postDataJSON().p_data.violation_limit, 6);
  await page.locator('article').getByText('Web basics', { exact: true }).waitFor();
  await page.locator('article').filter({ hasText: sample.title }).getByRole('button').click();
  await page.getByText('Live monitor', { exact: true }).waitFor();
  await page.locator('tr').filter({ hasText: 'Maya Shah' }).getByRole('button').click();
  await page.getByText('Event timeline').waitFor();
  await page.getByLabel('Use dark theme').click();
  await shot('monitor');
  const download = page.waitForEvent('download');
  await button('Export marks').click();
  assert.equal((await download).suggestedFilename(), 'quiz-marks.csv');
  await button('Quizzes').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('New quiz').waitFor();
  await shot('mobile');
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(student);
  await button('Get ready').click();
  await page.getByRole('checkbox').check();
  await button('Start in fullscreen').click();
  await input.waitFor();
  for (let i = 1; i <= 6; i++) {
    if (i === 6) {
      offline = true;
      if ((await input.getAttribute('type')) === 'number') await input.fill('8');
      else await input.check();
      await page.getByText('1 of 5 answered').waitFor();
    }
    // Advance the grouping window in the isolated fixture.
    await db.exec(
      "update private.quiz_attempts set last_count=now()-interval '4 seconds' where submitted is null",
    );
    await page.keyboard.press('Control+c');
    if (i === 6) {
      await page.getByText(/Waiting for the server/).waitFor();
      assert.equal(await page.locator('fieldset').count(), 0);
      offline = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    }
    if (i < 6) {
      await page.getByText('Violation ' + i, { exact: true }).waitFor();
      await button('Return to quiz').click();
      await input.waitFor();
    }
  }
  await page.getByText('Quiz submitted').waitFor();
  assert((await page.locator('body').innerText()).includes('Violation limit'));
  const imported = (await rpc('quiz_list', admin)).quizzes.find((q) => q.title === 'Web basics');
  const submitted = (await rpc('quiz_admin_monitor', admin, { quiz: imported.id })).students.find(
    (s) => s.student === 2,
  );
  assert.equal(submitted.violations, 6);
  assert.equal(submitted.answered, 1);
  // A reload after warning five should submit the last queued answer first.
  const last = await rpc('quiz_admin_save', admin, { ...sample, title: 'Resume at limit' });
  await signIn(student);
  await button('Get ready').click();
  await page.getByRole('checkbox').check();
  await button('Start in fullscreen').click();
  await input.waitFor();
  const sid = (await rpc('quiz_admin_monitor', admin, { quiz: last })).students.find(
    (s) => s.student === 2,
  ).attempt;
  await db.query(
    "update private.quiz_attempts set violations=5,last_count=now()-interval '4 seconds' where id=$1",
    [sid],
  );
  offline = true;
  if ((await input.getAttribute('type')) === 'number') await input.fill('8');
  else await input.check();
  await page.getByText('Offline · retrying').waitFor();
  offline = false;
  await page.reload();
  await button('Resume').click();
  await page.getByRole('checkbox').check();
  await button('Resume in fullscreen').click();
  await page.getByText('Quiz submitted').waitFor();
  const final = (await rpc('quiz_admin_monitor', admin, { quiz: last })).students.find(
    (s) => s.student === 2,
  );
  assert.equal(final.violations, 6);
  assert.equal(final.answered, 1);
  await rpc('quiz_admin_save', admin, { ...sample, title: 'Live controls' });
  const instructor = await browser.newPage();
  await instructor.routeWebSocket('**/*', (socket) => socket.close());
  await instructor.route('**/*', routePortal);
  await instructor.goto(address + '#quizzes');
  await signIn(admin, instructor);
  await signIn(student);
  await button('Get ready').click();
  await page.getByRole('checkbox').check();
  await button('Start in fullscreen').click();
  await input.waitFor();
  await instructor.locator('article').filter({ hasText: 'Live controls' }).getByRole('button').click();
  await instructor.locator('tr').filter({ hasText: 'Maya Shah' }).getByRole('button', { name: 'Review' }).click();
  const control = (name) => instructor.getByRole('button', { name, exact: true });
  await control('Lock attempt').click();
  await page.getByRole('heading', { name: 'Attempt locked' }).waitFor();
  assert.equal(await page.locator('fieldset').count(), 0);
  await button('Back to quizzes').click();
  await page.getByText(/Locked by instructor/).waitFor();
  await control('Unlock attempt').click();
  await button('Resume').click();
  await page.getByRole('checkbox').check();
  await button('Resume in fullscreen').click();
  await input.waitFor();
  await control('Delete quiz').click();
  await control('Keep quiz').click();
  await control('Delete quiz').click();
  await control('Delete permanently').click();
  await instructor.getByRole('heading', { name: 'Quizzes', exact: true }).waitFor();
  assert.equal(await instructor.getByRole('heading', { name: 'Live controls' }).count(), 0);
  await page.getByRole('heading', { name: 'Quiz removed' }).waitFor();
  assert.equal(await page.locator('fieldset').count(), 0);
  await rpc('quiz_admin_save', admin, { ...sample, title: 'End of class' });
  await button('Back to quizzes').click();
  await button('Get ready').click();
  await page.getByRole('checkbox').check();
  await button('Start in fullscreen').click();
  await input.waitFor();
  await instructor.reload();
  await instructor.locator('article').filter({ hasText: 'End of class' }).getByRole('button').click();
  await control('End quiz for everyone').click();
  await control('Keep quiz open').click();
  await control('End quiz for everyone').click();
  const slider = control('Slide to confirm');
  let endRequests = 0;
  instructor.on('request', (request) => {
    if (request.url().endsWith('/rpc/quiz_admin_end')) endRequests++;
  });
  await slider.click();
  await slider.press('Enter');
  await slider.press('ArrowRight');
  await slider.press('Escape');
  async function slide(fraction) {
    await slider.click({ trial: true });
    const track = await instructor.locator('.sld-track').boundingBox();
    const handle = await slider.boundingBox();
    const y = handle.y + handle.height / 2;
    await instructor.mouse.move(handle.x + handle.width / 2, y);
    await instructor.mouse.down();
    await instructor.mouse.move(track.x + track.width * fraction, y, { steps: 12 });
    await instructor.mouse.up();
  }
  await slide(0.55);
  await instructor.waitForFunction(() => {
    const grip = document.querySelector('.sld-grip').getBoundingClientRect();
    return Math.abs(grip.left - document.querySelector('.sld-track').getBoundingClientRect().left - 4) < 1;
  });
  assert.equal(endRequests, 0);
  await instructor.route('**/rpc/quiz_admin_end', (route) =>
    route.fulfill({ status: 400, json: { message: 'Please try again.' } }), { times: 1 });
  await slide(1);
  await instructor.getByRole('alert').filter({ hasText: 'Please try again.' }).waitFor().catch(async error => {
    console.error('End requests:', endRequests, await instructor.locator('main').innerText());
    throw error;
  });
  await slide(1);
  await instructor.getByRole('heading', { name: 'Quiz results' }).waitFor();
  assert.equal(endRequests, 2);
  await page.getByRole('heading', { name: 'Quiz submitted' }).waitFor();
  await page.getByText(/Ended by instructor/).waitFor();
  const marksDownload = instructor.waitForEvent('download');
  await control('Export marks').click();
  assert.equal((await marksDownload).suggestedFilename(), 'quiz-marks.csv');
  await instructor.close();
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
  });
  await mobile.route('**/*', (route) =>
    route.request().url().startsWith(address) ? route.continue() : route.abort(),
  );
  await mobile.routeWebSocket('**/*', (socket) => socket.close());
  const account = await rpc('verify_student_session', student);
  await mobile.addInitScript((s) => localStorage.setItem('niat_student_session_v1', JSON.stringify(s)), {
    token: student,
    student: account.student,
    expiresAt: account.expires_at,
  });
  await mobile.route('**/rest/v1/rpc/*', async (route) => {
    const name = route.request().url().split('/').pop();
    const json =
      name === 'verify_student_session'
        ? account
        : name === 'quiz_list'
          ? { now: new Date(), quizzes: [{ ...sample, id: quiz, count: 4, extra: 0 }] }
          : new Date(Date.now() + 1800000);
    return route.fulfill({ json });
  });
  await mobile.goto(address + '#quizzes');
  await mobile.getByText('Get ready').click();
  await mobile.getByText(/setup isn’t supported/).waitFor();
  assert(await mobile.getByText('Start in fullscreen').isDisabled());
  await mobile.close();
  console.log('Quiz browser checks passed.');
} catch (e) {
  process.exitCode = 1;
  console.error((await page.locator('body').innerText()).slice(0, 1000));
  throw e;
} finally {
  await browser.close();
  await server.close();
  await db.close();
}
