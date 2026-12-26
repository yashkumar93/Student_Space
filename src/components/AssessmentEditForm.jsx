import React, { useEffect, useState } from 'react';
import { assignmentRpc } from '../lib/assignments';

function toLocalDateTimeInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function AssessmentEditForm({ brief, token, onClose, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  async function save(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      await assignmentRpc('update_assignment_form', token, {
        id: brief.id,
        ...form,
        points: Number(form.points),
        due_at: form.due_at ? new Date(form.due_at).toISOString() : '',
      });
      onSaved();
    } catch (err) {
      setError(err.message || 'The assessment could not be updated.');
      setBusy(false);
    }
  }

  return (
    <div
      className="instructor-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <section className="instructor-modal" role="dialog" aria-modal="true" aria-labelledby="edit-assessment-title">
        <div className="instructor-modal-heading">
          <h2 id="edit-assessment-title">Edit assessment</h2>
          <button type="button" className="instructor-close" aria-label="Close" disabled={busy} onClick={onClose}>
            ×
          </button>
        </div>
        <form className="instructor-form" onSubmit={save}>
          <fieldset className="assignment-controls" disabled={busy}>
            <label>
              Assessment title
              <input name="title" defaultValue={brief.title} required maxLength={160} />
            </label>
            <div className="instructor-form-row">
              <label>
                Course track
                <select name="track" defaultValue={brief.track}>
                  <option>Frontend Development</option>
                  <option>LLM Applications</option>
                  <option>General</option>
                </select>
              </label>
              <label>
                Type
                <select name="assessment_type" defaultValue={brief.assessment_type}>
                  <option value="theory">Theory</option>
                  <option value="lab">Lab</option>
                  <option value="project">Project</option>
                  <option value="quiz">Quiz</option>
                </select>
              </label>
            </div>
            <div className="instructor-form-row">
              <label>
                Due date
                <input name="due_at" type="datetime-local" defaultValue={toLocalDateTimeInput(brief.due_at)} />
              </label>
              <label>
                Maximum points
                <input name="points" type="number" min="1" max="1000" defaultValue={brief.points} required />
              </label>
            </div>
            <label>
              Short description
              <textarea name="description" rows="3" defaultValue={brief.description} />
            </label>
            <label>
              Instructions
              <textarea name="instructions" rows="5" defaultValue={brief.instructions} />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="instructor-form-actions">
              <button type="button" className="instructor-cancel" onClick={onClose}>Cancel</button>
              <button type="submit" className="instructor-primary-action">
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </fieldset>
        </form>
      </section>
    </div>
  );
}
