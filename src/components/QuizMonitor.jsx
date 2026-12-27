import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDate, quizEventLabel, quizRpc } from '../lib/quiz';
import { SlideToConfirm } from './SlideToConfirm';

function status(s) {
  if (s.locked) return 'Locked by instructor';
  return s.reason || (!s.attempt ? 'Not started' : s.offline ? 'Connection lost' : 'In progress');
}
const latestViolation = (s) => s.latest_violation || (s.violations && s.events?.find((event) => event.counted)?.event);
function download(students) {
  const rows = [
    ['Student', 'Roll number', 'Status', 'Answered', 'Violations', 'Marks', 'Submitted at', 'Latest counted violation'],
    ...students.map((s) => [s.name, s.roll, status(s), s.answered, s.violations, s.score, s.submitted,
      quizEventLabel(latestViolation(s)) || '']),
  ];
  const csv = rows
    .map((row) =>
      row
        .map((value) => {
          const text = String(value ?? '').replaceAll('"', '""');
          return '"' + (typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" : '') + text + '"';
        })
        .join(','),
    )
    .join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = 'quiz-marks.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Review({ row, save, changeLock, ended }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await save({
        student: row.student,
        minutes: Number(form.get('minutes')),
        reason: form.get('reason'),
      });
      setMessage('Saved to the audit log.');
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="q-columns">
      <section className="q-paper">
        <h2>{row.name}</h2>
        <p>
          {status(row)} · {row.answered} answered · {row.violations || 0} counted{' '}
          {row.violations === 1 ? 'violation' : 'violations'}
        </p>
        {row.deadline && (
          <p>
            Deadline {formatDate(row.deadline)} · Last seen {formatDate(row.last_seen)}
          </p>
        )}
        {!ended && row.attempt && !row.submitted && (
          <div>
            <button disabled={busy || Date.parse(row.deadline) <= Date.now()} onClick={async () => {
              setBusy(true);
              try {
                await changeLock(row);
                setMessage(row.locked ? 'Student can resume the quiz.' : 'Attempt locked.');
              } catch (e) {
                setMessage(e.message);
              } finally {
                setBusy(false);
              }
            }}>{row.locked ? 'Unlock attempt' : 'Lock attempt'}</button>
            <p>Locking blocks quiz actions. Saved answers stay and the timer keeps running.</p>
          </div>
        )}
        <h3>Event timeline</h3>
        {row.events?.length ? (
          row.events.map((event, i) => (
            <p key={i}>
              {new Date(event.logged).toLocaleString()} · {quizEventLabel(event.event)} ·{' '}
              {event.counted ? 'Counted' : 'Logged only'}
            </p>
          ))
        ) : (
          <p>No events recorded.</p>
        )}
      </section>
      {!ended && <form className="q-sheet" onSubmit={submit}>
        <h2>{row.submitted ? 'Reopen attempt' : 'Adjust time'}</h2>
        {row.submitted && <p>Saved answers and the timeline stay. The violation count resets.</p>}
        <label>
          {row.submitted ? 'Minutes from now' : 'Extra minutes'}
          <input
            name="minutes"
            type="number"
            min={row.submitted ? 1 : 0}
            max={480}
            defaultValue={row.submitted ? 10 : row.attempt ? 0 : row.extra}
            required
          />
        </label>
        <label>
          Reason
          <textarea name="reason" maxLength={500} required />
        </label>
        <button disabled={busy}>{row.submitted ? 'Reopen attempt' : 'Save adjustment'}</button>
        <p role="status">{message}</p>
      </form>}
    </div>
  );
}

