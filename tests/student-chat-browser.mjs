import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { setup, admin, student } from './quiz-db.mjs';

const { db, rpc } = await setup();
const server = await preview({ preview: { host: '127.0.0.1', port: 3297, open: false } });
const address = server.resolvedUrls.local[0];
const errors = [];
let browser;
try {
  await db.exec(readFileSync('supabase-student-chat.sql', 'utf8'));
  browser = await chromium.launch({ channel: process.env.QUIZ_BROWSER || 'chrome', headless: true });
  async function openAs(token, hash, width) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, hasTouch: width < 600, isMobile: width < 600 });
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(15000);
    const verified = await rpc('verify_student_session', token);
    await page.addInitScript(session => localStorage.setItem('niat_student_session_v1', JSON.stringify(session)),
      { student: verified.student, token, expiresAt: verified.expires_at });
    await page.routeWebSocket('**/*', socket => socket.close());
    let failNext = true;
    await page.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith(address)) return route.continue();
      if (!url.includes('/rest/v1/rpc/')) return route.abort();
      const name = new URL(url).pathname.split('/').pop();
      const args = route.request().postDataJSON();
      if (name === 'send_chat_message' && failNext) {
        failNext = false;
        return route.fulfill({ status: 503, json: { message: 'Offline' } });
      }
      try {
        if (name === 'pin_student_chat' || name === 'delete_student_chat') {
          const pin = name === 'pin_student_chat';
          await db.query('select public.' + name + '($1,$2' + (pin ? ',$3' : '') + ')',
            pin ? [token,args.p_id,args.p_pinned] : [token,args.p_id]);
          return route.fulfill({ json: null });
        }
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
  const teacher = await openAs(admin, '#student-chat', 1280);
  const pupil = await openAs(student, '#student-chat', 390);
  const field = pupil.locator('.room-page textarea');
  assert.equal(await pupil.getByRole('button', { name: 'Attach files' }).count(), 0);
  assert.equal(await pupil.locator('.room-page input[type=file]').count(), 0);
  await field.fill('Here is the outline.');
  await teacher.getByText(/is typing/).first().waitFor({state:'attached'});
  await field.press('Shift+Enter');
  await field.pressSequentially('First draft');
  await field.press('Enter');
  await pupil.getByRole('button', { name: 'Retry', exact: true }).click();
  await teacher.getByText(/Here is the outline/).first().waitFor();
  await teacher.bringToFront();
  await pupil.getByText('Read', { exact: true }).first().waitFor();
  await teacher.getByRole('button', {name:'Add reaction'}).first().focus();
  await teacher.keyboard.press('Enter');
  await teacher.keyboard.press('ArrowRight');
  await teacher.keyboard.press('Enter');
  await pupil.locator('[aria-pressed=false]').filter({hasText:String.fromCodePoint(0x2764)}).first().waitFor();
  await teacher.getByRole('button', {name:'Pin message',exact:true}).click();
  await pupil.getByText(/Pinned \(1\)/).first().waitFor();
  assert.equal(await pupil.getByRole('button', {name:'Unpin message'}).count(),0);
  const log = pupil.getByRole('log');
  assert.equal(await log.locator('li[data-mine]').count(),1);
  for (const page of [teacher,pupil]) {
    const layout = await page.locator('.room-page').evaluate(el => ({
      width: el.clientWidth, scroll: el.scrollWidth,
      composer: el.querySelector('textarea').getBoundingClientRect().bottom,
    }));
    assert.equal(layout.width, layout.scroll);
    assert(layout.composer <= page.viewportSize().height);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  await field.fill('Ok');
  await field.press('Enter');
  const shortRow = pupil.getByRole('log').getByText('Ok', { exact: true }).locator('xpath=ancestor::li[1]');
  await shortRow.getByRole('button', { name: 'Add reaction' }).click();
  const menu = shortRow.locator('[data-emoji-index]').first().locator('..');
  await menu.waitFor();
  await pupil.waitForTimeout(350);
  const bounds = await menu.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= pupil.viewportSize().width, JSON.stringify(bounds));
  await pupil.keyboard.press('Escape');
  await menu.waitFor({state:'detached'});
  await pupil.getByRole('button', {name:/Delete message/}).last().waitFor();
  teacher.on('dialog', d=>d.accept());
  await teacher.getByRole('button',{name:/Delete message/}).first().click();
  await pupil.getByText(/Here is the outline/).first().waitFor({state:'detached'});
  assert.deepEqual(errors, []);
  console.log('Student chat passed.');

} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
  await db.close();
}
