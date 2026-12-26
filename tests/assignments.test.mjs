import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setup, admin, student, other } from './quiz-db.mjs';

test('assignment publishing, private PDFs, receipts and existing briefs', async () => {
  const { db, rpc } = await setup();
  try {
    const legacy = await rpc('create_instructor_assessment', admin, {
      title: 'Existing brief', status: 'published', resource_url: 'https://example.org/legacy',
    });
    const migration = readFileSync('supabase-assignments.sql', 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const link = { kind: 'link', url: 'https://example.org/portfolio' };
    const file = { kind: 'pdf', name: 'report.pdf', content: Buffer.from('%PDF-1.7\nfixture').toString('base64') };
    const payload = {
      request_id: randomUUID(), title: 'Portfolio', track: 'General', status: 'draft',
      fields: [{ label: 'Portfolio', kind: 'link', required: true }, { label: 'Notes', kind: 'text', required: true }, { label: 'Report', kind: 'pdf', required: true }],
      resources: [link, file],
    };
    const list = (token, track = 'Frontend Development') => rpc('read_assignment_forms', token, { track });
    const pdf = (token, id) => rpc('read_assignment_pdf', token, { id });
    await assert.rejects(rpc('create_assignment_form', student, payload));
    const id = await rpc('create_assignment_form', admin, payload);
    assert.equal(await rpc('create_assignment_form', admin, payload), id);
    const old = await list(student);
    assert.deepEqual(old.map(brief => brief.id), [legacy.id]);
    assert.equal(old[0].fields.length, 2);
    assert.equal(old[0].resource_url, legacy.resource_url);
    const draft = (await rpc('get_instructor_dashboard', admin)).assessments.find(item => item.id === id);
    await assert.rejects(pdf(student, draft.resources[1].id), /unavailable/);
    await assert.rejects(rpc('publish_assignment_form', student, { id }));
    await rpc('publish_assignment_form', admin, { id });
    assert.deepEqual((await list(student, 'LLM Applications')).map(item => item.id), [id]);
    assert.equal((await pdf(other, draft.resources[1].id)).content, file.content);
    const submit = answers => rpc('submit_assignment_form', student, { id, answers });
    await assert.rejects(submit([null, { text: 'Notes' }, file]), /required/);
    await assert.rejects(submit([{ url: 'file:///some-file' }, { text: 'Notes' }, file]), /http/);
    await assert.rejects(submit([link, { text: 'Notes' }, { ...file, content: 'bm90IGEgcGRm' }]), /valid PDF/);
    const receipt = await submit([link, { text: 'A short project note' }, file]);
    assert.equal(receipt.answers[1].text, 'A short project note');
    assert.deepEqual(await submit([link, { text: 'A short project note' }, file]), receipt);
    assert.deepEqual((await list(student)).find(item => item.id === id).submission, receipt);
    assert.equal((await list(other)).find(item => item.id === id).submission, null);
    const uploaded = receipt.answers[2].id;
    assert.equal((await pdf(student, uploaded)).content, file.content);
    assert.equal((await pdf(admin, uploaded)).content, file.content);
    await assert.rejects(pdf(other, uploaded), /unavailable/);
    await assert.rejects(rpc('read_assignment_submissions', other, { id }));
    const reviews = await rpc('read_assignment_submissions', admin, { id });
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].username, 'Maya Shah');
    await db.query("update private.assessments set due_at=now()-interval '1 hour' where id=$1", [id]);
    await assert.rejects(rpc('submit_assignment_form', other, { id, answers: [link, { text: 'Late' }, file] }), /deadline/);
    assert.deepEqual(await submit([link, { text: 'A short project note' }, file]), receipt);
  } finally {
    await db.close();
  }
});
