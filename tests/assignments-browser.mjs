import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { setup, admin, student } from './quiz-db.mjs';

const { db, rpc } = await setup();
const server = await preview({ preview: { host: '127.0.0.1', port: 3193, open: false } });
const address = server.resolvedUrls.local[0];
let browser;
try {
  await db.exec(readFileSync('supabase-assignments.sql', 'utf8'));
  browser = await chromium.launch({ channel: process.env.QUIZ_BROWSER || 'chrome', headless: true });
  async function openAs(token, hash, width) {
    const page = await browser.newPage({ viewport: { width, height: 840 } });
    page.setDefaultTimeout(15000);
    const verified = await rpc('verify_student_session', token);
    await page.addInitScript(session => localStorage.setItem('niat_student_session_v1', JSON.stringify(session)),
      { student: verified.student, token, expiresAt: verified.expires_at });
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith(address)) return route.continue();
      if (!url.includes('/rest/v1/rpc/')) return route.abort();
      const name = new URL(url).pathname.split('/').pop();
      const args = route.request().postDataJSON();
      try {
        const data = name === 'read_presentations' ? { live_id: null } :
          name === 'record_student_activity' ? new Date(Date.now() + 1800000).toISOString() :
          await rpc(name, args.p_session_token, args.p_data);
        await route.fulfill({ json: data });
      } catch (err) {
        await route.fulfill({ status: 400, json: { message: err.message, code: err.code } });
      }
    });
    await page.goto(address + hash);
    return page;
  }
  const teacher = await openAs(admin, '#instructor', 1280);
  const pupil = await openAs(student, '#html-css-assessment-select', 390);
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const file = { name: 'worksheet.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nclass example') };
  await pupil.getByText('Your instructor hasn’t published', { exact: false }).waitFor();
  await button(teacher, 'Add assessment').first().click();
  await teacher.getByLabel('Assessment title').fill('Design hand-in');
  await button(teacher, 'Add link').click();
  await teacher.getByLabel('Resource link', { exact: true }).fill('https://example.org/brief');
  await button(teacher, 'Add PDF').click();
  await teacher.getByLabel('Resource PDF').setInputFiles(file);
  await button(teacher, 'Add field').click();
  await teacher.getByLabel('Field label').last().fill('Design report');
  await teacher.getByLabel('Answer type').last().selectOption('pdf');
  assert((await teacher.getByRole('checkbox', { name: 'Required' }).last().boundingBox()).width <= 24);
  if (process.env.ASSIGNMENT_SHOTS) await teacher.screenshot({ path: join(tmpdir(), 'assignment-editor.png') });
  await button(teacher, 'Save draft').click();
  await teacher.getByText('Draft saved.').waitFor();
  await teacher.getByRole('button', { name: /Design hand-in/ }).click();
  await button(teacher, 'Publish draft').click();
  await teacher.getByText('published', { exact: true }).last().waitFor();
  for (const [title, assessment_type] of [['Layout lab', 'lab'], ['Design systems', 'theory'], ['Portfolio review', 'project']]) {
    await rpc('create_instructor_assessment', admin, { title, assessment_type, status: 'published', track: 'Frontend Development' });
  }
  await pupil.evaluate(() => window.dispatchEvent(new Event('focus')));
  const shelf = pupil.getByRole('list', { name: 'Assessment bookshelf' });
  await shelf.getByRole('button', { name: /Layout lab/ }).waitFor();
  assert.equal(await shelf.getByRole('button').count(), 4);
  assert.equal(await shelf.getByRole('button', { pressed: true }).count(), 0);
  const sounds = pupil.getByRole('button', { name: 'Mute interface sounds' }).last();
  await sounds.click();
  assert.equal(await sounds.getAttribute('aria-pressed'), 'true');
  await sounds.click();
  for (const width of [1280, 320, 390]) {
    await pupil.setViewportSize({ width, height: 840 });
    assert(await pupil.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 1280 && process.env.ASSIGNMENT_SHOTS) {
      const stage = pupil.locator('.assessment-stage');
      await stage.screenshot({ path: join(tmpdir(), 'assessment-shelf-desktop.png') });
      const book = shelf.getByRole('button', { name: /Layout lab/ });
      await book.press('Enter');
      await pupil.waitForTimeout(700);
      await stage.screenshot({ path: join(tmpdir(), 'assessment-shelf-desktop-open.png') });
      await book.press('Escape');
    }
  }
  const labBook = shelf.getByRole('button', { name: /Layout lab/ });
  await labBook.press('Enter');
  assert.equal(await labBook.getAttribute('aria-pressed'), 'true');
  await pupil.getByRole('heading', { name: 'Layout lab' }).waitFor();
  if (process.env.ASSIGNMENT_SHOTS) {
    await pupil.waitForTimeout(700);
    await pupil.locator('.assessment-stage').screenshot({ path: join(tmpdir(), 'assessment-bookshelf-open.png') });
  }
  await button(pupil, 'All assessments').click();
  assert(await labBook.evaluate(book => document.activeElement === book));
  if (process.env.ASSIGNMENT_SHOTS) {
    await pupil.waitForTimeout(700);
    await pupil.locator('.assessment-stage').screenshot({ path: join(tmpdir(), 'assessment-bookshelf.png') });
  }
  await pupil.getByRole('button', { name: /Design hand-in/ }).click();
  await pupil.getByRole('link', { name: 'https://example.org/brief' }).waitFor();
  async function verifyDownload(page, name, bytes) {
    const download = page.waitForEvent('download');
    await button(page, name).click();
    assert.deepEqual(readFileSync(await (await download).path()), bytes);
  }
  await verifyDownload(pupil, file.name, file.buffer);
  await pupil.getByLabel('Submission link (required)').fill('https://example.org/student');
  const response = { ...file, name: 'student-report.pdf', buffer: Buffer.from('%PDF-1.4\nstudent response') };
  await pupil.getByLabel('Design report (required)').setInputFiles(response);
  const submitBounds = await button(pupil, 'Submit assignment').boundingBox();
  const chatBounds = await button(pupil, 'Study chat').boundingBox();
  assert(chatBounds.y >= submitBounds.y + submitBounds.height);
  if (process.env.ASSIGNMENT_SHOTS) await pupil.screenshot({ path: join(tmpdir(), 'assignment-student.png'), fullPage: true });
  const field = pupil.locator('.assignment-submit-field');
  await field.scrollIntoViewIfNeeded();
  const box = await field.boundingBox();
  const homeX = box.x + box.width / 2;
  const homeY = box.y + box.height / 2;
  const mover = field.locator('.dodge-field__mover');
  for (let attempt = 1; attempt <= 5; attempt++) {
    await pupil.mouse.move(homeX, homeY - 145);
    await field.locator('[data-fled="false"]').waitFor();
    await pupil.mouse.move(homeX + 4, homeY);
    if (attempt < 5) {
      await field.locator('[data-fled="true"]').waitFor();
      await pupil.waitForFunction(() => {
        const node = document.querySelector('.assignment-submit-field .dodge-field__mover');
        return Math.abs(new DOMMatrix(getComputedStyle(node).transform).m41) > 3;
      });
    }
  }
  await field.locator('[data-relented="true"]').waitFor();
  await pupil.mouse.move(homeX, homeY - 145);
  await pupil.mouse.move(homeX, homeY);
  await pupil.waitForFunction(() => {
    const node = document.querySelector('.assignment-submit-field .dodge-field__mover');
    return Math.abs(new DOMMatrix(getComputedStyle(node).transform).m41) < 0.5;
  });
  assert.equal(await mover.getAttribute('data-fled'), 'false');
  await button(pupil, 'Submit assignment').click();
  await pupil.getByText('Submitted on', { exact: false }).waitFor();
  assert(await pupil.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await pupil.reload();
  await pupil.getByRole('button', { name: /Design hand-in Submitted/ }).click();
  await verifyDownload(pupil, response.name, response.buffer);
  await teacher.getByRole('button', { name: /Design hand-in/ }).click();
  await teacher.getByText(/Maya Shah · NIAT-042/).waitFor();
  await verifyDownload(teacher, response.name, response.buffer);
  console.log('Passed instructor draft and publish, student mobile view, upload, persisted receipt and instructor download.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
  await db.close();
}
