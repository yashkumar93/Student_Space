import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleCheck, Clock3, FileCheck2, Plus, X } from 'lucide-react';
import { answerStore, formatDate, pendingFor, quizRpc, removePending, systemChecks } from '../lib/quiz';
import QuizPlayer from './QuizPlayer';
import './Quiz.css';

const QuizBuilder = lazy(() => import('./QuizBuilder'));
const QuizMonitor = lazy(() => import('./QuizMonitor'));
const loadingQuiz = <p className="wrap" role="status">Loading quiz…</p>;

function CheckIn({ quiz, session, onStart, back }) {
  const [checks, setChecks] = useState(systemChecks);
  const [accepted, accept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const update = () => setChecks(systemChecks());
    const timer = setInterval(update, 2000);
    return () => clearInterval(timer);
  }, []);
  async function start() {
    if (busy || !accepted || !systemChecks().every(([, ok]) => ok)) return;
    setBusy(true);
    setError('');
    try {
      await document.documentElement.requestFullscreen();
      await answerStore('readonly', (s) => s.count());
      // A reconnect can itself be flag six. Deliver edits queued by this tab
      // before rotating the old secret. Never send edits past a queued flag.
      if (quiz.attempt) {
        const secret = sessionStorage.getItem('quiz-active-' + quiz.attempt);
        if (secret)
          for (const row of await pendingFor(quiz.attempt)) {
            if (row.action !== 'save_answer') break;
            try {
              const result = await quizRpc(session, 'save_answer', {
                attempt: quiz.attempt,
                secret,
                generation: row.generation || 0,
                ...row.data,
              });
              await removePending(row.key);
              if (result.submitted) break;
            } catch (error) {
              if (error.code === 'PZ005') {
                await removePending(row.key);
                continue;
              }
              if (error.code === 'PZ002') break;
              throw error;
            }
          }
      }
      const run = await quizRpc(session, 'start', { quiz: quiz.id });
      if (!run.submitted) sessionStorage.setItem('quiz-active-' + run.attempt, run.secret);
      const stored = await pendingFor(run.attempt);
      const pending = [];
      for (const row of stored) {
        if ((row.generation || 0) === (run.generation || 0)) pending.push(row);
        else if ((row.generation || 0) < (run.generation || 0)) await removePending(row.key);
      }
      if (!run.submitted)
        for (const row of pending) {
          if (
            row.action === 'save_answer' &&
            row.data.version > (run.answers[row.data.question]?.version || 0)
          )
            run.answers[row.data.question] = row.data;
        }
      window.scrollTo({ top: 0, behavior: 'instant' });
      onStart({ ...run, pending });
    } catch (e) {
      if (document.fullscreenElement) await document.exitFullscreen();
      setError(e.message || 'Allow fullscreen and local storage, then try again.');
      setBusy(false);
    }
  }
  const supported = checks.every(([, ok]) => ok);
  return (
    <>
      <button className="q-link" disabled={busy} onClick={back}>
        <ArrowLeft /> My quizzes
      </button>
      <h1>{quiz.title}</h1>
      <p>
        {quiz.count} {quiz.count === 1 ? 'question' : 'questions'} · {quiz.minutes + quiz.extra} minutes ·{' '}
        {quiz.attempt ? 'Deadline' : 'Closes'} {formatDate(quiz.deadline || quiz.closes)}
        {quiz.extra > 0 && !quiz.attempt ? ' + ' + quiz.extra + ' extra minutes' : ''}
      </p>
      <div className="q-columns">
        <section className="q-paper">
          <h2>Before you start</h2>
          <p>Put your phone away, close other apps and AI panels, and turn on Do Not Disturb.</p>
          <p>
            Stay in fullscreen. Leaving it, switching tabs or windows, reloading, copying, cutting, pasting
            and blocked shortcuts are recorded. Right-clicks and network drops are logged only.
          </p>
          <p>
            You get five warnings. The sixth violation ends the quiz and submits your previous answers. Events
            within 3 seconds count once. Every further 30 seconds away counts again.
          </p>
          <p>
            The timer keeps running during interruptions.{' '}
            {quiz.penalty > 0
              ? 'Each wrong answer costs ' + quiz.penalty + ' marks.'
              : 'There is no penalty for wrong answers.'}{' '}
            Unanswered questions earn zero.
          </p>
          <label className="q-inline">
            <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} /> I agree to
            these rules and the recording of quiz events.
          </label>
          <button className="q-primary" disabled={!supported || !accepted || busy} onClick={start}>
            {busy ? 'Opening…' : quiz.attempt ? 'Resume in fullscreen' : 'Start in fullscreen'} <ArrowRight />
          </button>
          {error && <p role="alert">{error}</p>}
        </section>
        <aside className="q-sheet">
          <h2>System check</h2>
          {checks.map(([label, ok]) => (
            <div key={label} className="q-inline">
              {ok ? <Check aria-label="Passed" /> : <X aria-label="Failed" />}
              {label}
            </div>
          ))}
          {!supported && (
            <strong>This setup isn’t supported yet. Fix the items marked with an × to continue.</strong>
          )}
        </aside>
      </div>
    </>
  );
}

