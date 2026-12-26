import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleCheck, Flag, Maximize, TriangleAlert } from 'lucide-react';
import { enqueue, formatDate, pendingFor, quizEventLabel, quizRpc, removePending } from '../lib/quiz';

const inQuiz = () => Boolean(document.fullscreenElement && !document.hidden && document.hasFocus());
const keyboard = () =>
  navigator.keyboard?.lock?.(['Escape', 'KeyC', 'KeyV', 'KeyX', 'KeyP', 'KeyS', 'F12']).catch(() => {});
const remaining = (ms) => Math.max(0, Math.ceil(ms / 1000));
const timeLabel = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

export default function QuizPlayer({ run, session, quiz, back, onExpired }) {
  const [receipt, setReceipt] = useState(run.submitted ? run : null);
  const [index, go] = useState(0);
  const [question, setQuestion] = useState(null);
  const [answers, setAnswers] = useState(run.answers || {});
  const [covered, cover] = useState(!inQuiz());
  const [checkingFlag, setCheckingFlag] = useState(false);
  const [warning, warn] = useState(run.violations || 0);
  const [warningType, setWarningType] = useState(run.last_violation);
  const [violations, count] = useState(run.violations || 0);
  const [confirming, confirm] = useState(false);
  const [pending, setPending] = useState(run.pending?.length || 0);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [ending, end] = useState(false);
  const [lost, setLost] = useState('');
  const state = useRef({
    busy: false,
    finished: !!run.submitted,
    ending: false,
    count: run.violations,
    until: performance.now() + Date.parse(run.deadline) - Date.parse(run.now),
    writes: 0,
  }).current;
  const [seconds, tick] = useState(remaining(state.until - performance.now()));
  const id = run.questions?.[index];
  const current = answers[id] || { value: null, review: false, version: 0 };
  const answered = Object.values(answers).filter((x) => x.value != null).length;

  function receive(data) {
    if (state.finished) return;
    if (data.submitted) {
      state.finished = true;
      setReceipt(data);
      return;
    }
    const serverTime = Date.parse(data.now);
    if (!state.lastServerTime || state.lastServerTime <= serverTime) {
      state.lastServerTime = serverTime;
      state.until = performance.now() + Date.parse(data.deadline) - serverTime;
    }
    if (data.violations > state.count) {
      state.count = data.violations;
      warn(data.violations);
      setWarningType(data.last_violation);
      count(data.violations);
    }
  }

  function fail(e) {
    if (state.finished) return;
    if (e.code === '42501') return onExpired();
    if (['PZ002', 'PZ003', 'PZ004'].includes(e.code)) {
      state.finished = true;
      setLost({ code: e.code, message: e.message });
    } else if (e.code && e.code !== 'PGRST000') setError(e.message);
    else setOffline(true);
  }

  async function send(action, fields = {}) {
    const response = await quizRpc(session, action, { attempt: run.attempt, secret: run.secret, ...fields });
    receive(response);
    if (navigator.onLine) setOffline(false);
    return response;
  }

  // Only one outbox drain may run. Submission always waits for durable edits.
  async function flush() {
    if (state.busy || state.finished || state.storageError) return;
    state.busy = true;
    try {
      while (!state.finished) {
        const rows = await pendingFor(run.attempt);
        setPending(rows.length + state.writes);
        if (!rows.length) break;
        for (const row of rows) {
          // An older tab can finish a local write after the instructor unlocks.
          if ((row.generation || 0) < (run.generation || 0)) {
            await removePending(row.key);
            continue;
          }
          if ((row.generation || 0) > (run.generation || 0)) {
            fail({ code: 'PZ002', message: 'This quiz has been resumed. Return to Quizzes to continue.' });
            return;
          }
          await send(row.action, { ...row.data, generation: row.generation || 0 });
          await removePending(row.key);
          if (state.finished) break;
        }
      }
      if (!state.writes && state.checkingFlag) {
        state.checkingFlag = false;
        setCheckingFlag(false);
      }
      if (!state.finished && state.ending && !state.writes) {
        const result = await send('submit', { timed: state.timed });
        // An instructor may have extended the deadline since our last heartbeat.
        if (!result.submitted) {
          state.ending = false;
          end(false);
          tick(remaining(state.until - performance.now()));
          setRetry((n) => n + 1);
        }
      }
    } catch (e) {
      fail(e);
    } finally {
      state.busy = false;
    }
  }

  async function queue(action, data) {
    if (state.finished || state.ending) return;
    state.writes++;
    setPending((n) => n + 1);
    try {
      await enqueue({ attempt: run.attempt, generation: run.generation || 0, action, data });
    } catch {
      state.storageError = true;
      setError('Local storage failed. Keep this screen open and tell your instructor before continuing.');
    } finally {
      state.writes--;
    }
    void flush();
  }
  function change(patch) {
    if (
      state.checkingFlag ||
      state.storageError ||
      state.ending ||
      !inQuiz() ||
      performance.now() >= state.until
    )
      return;
    const next = { ...current, ...patch, version: current.version + 1 };
    setAnswers((prev) => ({ ...prev, [id]: next }));
    void queue('save_answer', { question: id, ...next });
  }
  function finish(timed = false) {
    state.timed = timed;
    state.ending = true;
    end(true);
    void flush();
  }

  useEffect(() => {
    if (receipt || lost) {
      sessionStorage.removeItem('quiz-active-' + run.attempt);
      navigator.keyboard?.unlock?.();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      if (receipt || lost?.code === 'PZ004')
        void pendingFor(run.attempt).then((rows) => Promise.all(rows.map((row) => removePending(row.key))));
      return;
    }
    keyboard();
    let away = false;
    const record = (event) => {
      // Block edits immediately while the server checks a possible sixth flag.
      if (state.count >= 5 && event !== 'contextmenu' && event !== 'return') {
        state.checkingFlag = true;
        setCheckingFlag(true);
      }
      void queue('record_violation', { event });
    };
    function visibility(event) {
      const active = inQuiz() && event.type !== 'blur';
      cover(!active);
      if (!active && !away) {
        away = true;
        record(!document.fullscreenElement ? 'fullscreen' : document.hidden ? 'hidden' : 'blur');
      } else if (active && away) {
        away = false;
        record('return');
      }
    }
    function block(event) {
      if (event.type === 'keydown') {
        const key = event.key.toLowerCase();
        const modifier = event.ctrlKey || event.metaKey;
        if (!(
          ['f12', 'f11', 'f5', 'printscreen'].includes(key) ||
          (modifier &&
            ('acxvpsurtwnlf'.includes(key) ||
              ((event.shiftKey || event.altKey) && ['i', 'j', 'c'].includes(key)))) ||
          (event.altKey && ['tab', 'arrowleft', 'arrowright'].includes(key))
        ))
          return;
        event.preventDefault();
        if (!event.repeat) {
          const clipboard = modifier && !event.shiftKey && !event.altKey && { c: 'copy', x: 'cut', v: 'paste' }[key];
          record(clipboard || 'shortcut');
        }
        return;
      }
      event.preventDefault();
      if (event.type !== 'dragstart' && event.type !== 'selectstart') record(event.type);
    }
    const targets = [
      [document, 'visibilitychange'],
      [document, 'fullscreenchange'],
      [window, 'blur'],
      [window, 'focus'],
    ];
    const blocked = ['contextmenu', 'copy', 'cut', 'paste', 'dragstart', 'selectstart', 'keydown'];
    for (const [target, type] of targets) target.addEventListener(type, visibility);
    for (const type of blocked) document.addEventListener(type, block, true);
    if (!inQuiz()) visibility({ type: 'initial' });
    let checking = false;
    async function ping() {
      if (checking || state.finished) return;
      checking = true;
      try {
        await flush();
        if (!state.finished && !state.ending) await send('heartbeat');
        if (!state.busy && navigator.onLine) setOffline(false);
      } catch (e) {
        fail(e);
      } finally {
        checking = false;
      }
    }
    function reconnect() {
      setRetry((n) => n + 1);
      void ping();
    }
    const disconnect = () => setOffline(true);
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', disconnect);
    const heartbeat = setInterval(ping, 10000);
    const retryTimer = setInterval(() => {
      if (navigator.onLine) void flush();
    }, 2500);
    const clock = setInterval(() => {
      const left = remaining(state.until - performance.now());
      tick(left);
      if (!left && !state.ending) finish(true);
    }, 250);
    void flush();
    return () => {
      for (const [target, type] of targets) target.removeEventListener(type, visibility);
      for (const type of blocked) document.removeEventListener(type, block, true);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', disconnect);
      clearInterval(heartbeat);
      clearInterval(retryTimer);
      clearInterval(clock);
      navigator.keyboard?.unlock?.();
    };
  }, [receipt, lost]);

  useEffect(() => {
    if (!id || state.finished || state.ending) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    let live = true;
    if (!state.storageError) setError('');
    send('get_question', { question: id })
      .then((data) => {
        if (live && data.question) {
          setQuestion(data.question);
          setOffline(false);
        }
      })
      .catch((e) => {
        if (live) fail(e);
      });
    return () => {
      live = false;
    };
  }, [id, retry]);

  if (receipt || lost)
    return (
      <main className="quiz wrap q-receipt">
        <section className="q-paper">
          {receipt && <CircleCheck size={46} />}
          <h1>{receipt ? 'Quiz submitted' : lost.code === 'PZ003' ? 'Attempt locked' : lost.code === 'PZ004' ? 'Quiz removed' : 'Attempt paused'}</h1>
          <h2>{quiz.title}</h2>
          {receipt ? (
            <p>
              {receipt.reason === 'Violation limit'
                ? 'Violation limit reached. Your previous answers were submitted.'
                : receipt.reason}{' '}
              · {formatDate(receipt.submitted)}
              <br />
              {receipt.reason === 'Violation limit' && receipt.last_violation && (
                <>Final violation · {quizEventLabel(receipt.last_violation)}<br /></>
              )}
              Receipt {receipt.attempt}
            </p>
          ) : (
            <p>{lost.message}{lost.code === 'PZ003' && ' Return to Quizzes to resume after your instructor unlocks it.'}</p>
          )}
          <button onClick={back}>Back to quizzes</button>
        </section>
      </main>
    );

  const ready = question?.id === id;
  const selected = Array.isArray(current.value) ? current.value : [];
  const status = offline ? 'Offline · retrying' : pending ? 'Saving…' : 'All changes saved';
  return (
    <main className="quiz q-player">
      <header className="q-row">
        <h2>{quiz.title}</h2>
        <div className="q-inline">
          <span role="status">{status}</span>
          <strong className={'q-clock ' + (seconds < 60 ? 'urgent' : '')}>{timeLabel(seconds)}</strong>
          <button
            className="q-primary"
            disabled={ending || checkingFlag || covered || !!warning}
            onClick={() => confirm(true)}
          >
            Submit quiz
          </button>
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {covered || warning || ending || confirming || checkingFlag ? (
        <section className="q-interrupt" role="alert">
          {checkingFlag ? (
            <>
              <h2>Saving your answers…</h2>
              <p>Waiting for the server to confirm the violation count. Keep this page open and connected.</p>
            </>
          ) : ending ? (
            <>
              <h2>{pending ? 'Saving your answers…' : 'Submitting quiz…'}</h2>
              <p>
                Stay connected until your receipt appears. If offline, reconnect within 60 seconds of the
                deadline.
              </p>
            </>
          ) : covered || warning ? (
            <>
              <TriangleAlert size={60} />
              <h1>{warning ? 'Violation ' + warning : 'Quiz hidden'}</h1>
              {warning > 0 && warningType && <strong>{quizEventLabel(warningType)}</strong>}
              <p>
                {violations === 5
                  ? 'One more violation will submit your quiz.'
                  : 6 - violations + ' more violations will submit your quiz.'}{' '}
                The timer is running.
              </p>
              <button
                onClick={async () => {
                  try {
                    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
                    keyboard();
                    warn(0);
                    cover(!inQuiz());
                  } catch {
                    setError('Allow fullscreen to continue.');
                  }
                }}
              >
                <Maximize /> Return to quiz
              </button>
            </>
          ) : (
            <>
              <h2>Submit your quiz?</h2>
              <p>
                You answered {answered} of {quiz.count} questions. You can’t edit answers after submission.
              </p>
              <div className="q-inline">
                <button onClick={() => confirm(false)}>Keep working</button>
                <button className="q-primary" disabled={!!state.storageError} onClick={() => finish()}>
                  Submit answers
                </button>
              </div>
            </>
          )}
        </section>
      ) : (
        <div className="q-columns">
          <section className="q-paper">
            <div className="q-row">
              <strong>
                Question {index + 1} of {quiz.count}
              </strong>
              <button
                className="q-link"
                aria-pressed={current.review}
                onClick={() => change({ review: !current.review })}
              >
                <Flag fill={current.review ? 'currentColor' : 'none'} />
                {current.review ? 'Marked for review' : 'Mark for review'}
              </button>
            </div>
            {!ready ? (
              <p>
                {offline || error ? (
                  <button onClick={() => setRetry((n) => n + 1)}>Retry question</button>
                ) : (
                  'Loading question…'
                )}
              </p>
            ) : (
              <fieldset key={id}>
                <legend>{question.prompt}</legend>
                <p>
                  {question.kind === 'multiple'
                    ? 'Select all that apply'
                    : question.kind === 'numeric'
                      ? 'Enter a number'
                      : 'Choose one answer'}
                </p>
                {question.kind === 'numeric' ? (
                  <input
                    type="number"
                    step="any"
                    aria-label="Numeric answer"
                    defaultValue={current.value ?? ''}
                    onChange={(e) =>
                      change({
                        value: Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : null,
                      })
                    }
                  />
                ) : (
                  question.options.map(({ index: n, label }) => (
                    <label key={n} className="q-option">
                      <input
                        type={question.kind === 'multiple' ? 'checkbox' : 'radio'}
                        name="answer"
                        checked={selected.includes(n)}
                        onChange={(e) => {
                          const value =
                            question.kind !== 'multiple'
                              ? [n]
                              : e.target.checked
                                ? [...selected, n]
                                : selected.filter((x) => x !== n);
                          change({ value: value.length ? value : null });
                        }}
                      />
                      {label}
                    </label>
                  ))
                )}
                <button
                  className="q-link"
                  disabled={current.value == null}
                  onClick={(e) => {
                    const numeric = e.currentTarget.closest('fieldset').querySelector('input[type=number]');
                    if (numeric) numeric.value = '';
                    change({ value: null });
                  }}
                >
                  Clear answer
                </button>
              </fieldset>
            )}
            <div className="q-row">
              <button disabled={!index} onClick={() => go(index - 1)}>
                <ArrowLeft /> Previous
              </button>
              {index + 1 < quiz.count ? (
                <button onClick={() => go(index + 1)}>
                  Next <ArrowRight />
                </button>
              ) : (
                <button onClick={() => confirm(true)}>
                  Finish <Check />
                </button>
              )}
            </div>
          </section>
          <aside className="q-sheet">
            <h2>Answer sheet</h2>
            <p>
              {answered} of {quiz.count} answered
            </p>
            <div className="q-numbers">
              {run.questions.map((qid, i) => (
                <button
                  key={qid}
                  aria-current={index === i ? 'step' : undefined}
                  className={answers[qid]?.value != null ? 'done' : ''}
                  aria-label={
                    'Question ' +
                    (i + 1) +
                    (answers[qid]?.value != null ? ', answered' : '') +
                    (answers[qid]?.review ? ', marked' : '')
                  }
                  onClick={() => go(i)}
                >
                  {i + 1}
                  {answers[qid]?.review && <Flag size={12} fill="currentColor" />}
                </button>
              ))}
            </div>
            <small>
              {violations} {violations === 1 ? 'violation' : 'violations'} · Auto-submit at 6
            </small>
          </aside>
        </div>
      )}
      <div className="q-watermark">
        {session.student.username} · {session.student.roll_number || session.student.id}
      </div>
    </main>
  );
}