export default function QuizMonitor({ quiz, session, back }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [student, select] = useState(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [revision, reload] = useState(0);
  const [action, setAction] = useState(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState('');
  const [slideAttempt, setSlideAttempt] = useState(0);
  useEffect(() => {
    let active = true,
      busy = false,
      channel;
    async function refresh() {
      if (!active || busy || document.hidden) return;
      busy = true;
      try {
        const response = await quizRpc(session, 'admin_monitor', {
          quiz: quiz.id, review_student: student, include_audit: auditOpen,
        });
        if (!active) return;
        setData({ ...response, reviewStudent: student, auditLoaded: auditOpen });
        setError('');
        if (response.ended_at) {
          clearInterval(interval);
          return;
        }
        if (!channel && response.topic)
          channel = supabase
            .channel(response.topic)
            .on('broadcast', { event: 'refresh' }, refresh)
            .subscribe();
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        busy = false;
      }
    }
    void refresh();
    const interval = setInterval(refresh, 8000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [quiz.id, revision, session.token, student, auditOpen]);
  const students = data?.students || [];
  const ended = data?.ended_at || quiz.ended_at;
  const ending = action === 'end';
  async function confirmAction() {
    setActing(true);
    setActionError('');
    try {
      if (ending) {
        // Submit immediately and let the handle finish its confirmation animation.
        await Promise.all([
          quizRpc(session, 'admin_end', { quiz: quiz.id }),
          new Promise((resolve) => setTimeout(resolve, 520)),
        ]);
        setAction(null);
        reload((n) => n + 1);
      } else {
        await quizRpc(session, 'admin_delete', { quiz: quiz.id });
        back();
      }
    } catch (e) {
      setActionError(e.message);
      if (ending) setSlideAttempt((n) => n + 1);
    } finally {
      setActing(false);
    }
  }
  const current = students.find((s) => s.student === student);
  const studentNames = useMemo(() => new Map(students.map((s) => [s.student, s.name])), [students]);
  return (
    <>
      <button className="q-link" onClick={back}>
        <ArrowLeft /> Quizzes
      </button>
      <div className="q-row">
        <div>
          <h1>{quiz.title}</h1>
          <p>
            {students.filter((s) => s.submitted).length} of {students.length} submitted · {quiz.total}{' '}
            {quiz.total === 1 ? 'mark' : 'marks'} · {ended ? 'Ended ' + formatDate(ended) : 'Closes ' + formatDate(quiz.closes)}
          </p>
        </div>
        <div className="q-inline">
          <button className="q-primary" disabled={!data} onClick={() => download(students)}>
            <Download /> Export marks
          </button>
          {!ended && <button disabled={!data || !!action} onClick={() => setAction('end')}>End quiz for everyone</button>}
          <button onClick={() => setAction('delete')} disabled={!!action}>Delete quiz</button>
        </div>
      </div>
      {action && (
        <section className="q-paper" aria-label={ending ? 'Confirm ending the quiz' : 'Confirm quiz deletion'}>
          <h2>{ending ? 'End' : 'Delete'} {quiz.title}?</h2>
          <p>{ending
            ? 'This closes the quiz for everyone. Active attempts will be graded using answers already saved to the server. Marks and event history stay available for review.'
            : 'All active attempts will end. This permanently removes the quiz, answers, marks, event history and audit log. Questions stay in the bank.'}</p>
          <div className="q-inline q-confirm-actions">
            <button disabled={acting} onClick={() => { setAction(null); setActionError(''); }}>
              {ending ? 'Keep quiz open' : 'Keep quiz'}
            </button>
            {ending
              ? <SlideToConfirm key={slideAttempt} disabled={acting} onConfirm={confirmAction} />
              : <button disabled={acting} onClick={confirmAction}>Delete permanently</button>}
          </div>
          {actionError && <p role="alert">{actionError}</p>}
        </section>
      )}
      <p>Browser events are signals for review. Supervise the room and check for other devices.</p>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          {current && data.reviewStudent !== student && <p role="status">Loading student review…</p>}
          {current && data.reviewStudent === student && (
            <Review
              key={student + '-' + current.submitted}
              row={current}
              ended={ended}
              changeLock={async (row) => {
                await quizRpc(session, 'admin_lock', { quiz: quiz.id, attempt: row.attempt, locked: !row.locked });
                reload((n) => n + 1);
              }}
              save={async (changes) => {
                await quizRpc(session, 'admin_reopen', { quiz: quiz.id, ...changes });
                reload((n) => n + 1);
              }}
            />
          )}
          <section className="q-paper">
            <h2>{ended ? 'Quiz results' : 'Live monitor'}</h2>
            <div className="q-table">
              <table>
                <thead>
                  <tr>
                    {['Student', 'Status', 'Answered', 'Violations', 'Marks', 'Review'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.student}>
                      <td>
                        {s.name}
                        <br />
                        <small>{s.roll}</small>
                      </td>
                      <td>{status(s)}</td>
                      <td>
                        {s.answered}/{quiz.count}
                      </td>
                      <td>
                        {s.violations ?? '—'}
                        {!!latestViolation(s) && <><br /><small>{quizEventLabel(latestViolation(s))}</small></>}
                      </td>
                      <td>{s.score ?? '—'}</td>
                      <td>
                        <button
                          onClick={() => {
                            select(s.student);
                            window.scrollTo(0, 0);
                          }}
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <details className="q-paper" onToggle={(event) => setAuditOpen(event.currentTarget.open)}>
            <summary>Audit log</summary>
            {auditOpen && !data.auditLoaded && <p role="status">Loading audit log…</p>}
            {auditOpen && data.audit?.map((log, i) => (
              <p key={i}>
                {new Date(log.logged).toLocaleString()} · {log.action}{' '}
                {studentNames.get(log.student)} · {log.detail}
              </p>
            ))}
          </details>
        </>
      )}
    </>
  );
}
