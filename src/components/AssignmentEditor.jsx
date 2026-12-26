import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { assignmentRpc, encodePdf, validateFileTotal } from '../lib/assignments';

function row(kind, label = '') {
  return { key: crypto.randomUUID(), kind, label, required: true };
}

function removeButton(label, onClick) {
  return <button type="button" className="instructor-close" aria-label={label} onClick={onClick}><X size={16} /></button>;
}

export default function AssignmentEditor({ token, onClose, onSaved }) {
  const dialog = useRef(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const [fields, setFields] = useState(() => [row('link', 'Submission link')]);
  const [resources, setResources] = useState([]);
  const [status, setStatus] = useState('draft');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const element = dialog.current;
    element.showModal();
    return () => {
      mounted.current = false;
      element.close();
    };
  }, []);

  function update(setRows, key, changes) {
    setRows(rows => rows.map(item => item.key === key ? { ...item, ...changes } : item));
  }

  async function save(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      validateFileTotal(resources.map(item => item.file));
      await assignmentRpc('create_assignment_form', token, {
        ...form, status, request_id: requestId,
        due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
        fields: fields.map(({ label, kind, required }) => ({ label, kind, required })),
        resources: await Promise.all(resources.map(item => item.kind === 'pdf' ? encodePdf(item.file) : { kind: 'link', url: String(item.url ?? '').trim() })),
      });
      onSaved(status === 'published' ? 'Assessment published.' : 'Draft saved.');
    } catch (err) {
      if (mounted.current) setError(err.message || 'The assessment could not be saved.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return <dialog ref={dialog} className="instructor-modal assignment-dialog" aria-labelledby="assignment-editor-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="instructor-modal-heading"><h2 id="assignment-editor-title">Add assessment</h2>
      <button type="button" className="instructor-close" aria-label="Close" onClick={onClose} disabled={busy}><X size={18} /></button>
    </div>
    <form onSubmit={save} className="instructor-form">
      <fieldset className="assignment-controls" disabled={busy}>
        <label>Assessment title<input name="title" required maxLength={160} autoFocus /></label>
        <div className="instructor-form-row">
          <label>Course track<select name="track"><option>Frontend Development</option><option>LLM Applications</option><option>General</option></select></label>
          <label>Type<select name="assessment_type"><option value="theory">Theory</option><option value="lab">Lab</option><option value="project">Project</option><option value="quiz">Quiz</option></select></label>
        </div>
        <div className="instructor-form-row">
          <label>Due date<input name="due_at" type="datetime-local" /></label>
          <label>Maximum points<input name="points" type="number" min="1" max="1000" defaultValue="100" required /></label>
        </div>
        <label>Short description<textarea name="description" rows={2} /></label>
        <label>Instructions<textarea name="instructions" rows={3} /></label>
        <fieldset className="assignment-group"><legend>Resources for students</legend>
          {resources.map((item, i) => <div className="assignment-editor-row" key={item.key}>
            {item.kind === 'pdf' ? <label>Resource PDF<input type="file" accept=".pdf,application/pdf" required onChange={e => update(setResources, item.key, { file: e.target.files[0] })} /></label>
              : <label>Resource link<input type="url" placeholder="https://" pattern="https?://.+" required onChange={e => update(setResources, item.key, { url: e.target.value })} /></label>}
            {removeButton('Remove resource ' + (i + 1), () => setResources(items => items.filter(r => r.key !== item.key)))}
          </div>)}
          <div className="assignment-actions">{['link','pdf'].map(kind =>
            <button type="button" key={kind} className="instructor-soft-action" disabled={resources.length >= 12}
              onClick={() => setResources(items => [...items, row(kind)])}><Plus size={14} />Add {kind === 'pdf' ? 'PDF' : 'link'}</button>)}</div>
          {resources.some(item => item.kind === 'pdf') && <small>Up to 5 MB per PDF and 10 MB total.</small>}
        </fieldset>
        <fieldset className="assignment-group"><legend>Student submission fields</legend>
          {fields.map((field, i) => <div key={field.key} className="assignment-question">
            <div className="assignment-editor-row">
              <label>Field label<input required maxLength={120} value={field.label} onChange={e => update(setFields, field.key, { label: e.target.value })} /></label>
              <label>Answer type<select value={field.kind} onChange={e => update(setFields, field.key, { kind: e.target.value })}><option value="link">Link</option><option value="pdf">PDF upload</option><option value="text">Text format</option></select></label>
              {fields.length > 1 && removeButton('Remove field ' + (i + 1), () => setFields(items => items.filter(r => r.key !== field.key)))}
            </div>
            <label className="assignment-check"><input type="checkbox" checked={field.required} onChange={e => update(setFields, field.key, { required: e.target.checked })} />Required</label>
          </div>)}
          <button type="button" className="instructor-soft-action" disabled={fields.length >= 12} onClick={() => setFields(items => [...items, row('link')])}><Plus size={14} />Add field</button>
        </fieldset>
        <label>Visibility<select value={status} onChange={e => setStatus(e.target.value)}><option value="published">Publish to students</option><option value="draft">Save as draft</option></select></label>
        {error && <p role="alert">{error}</p>}
        <div className="instructor-form-actions"><button type="button" className="instructor-cancel" onClick={onClose}>Cancel</button>
          <button type="submit" className="instructor-primary-action">{busy ? 'Saving…' : status === 'published' ? 'Publish assessment' : 'Save draft'}</button></div>
      </fieldset>
    </form>
  </dialog>;
}
