import { toast } from '@/components/ui/toast';
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, FileText } from 'lucide-react';
import Navbar from './Navbar';
import AssignmentMaterials from './AssignmentMaterials';
import { assignmentRpc, encodePdf, validateFileTotal } from '../lib/assignments';
import './Assignments.css';

const DodgeField = lazy(() => import('./DodgeField'));
const AssessmentBookshelf = lazy(() => import('./AssessmentBookshelf'));

function AssignmentDetail({ brief, token, onBack, onSubmitted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resources = [...(brief.resource_url ? [{ kind: 'link', url: brief.resource_url }] : []), ...brief.resources];
  const closed = brief.due_at && Date.parse(brief.due_at) <= Date.now();
  async function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const inputs = brief.fields.map((field, i) => data.get(String(i)));
      validateFileTotal(inputs.filter(item => item instanceof File));
      const answers = await Promise.all(inputs.map((item, i) => {
        if (brief.fields[i].kind === 'pdf') return item?.name ? encodePdf(item) : null;
        const text = String(item ?? '').trim();
        if (brief.fields[i].kind === 'text') return text ? { text } : null;
        return text ? { url: text } : null;
      }));
      if (!answers.some(Boolean)) throw new Error('Add at least one link or PDF before submitting.');
      const receipt = await assignmentRpc('submit_assignment_form', token, { id: brief.id, answers });
      toast({ state: 'success', message: 'Work submitted.' });
      onSubmitted(receipt);
    } catch (err) {
      setError(err.message || 'Your work could not be submitted. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return <article className="assignment-detail instructor-panel">
    <button type="button" className="instructor-text-button" onClick={onBack}><ArrowLeft size={16} /> All assessments</button>
    <header><h2>{brief.title}</h2><p>{brief.points} points · {brief.due_at ? 'Due ' + new Date(brief.due_at).toLocaleString() : 'No deadline'}</p></header>
    {brief.description && <p className="assignment-prose">{brief.description}</p>}
    {brief.instructions && <section><h3>Instructions</h3><p className="assignment-prose">{brief.instructions}</p></section>}
    {resources.length > 0 && <section><h3>Resources</h3><AssignmentMaterials token={token} items={resources} /></section>}
    <section className="assignment-response">
      <h3>Your submission</h3>
      {brief.submission ? <>
        <p role="status">Submitted on {new Date(brief.submission.submitted_at).toLocaleString()}</p>
        <AssignmentMaterials token={token} items={brief.submission.answers} fields={brief.fields} />
      </> : closed ? <p>The submission deadline has passed.</p> :
        <form onSubmit={submit} className="instructor-form"><fieldset className="assignment-controls" disabled={busy}>
          {brief.fields.map((field, i) => <label key={i}>{field.label}{field.required ? ' (required)' : ' (optional)'}
            {field.kind === 'pdf' ? <input name={String(i)} type="file" required={field.required} accept=".pdf,application/pdf" />
              : field.kind === 'text' ? <textarea name={String(i)} required={field.required} rows={4} maxLength={10000} />
                : <input name={String(i)} type="url" required={field.required} pattern="https?://.+" placeholder="https://" />}
          </label>)}
          {brief.fields.some(f => f.kind === 'pdf') && <small>Up to 5 MB per PDF and 10 MB total.</small>}
          {error && <p role="alert">{error}</p>}
          <Suspense fallback={<button disabled>Loading submission control…</button>}>
          <DodgeField patience={5} disabled={busy} fieldHeight={112} axis="x" className="assignment-submit-field">
            <button className="instructor-primary-action" type="submit">{busy ? 'Submitting…' : 'Submit assignment'}</button>
          </DodgeField>
          </Suspense>
        </fieldset></form>}
    </section>
  </article>;
}

export default function TrackAssessmentPage({
  track, token, studentName, onBackToLanding, onOpenCoverPageBuilder, onOpenClipboard, theme, onToggleTheme,
  canManageLinks, onOpenInstructor,
}) {
  const trackLabel = track === 'genai' ? 'LLM Applications' : 'Frontend Development';
  const [briefs, setBriefs] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const rows = await assignmentRpc('read_assignment_forms', token, { track: trackLabel });
        if (active) { setBriefs(rows); setError(''); }
      } catch (err) {
        if (active) setError(err.message || 'The assessments could not be loaded.');
      } finally {
        pending = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [trackLabel, token, retry]);
  const brief = briefs?.find(item => item.id === selected);
  function closeBook() {
    document.getElementById('assessment-book-' + selected)?.focus();
    setSelected(null);
  }
  return <>
    <Navbar onBackToHome={onBackToLanding} studentName={studentName} theme={theme} onToggleTheme={onToggleTheme}
      onOpenClipboard={onOpenClipboard} canManageLinks={canManageLinks} onOpenInstructor={onOpenInstructor} />
    <main className="wrap portal-track" tabIndex={-1}>
      <header className="portal-page-intro motion-reveal"><h1>{trackLabel}</h1>
        <p>Open an assessment to read the brief and submit your work.</p></header>
      {error && <div role="alert" className="instructor-alert">{error} <button type="button" onClick={() => setRetry(n => n + 1)}>Try again</button></div>}
      {!briefs && !error && <p role="status">Loading assessments…</p>}
      {briefs?.length === 0 && <p className="instructor-panel">Your instructor hasn’t published an assessment for this course yet.</p>}
      {briefs?.length > 0 && <Suspense fallback={<p role="status">Loading assessments…</p>}>
        <AssessmentBookshelf briefs={briefs} selected={brief?.id} onSelect={setSelected} />
      </Suspense>}
      {brief && <AssignmentDetail key={brief.id} brief={brief} token={token} onBack={closeBook}
        onSubmitted={submission => setBriefs(rows => rows.map(item => item.id === brief.id ? { ...item, submission } : item))} />}
      <button type="button" className="portal-inline-action" onClick={onOpenCoverPageBuilder}><FileText size={18} /> Cover Page Builder <ArrowRight size={16} /></button>
    </main>
  </>;
}
