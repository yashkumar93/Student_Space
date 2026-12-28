import { toast } from '@/components/ui/toast';
import React, { useEffect, useRef, useState } from 'react';
import { callSessionRpc, isStudentAuthError } from '../lib/supabase';
import './PollsPage.css';

function PollComposer({ publish, busy }) {
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const choices = fields.get('choices').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (await publish({
      p_question: fields.get('question').trim(),
      p_choices: choices,
      p_minutes: Number(fields.get('minutes')),
    })) form.reset();
  }
  return <details className="poll-composer">
    <summary>Create a poll</summary>
    <form onSubmit={submit}>
      <label>Question<input name="question" required maxLength={240} /></label>
      <label>Choices (2–8, one per line)<textarea name="choices" rows={4} required maxLength={808} /></label>
      <label>Open for (minutes)<input name="minutes" type="number" defaultValue={15} min={1} max={10080} required /></label>
      <button disabled={busy}>Open poll</button>
    </form>
  </details>;
}

function Poll({ poll, now, vote, busy }) {
  const [selected, setSelected] = useState(null);
  const closed = now >= Date.parse(poll.closes_at);
  const locked = closed || poll.my_choice != null;
  return <article className="poll-card">
    <h2>{poll.question}</h2>
    <p>{closed ? 'Closed' : 'Closes'} · <time dateTime={poll.closes_at}>{new Date(poll.closes_at).toLocaleString()}</time></p>
    <form onSubmit={event => { event.preventDefault(); if (!locked && selected) vote(poll.id, selected); }}>
      <fieldset disabled={locked || busy}>
        <legend>Choose one answer</legend>
        {poll.choices.map((label, i) => <label key={i} className="poll-choice">
          <input type="radio" name={poll.id} checked={(poll.my_choice ?? selected) === i + 1}
            onChange={() => setSelected(i + 1)} />
          <span>{label}</span>
          {poll.results && <strong>{poll.results[i]} {poll.results[i] === 1 ? 'vote' : 'votes'}</strong>}
        </label>)}
      </fieldset>
      {poll.my_choice != null && <p>Your vote: {poll.choices[poll.my_choice - 1]}</p>}
      {!locked && <button disabled={!selected || busy}>Submit vote</button>}
    </form>
  </article>;
}

export default function PollsPage({ session, onExpired }) {
  const [polls, setPolls] = useState(null);
  const [revision, refresh] = useState(0);
  const [clockOffset, setClockOffset] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const expired = useRef(onExpired);
  expired.current = onExpired;

  useEffect(() => {
    let active = true;
    let timer;
    async function load() {
      const { data, error } = await callSessionRpc('read_class_polls', {}, session.token);
      if (!active) return;
      if (isStudentAuthError(error)) return expired.current();
      let delay = 10000;
      if (error) setLoadError(error.code === 'PGRST202' ? 'Polls need the database update before they can open.' : 'Could not load polls. Retrying…');
      else {
        setLoadError('');
        const serverNow = Date.parse(data.server_time);
        setClockOffset(serverNow - Date.now());
        setNow(serverNow);
        setPolls(data.polls);
        for (const poll of data.polls) {
          const remaining = Date.parse(poll.closes_at) - serverNow;
          if (remaining > 0) delay = Math.min(delay, remaining + 100);
        }
      }
      timer = setTimeout(load, delay);
    }
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [session.token, revision]);

  useEffect(() => {
    const nearest = polls?.reduce((first, poll) => {
      const deadline = Date.parse(poll.closes_at);
      return deadline > now ? Math.min(first, deadline) : first;
    }, Infinity);
    if (!Number.isFinite(nearest)) return;
    const tick = setTimeout(() => setNow(Date.now() + clockOffset), Math.max(0, nearest - Date.now() - clockOffset));
    return () => clearTimeout(tick);
  }, [clockOffset, polls, now]);

  async function submit(name, args, success) {
    if (busy) return false;
    setBusy(true);
    setMessage('');
    const { error } = await callSessionRpc(name, args, session.token);
    setBusy(false);
    if (isStudentAuthError(error)) { expired.current(); return false; }
    setMessage(error ? (error.code === 'P0001' ? error.message : 'Could not save. Check your connection and try again.') : '');
    if (!error) toast({ state: 'success', message: success });
    refresh(n => n + 1);
    return !error;
  }
  async function vote(id, choice) {
    if (await submit('vote_class_poll', { p_poll_id: id, p_choice: choice }, 'Vote recorded.')) {
      setPolls(items => items.map(poll => poll.id === id ? { ...poll, my_choice: choice } : poll));
    }
  }
  return <main className="wrap polls-page" tabIndex={-1}>
    <header className="portal-page-intro"><h1>Class polls</h1><p>Choose one answer before voting closes. Results appear after the deadline.</p></header>
    {session.student.can_manage_links === true && <PollComposer busy={busy}
      publish={args => submit('create_class_poll', args, 'Poll opened.')} />}
    <p role="status">{message}</p>
    {loadError && <p role="alert">{loadError}</p>}
    {!polls && !loadError && <p role="status">Loading polls…</p>}
    {polls?.length === 0 && <p>No polls yet.</p>}
    <div className="poll-list">{polls?.map(poll => <Poll key={poll.id} poll={poll} now={now} busy={busy} vote={vote} />)}</div>
  </main>;
}
