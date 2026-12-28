import { toast } from '@/components/ui/toast';
import React, { useEffect, useState } from 'react';
import AssignmentMaterials from './AssignmentMaterials';
import { assignmentRpc } from '../lib/assignments';

export default function AssignmentReview({ brief, token, onPublished }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (brief.status === 'draft') return;
    let active = true;
    assignmentRpc('read_assignment_submissions', token, { id: brief.id })
      .then(data => { if (active) { setRows(data); setError(''); } })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [brief.id, brief.status, token, refresh]);
  async function publish() {
    setBusy(true);
    setError('');
    try {
      await assignmentRpc('publish_assignment_form', token, { id: brief.id });
      toast({ state: 'success', message: 'Assessment published.' });
      onPublished();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const materials = [...(brief.resources || [])];
  if (brief.resource_url) materials.unshift({ kind: 'link', url: brief.resource_url });
  return <div className="assignment-review">
    {brief.description && <p className="assignment-prose">{brief.description}</p>}
    {brief.instructions && <p className="assignment-prose">{brief.instructions}</p>}
    {materials.length > 0 && <><h3>Resources</h3><AssignmentMaterials token={token} items={materials} /></>}
    {brief.status === 'draft' ? <>
      <h3>Student submission fields</h3>
      <ul>{brief.fields?.map((f,i) => <li key={i}>{f.label} · {f.kind === 'pdf' ? 'PDF' : f.kind === 'text' ? 'Text' : 'Link'} · {f.required ? 'Required' : 'Optional'}</li>)}</ul>
      <button type="button" disabled={busy} className="instructor-primary-action" onClick={publish}>{busy ? 'Publishing…' : 'Publish draft'}</button>
    </> : <>
      <div className="assignment-actions"><h3>Student submissions{rows && ' (' + rows.length + ')'}</h3>
        <button type="button" className="instructor-text-button" onClick={() => setRefresh(n => n + 1)}>Refresh submissions</button></div>
      {!rows && !error && <p role="status">Loading submissions…</p>}
      {rows?.length === 0 && <p>No submissions yet.</p>}
      {rows?.map(r => <article key={r.student_id}><strong>{r.username}{r.roll_number && ' · ' + r.roll_number}</strong>
        <p>Submitted {new Date(r.submitted_at).toLocaleString()}</p>
        <AssignmentMaterials items={r.answers} fields={brief.fields} token={token} /></article>)}
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
