import { toast } from '@/components/ui/toast';
import React, { useEffect, useRef, useState } from 'react';
import { callSessionRpc } from '../lib/supabase';
import './PresentationsPage.css';

const marks = [1, 2, 3, 4, 5];
const averageLabel = event => event.average == null ? 'No marks submitted' : `${event.average} / 5`;
const personLabel = person => [person.name, person.roll].filter(Boolean).join(' · ');

function exportResults(events) {
  const rows = [['Class', 'Closed at (UTC)', 'Presenter', 'Title', 'Average / 5', 'Marks'],
    ...events.map(e => ['Shared class', new Date(e.closed_at).toISOString(), e.presenter, e.title, e.average ?? '', e.submitted])];
  function cell(value) {
    const raw = String(value);
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'presentation-results.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DraftForm({ event, roster, save, cancel, busy }) {
  const [presenter, setPresenter] = useState(String(event?.presenter_id ?? ''));
  const [title, setTitle] = useState(event?.title ?? '');
  return <form className="presentation-editor" onSubmit={async e => {
    e.preventDefault();
    if (await save({ p_presenter: Number(presenter), p_title: title.trim() })) cancel();
  }}>
    <h2>{event ? 'Edit draft' : 'Create event'}</h2>
    <label>Class<select><option>Shared class</option></select></label>
    <label>Presenter<select required value={presenter} onChange={e => setPresenter(e.target.value)}>
      <option value="">{roster.length ? 'Choose a student' : 'No eligible students'}</option>
      {roster.map(p => <option key={p.id} value={p.id}>{personLabel(p)}</option>)}
    </select></label>
    <label>Presentation title<input value={title} onChange={e => setTitle(e.target.value)} maxLength={150} required /></label>
    <div className="presentation-actions"><button disabled={busy || !title.trim() || !presenter}>Save draft</button>
      <button type="button" onClick={cancel}>Cancel</button></div>
  </form>;
}

function RatingPanel({ event, session, instructor, busy, rate, close }) {
  const [selection, select] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const panel = useRef(null);
  useEffect(() => {
    function changed() { setExpanded(Boolean(document.fullscreenElement)); }
    function key(e) { if (e.key === 'Escape') setExpanded(false); }
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('fullscreenchange', changed); window.removeEventListener('keydown', key); };
  }, []);
  async function fullscreen() {
    if (expanded) {
      setExpanded(false);
      if (document.fullscreenElement) await document.exitFullscreen();
    } else {
      setExpanded(true);
      try { await panel.current.requestFullscreen(); } catch { /* The expanded panel also works in mobile browsers. */ }
    }
  }
  const score = selection ?? event.mine;
  return <section ref={panel} className="presentation-live" data-expanded={expanded}>
    <p>Live rating · {event.presenter}</p><h2>{event.title}</h2>
    {instructor ? <>
      <div className="presentation-actions">
        <button onClick={() => setHidden(!hidden)}>{hidden ? 'Show graph' : 'Hide graph'}</button>
        <button onClick={fullscreen}>{expanded ? 'Exit full screen' : 'Full screen'}</button>
        <button disabled={busy} onClick={close}>Close rating</button>
      </div>
      {!hidden && <>
        <p><strong>{averageLabel(event)}</strong> · {event.submitted} / {event.eligible} submitted</p>
        <ol className="rating-graph" aria-label="Number of ratings by mark">
          {event.bars.map((count,i) => <li key={i} aria-label={`Mark ${i+1}: ${count} votes`}>
            <strong>{count}</strong><div><i style={{transform: `scaleY(${count / Math.max(1,...event.bars)})`}} /></div>
            <span>{i+1} / 5</span></li>)}
        </ol>
      </>}
    </> : String(session.student.id) === String(event.presenter_id) ? <p>You are presenting</p> :
      <form onSubmit={async e => { e.preventDefault(); if (await rate(score)) select(null); }}>
        <fieldset disabled={busy}><legend>Your anonymous mark</legend>
          <div className="mark-options">{marks.map(mark => <label key={mark}>
            <input type="radio" name="peer-mark" value={mark} checked={score === mark} onChange={() => select(mark)} />
            <span>{mark}</span></label>)}</div>
        </fieldset>
        {event.mine != null && <p>Saved mark: {event.mine} / 5</p>}
        <button disabled={busy || score == null || score === event.mine}>{event.mine == null ? 'Submit mark' : 'Update mark'}</button>
      </form>}
  </section>;
}

export default function PresentationsPage({ session, snapshot, error, refresh }) {
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function act(rpc, args, confirmation) {
    if (busy) return false;
    setBusy(true);
    const result = await callSessionRpc(rpc, args, session.token);
    setBusy(false);
    setNotice(result.error ? (result.error.code === 'P0001' ? result.error.message : 'Could not save. Please try again.') : '');
    if (!result.error) toast({ state: 'success', message: confirmation });
    refresh();
    return !result.error;
  }
  const manage = (action, id, message, args = {}) => act('manage_presentation', { p_action: action, p_id: id, ...args }, message);
  const events = snapshot?.events ?? [];
  const live = events.find(e => e.status === 'live');
  const closed = events.filter(e => e.status === 'closed');
  const drafts = events.filter(e => e.status === 'draft');
  return <main className="wrap presentation-page" tabIndex={-1}>
    <header className="portal-page-intro"><h1>Presentations</h1><p>Shared class · Anonymous peer ratings</p></header>
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {!snapshot && !error && <p role="status">Loading presentations…</p>}
    <p role="status">{notice}</p>
    {live && <RatingPanel key={live.id} event={live} session={session} instructor={snapshot.instructor} busy={busy}
      rate={score => act('rate_presentation', { p_id: live.id, p_score: score }, 'Mark saved.')}
      close={() => manage('close',live.id,'Rating closed.')} />}
    {snapshot && !live && <p>No presentation is live.</p>}
    {snapshot?.instructor && <section className="presentation-section">
      <header><h2>Draft events</h2><button onClick={() => setEditor('new')}>Create event</button></header>
      {editor && <DraftForm key={editor} event={events.find(e => e.id === editor)} roster={snapshot.roster}
        busy={busy} cancel={() => setEditor(null)} save={args => manage(editor === 'new' ? 'create' : 'edit',
          editor === 'new' ? null : editor,'Draft saved.',args)} />}
      {drafts.map(e => <article key={e.id}><p>{e.presenter}</p><h3>{e.title}</h3><div className="presentation-actions">
        <button disabled={busy || !!live} onClick={() => manage('start',e.id,'Rating started.')}>Start rating</button>
        <button onClick={() => setEditor(e.id)}>Edit</button>
        <button disabled={busy} onClick={() => { if (window.confirm('Delete this draft presentation?')) {
          if (editor === e.id) setEditor(null);
          manage('delete',e.id,'Draft deleted.');
        } }}>Delete draft</button></div></article>)}
    </section>}
    {snapshot && <section className="presentation-section"><header><h2>Results</h2>
      {snapshot.instructor && closed.length > 0 && <button onClick={() => exportResults(closed)}>Export CSV</button>}</header>
      {!closed.length && <p>Results appear when rating closes.</p>}
      {closed.map(e => <article key={e.id}><p>{new Date(e.closed_at).toLocaleString()} · {e.presenter}</p>
        <h3>{e.title}</h3><strong>{averageLabel(e)}</strong>{e.submitted > 0 && <span> · {e.submitted} submitted</span>}</article>)}
    </section>}
  </main>;
}