export default function QuizList({ session, onPlaying, onExpired }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, select] = useState(null);
  const [run, setRun] = useState(null);
  const [revision, reload] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let active = true;
    quizRpc(session, 'list')
      .then((result) => {
        if (active) {
          setData(result);
          setNow(Date.parse(result.now));
        }
      })
      .catch((e) => {
        if (!active) return;
        if (e.code === '42501') onExpired();
        else setError(e.message || 'Unable to load quizzes.');
      });
    return () => {
      active = false;
    };
  }, [session.token, revision]);
  useEffect(() => {
    if (selected || !data || data.admin) return;
    const active = data.quizzes.filter((q) => !q.ended_at && !q.submitted && (q.attempt || Date.parse(q.closes) > Date.parse(data.now)));
    if (!active.length) return;
    const timer = setTimeout(() => reload((n) => n + 1), active.some((q) => q.locked) ? 5000 : 15000);
    return () => clearTimeout(timer);
  }, [data, selected]);
  useEffect(() => {
    if (run || selected) return;
    const next = data?.quizzes.reduce((nearest, quiz) => {
      if (quiz.ended_at || quiz.submitted) return nearest;
      const opens = Date.parse(quiz.opens);
      const closes = Date.parse(quiz.closes);
      return Math.min(nearest, opens > now ? opens : Infinity, closes > now ? closes : Infinity);
    }, Infinity);
    if (!Number.isFinite(next)) return;
    const started = Date.now();
    const clock = setTimeout(() => setNow(now + Date.now() - started), Math.min(next - now, 2147483647));
    return () => clearTimeout(clock);
  }, [data, run, selected, now]);
  useEffect(
    () => () => {
      onPlaying(false);
    },
    [onPlaying],
  );
  function back() {
    setError('');
    select(null);
    setRun(null);
    onPlaying(false);
    setData(null);
    reload((n) => n + 1);
    window.scrollTo(0, 0);
  }
  if (run) return <QuizPlayer {...{ run, session, back, onExpired }} quiz={selected} />;
  const admin = data?.admin;
  return (
    <main className="quiz wrap" tabIndex={-1}>
      {error ? (
        <div role="alert">
          {error} <button onClick={back}>Try again</button>
        </div>
      ) : !data ? (
        <p role="status">Loading quizzes…</p>
      ) : selected && admin ? (
        <Suspense fallback={loadingQuiz}>{selected.published ? (
          <QuizMonitor quiz={selected} {...{ session, back }} />
        ) : (
          <QuizBuilder quiz={selected} bank={data.bank} {...{ session, back }} />
        )}</Suspense>
      ) : selected ? (
        <CheckIn
          quiz={selected}
          {...{ session, back }}
          onStart={(value) => {
            onPlaying(true);
            setRun(value);
          }}
        />
      ) : (
        <>
          <header className="q-row">
            <div>
              {admin && (
                <a className="q-link" href="#instructor">
                  <ArrowLeft /> Instructor dashboard
                </a>
              )}
              <h1>{admin ? 'Quizzes' : 'My quizzes'}</h1>
              <p>
                {admin
                  ? 'Published quizzes go to every active student.'
                  : 'Check your device and read the rules before you begin.'}
              </p>
            </div>
            {admin && (
              <button className="q-primary" onClick={() => select({})}>
                <Plus /> New quiz
              </button>
            )}
          </header>
          {!data.quizzes.length && (
            <section className="q-empty q-sheet">
              <FileCheck2 size={44} />
              <h2>{admin ? 'Create your first quiz' : 'No quizzes assigned yet'}</h2>
              <p>
                {admin
                  ? 'Build a question bank as you go. You can reuse questions in later quizzes.'
                  : 'Your instructor’s quizzes will appear here when published.'}
              </p>
            </section>
          )}
          <div className="q-list">
            {data.quizzes.map((q) => {
              const open = Date.parse(q.opens) <= now,
                closed = !!q.ended_at || Date.parse(q.closes) <= now;
              const status = !q.published
                ? 'Draft'
                : q.ended_at ? 'Ended' : q.submitted
                  ? 'Submitted'
                  : q.attempt
                    ? q.locked ? 'Locked by instructor' : 'In progress'
                    : closed
                      ? 'Closed'
                      : open
                        ? 'Open'
                        : 'Upcoming';
              const action = admin
                ? q.published
                  ? 'Monitor & marks'
                  : 'Edit draft'
                : q.submitted
                  ? 'Receipt'
                  : q.attempt
                    ? q.locked ? '' : 'Resume'
                    : open && !closed
                      ? 'Get ready'
                      : '';
              return (
                <article className="q-row q-paper" key={q.id}>
                  <div className="q-inline">
                    <span className={'q-stamp ' + (q.submitted ? 'done' : '')}>
                      {q.submitted ? <CircleCheck /> : <Clock3 />}
                      {q.minutes + q.extra} min
                    </span>
                    <div>
                      <small>
                        {status} · {q.count} {q.count === 1 ? 'question' : 'questions'}
                      </small>
                      <h2>{q.title}</h2>
                      <p>
                        {q.submitted
                          ? 'Submitted ' + formatDate(q.submitted)
                          : q.ended_at ? 'Ended ' + formatDate(q.ended_at) : q.attempt
                            ? 'Deadline ' + formatDate(q.deadline)
                            : (open ? 'Closes ' : 'Opens ') + formatDate(open ? q.closes : q.opens)}
                      </p>
                    </div>
                  </div>
                  {action && (
                    <button
                      onClick={() => {
                        select(q);
                        window.scrollTo(0, 0);
                        if (q.submitted) setRun(q);
                      }}
                    >
                      {action}
                      <ArrowRight />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </main>
  );
}
