import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { startPortal } from './next-server.mjs';

// Supply a spoken WAV and a word or phrase it contains.
const [, , wav, expected] = process.argv;
assert(wav && expected, 'Usage: node tests/dictation-browser.mjs recording.wav expected-word');
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'fixture-key';
const server = await startPortal(3398);
let browser;
try {
  browser = await chromium.launch({channel:'chrome', args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve(wav),
  ]});
  const page = await browser.newPage();
  page.on('pageerror', error => console.warn(error.message));
  const student = {id:2, username:'Voice tester'};
  const expiresAt = new Date(Date.now()+1800000).toISOString();
  await page.addInitScript(s => localStorage.setItem('niat_student_session_v1',JSON.stringify(s)),
    {student, expiresAt, token:'a'.repeat(64)});
  await page.route('**/rest/v1/rpc/**', route => {
    const method = route.request().url().split('/').pop();
    return route.fulfill({json:method === 'verify_student_session' ? {valid:true,student,expires_at:expiresAt}
      : method === 'read_chat_thread' ? {messages:[],presence:[]} : method === 'read_presentations' ? {live_id:null}
      : method === 'record_student_activity' ? expiresAt : null});
  });
  for (const room of [true,false]) {
    await page.goto(server.address+(room?'#student-chat':'#profile'));
    if (!room) await page.getByRole('button',{name:'Study chat'}).click();
    const draft = room ? page.locator('.room-page textarea') : page.getByLabel('Your question');
    await draft.fill('Draft');
    await page.getByRole('button',{name:'Speak to type'}).click();
    const stop = page.getByRole('button',{name:'Stop recording and transcribe'});
    await stop.waitFor();
    await page.waitForTimeout(6500);
    await stop.click();
    await page.getByRole('button',{name:'Speak to type'}).waitFor({timeout:125000});
    assert((await draft.inputValue()).toLowerCase().includes(expected.toLowerCase()), await page.locator('body').innerText());
    assert((await draft.inputValue()).startsWith('Draft '));
    console.log(room?'Student chat':'Study assistant', await draft.inputValue());
  }
} finally {
  await browser?.close();
  await server.close();
}
