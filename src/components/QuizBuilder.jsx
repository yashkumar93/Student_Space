import { toast } from '@/components/ui/toast';
import React, { useState } from 'react';
import { ArrowLeft, BookOpen, Check, Eye, Plus, Shuffle, Trash2 } from 'lucide-react';
import QuizImport from './QuizImport';
import { formatDate, quizRpc } from '../lib/quiz';

const types = {
  single: 'Single choice',
  multiple: 'Multiple choice',
  boolean: 'True or false',
  numeric: 'Numeric',
};
const levels = ['Easy', 'Medium', 'Hard'];
function localDate(date) {
  const d = new Date(date);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function newQuestion() {
  return {
    prompt: '',
    kind: 'single',
    options: ['', ''],
    solution: [],
    marks: 1,
    topic: '',
    difficulty: 'Medium',
  };
}
function QuestionEditor({ item, save, cancel }) {
  const [q, set] = useState(item);
  const [error, report] = useState('');
  const update = (patch) => set({ ...q, ...patch, id: undefined });
  function submit(e) {
    e.preventDefault();
    if (!q.prompt.trim()) return report('Enter the question.');
    if (q.kind !== 'numeric') {
      const labels = new Set(q.options.map((x) => x.trim().toLowerCase()));
      if (labels.has('') || labels.size !== q.options.length)
        return report('Use distinct, non-empty options.');
      if (!q.solution.length) return report('Select the correct answer.');
    }
    save({ ...q, solution: q.kind === 'numeric' ? Number(q.solution) : q.solution, marks: Number(q.marks) });
  }
  return (
    <form className="q-paper" onSubmit={submit}>
      <h2>Question editor</h2>
      <div className="q-fields">
        <label>
          Type
          <select
            value={q.kind}
            onChange={(e) => {
              const kind = e.target.value;
              update({
                kind,
                solution: kind === 'numeric' ? '' : [],
                options: kind === 'boolean' ? ['True', 'False'] : kind === 'numeric' ? [] : ['', ''],
              });
            }}
          >
            {Object.entries(types).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Marks
          <input
            required
            type="number"
            min=".01"
            step=".01"
            max="1000"
            value={q.marks}
            onChange={(e) => update({ marks: e.target.value })}
          />
        </label>
        <label>
          Topic
          <input maxLength={100} value={q.topic} onChange={(e) => update({ topic: e.target.value })} />
        </label>
        <label>
          Difficulty
          <select value={q.difficulty} onChange={(e) => update({ difficulty: e.target.value })}>
            {levels.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Question
        <textarea
          rows={3}
          maxLength={4000}
          required
          value={q.prompt}
          onChange={(e) => update({ prompt: e.target.value })}
        />
      </label>
      {q.kind === 'numeric' ? (
        <label>
          Correct answer
          <input
            type="number"
            step="any"
            required
            value={q.solution}
            onChange={(e) => update({ solution: e.target.value })}
          />
        </label>
      ) : (
        <fieldset>
          <legend>Select {q.kind === 'multiple' ? 'all correct answers' : 'the correct answer'}</legend>
          {q.options.map((option, i) => (
            <div className="q-inline" key={i}>
              <input
                type={q.kind === 'multiple' ? 'checkbox' : 'radio'}
                name="solution"
                aria-label={'Correct option ' + (i + 1)}
                checked={q.solution.includes(i)}
                onChange={(e) =>
                  update({
                    solution:
                      q.kind !== 'multiple'
                        ? [i]
                        : e.target.checked
                          ? [...q.solution, i]
                          : q.solution.filter((x) => x !== i),
                  })
                }
              />
              <input
                aria-label={'Option ' + (i + 1)}
                placeholder={'Option ' + (i + 1)}
                required
                readOnly={q.kind === 'boolean'}
                maxLength={800}
                value={option}
                onChange={(e) => update({ options: q.options.map((x, j) => (j === i ? e.target.value : x)) })}
              />
              {q.options.length > 2 && (
                <button
                  type="button"
                  aria-label={'Remove option ' + (i + 1)}
                  onClick={() =>
                    update({
                      options: q.options.filter((_, j) => j !== i),
                      solution: q.solution.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
                    })
                  }
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
          {q.kind !== 'boolean' && q.options.length < 10 && (
            <button type="button" className="q-link" onClick={() => update({ options: [...q.options, ''] })}>
              <Plus /> Add option
            </button>
          )}
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="q-inline">
        <button className="q-primary">
          <Check /> Done
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Bank({ bank, questions, add }) {
  const [topic, filter] = useState('');
  const [level, choose] = useState('');
  const [amount, setAmount] = useState(1);
  const matches = bank.filter(
    (q) =>
      !questions.some((item) => item.id === q.id) &&
      (!level || level === q.difficulty) &&
      (q.topic + ' ' + q.prompt).toLowerCase().includes(topic.toLowerCase()),
  );
  function draw() {
    const pool = matches.slice();
    const selected = [];
    while (selected.length < amount && pool.length)
      selected.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
    add(selected);
  }
  return (
    <details className="q-sheet">
      <summary>
        <BookOpen /> Question bank ({bank.length})
      </summary>
      <p>Saving a draft or publishing adds your new questions to the bank.</p>
      {bank.length > 0 && (
        <>
          <label>
            Search by topic or question
            <input value={topic} onChange={(e) => filter(e.target.value)} />
          </label>
          <label>
            Difficulty
            <select value={level} onChange={(e) => choose(e.target.value)}>
              <option value="">All levels</option>
              {levels.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Number to draw
            <input
              type="number"
              min={1}
              max={matches.length}
              value={amount}
              onChange={(e) => setAmount(e.target.valueAsNumber || '')}
            />
          </label>
          <button
            disabled={!Number.isInteger(amount) || amount < 1 || amount > matches.length}
            onClick={draw}
          >
            <Shuffle /> Add random questions
          </button>
          <p>{matches.length} available</p>
          <div className="q-bank">
            {matches.map((q) => (
              <button key={q.id} onClick={() => add([q])}>
                <Plus />
                {q.prompt}
              </button>
            ))}
          </div>
        </>
      )}
    </details>
  );
}

export default function QuizBuilder({ quiz, bank, session, back }) {
  const [form, set] = useState({
    title: quiz.title || '',
    minutes: quiz.minutes ?? 20,
    penalty: quiz.penalty ?? 0,
    opens: localDate(quiz.opens || Date.now()),
    closes: localDate(quiz.closes || Date.now() + 3600000),
  });
  const [questions, change] = useState(() => quiz.ids?.map((id) => bank.find((q) => q.id === id)) || []);
  const [editing, edit] = useState(null);
  const [preview, show] = useState(false);
  const [busy, saving] = useState(false);
  const [error, report] = useState('');
  const total = questions.reduce((s, q) => s + q.marks, 0);
  function field(key, label, type = 'number', limits = {}) {
    return (
      <label>
        {label}
        <input
          type={type}
          required
          {...limits}
          value={form[key]}
          onChange={(e) => set({ ...form, [key]: e.target.value })}
        />
      </label>
    );
  }
  async function save(published) {
    saving(true);
    try {
      await quizRpc(session, 'admin_save', {
        ...form,
        id: quiz.id,
        violation_limit: 6,
        opens: new Date(form.opens),
        closes: new Date(form.closes),
        questions: questions.map((q) => (q.id ? { id: q.id } : q)),
        published,
      });
      toast({ state: 'success', message: published ? 'Quiz published.' : 'Draft saved.' });
      back();
    } catch (e) {
      report(e.message);
      saving(false);
    }
  }
  function validate(e) {
    e.preventDefault();
    report('');
    if (!form.title.trim()) return report('Name the quiz first.');
    if (form.opens >= form.closes) return report('Choose a closing time after the opening time.');
    if (!questions.length || questions.length > 200) return report('Add between 1 and 200 questions.');
    if (e.nativeEvent.submitter?.value === 'preview') {
      show(true);
      window.scrollTo(0, 0);
    } else void save(false);
  }
  if (preview)
    return (
      <>
        <button className="q-link" disabled={busy} onClick={() => show(false)}>
          <ArrowLeft /> Edit quiz
        </button>
        <h1>{form.title}</h1>
        <p>
          {form.minutes} min · {total} {total === 1 ? 'mark' : 'marks'} · {form.penalty} deducted per wrong
          answer · Auto-submit on the sixth violation
        </p>
        <p>
          {formatDate(form.opens)} – {formatDate(form.closes)} · All active students
        </p>
        <p>Instructor preview with answer key. Publishing locks these questions and settings.</p>
        {questions.map((q, i) => (
          <section className="q-paper" key={i}>
            <h2>
              {i + 1}. {q.prompt}
            </h2>
            <small>
              {types[q.kind]} · {q.marks} {q.marks === 1 ? 'mark' : 'marks'}
            </small>
            {q.kind === 'numeric' ? (
              <strong>Answer: {q.solution}</strong>
            ) : (
              q.options.map((opt, n) => (
                <div className="q-inline" key={n}>
                  {q.solution.includes(n) && <Check aria-label="Correct" />}
                  {opt}
                </div>
              ))
            )}
          </section>
        ))}
        {error && <p role="alert">{error}</p>}
        <button className="q-primary" disabled={busy} onClick={() => save(true)}>
          Publish to all students
        </button>
      </>
    );
  return (
    <>
      <button className="q-link" onClick={back} disabled={busy}>
        <ArrowLeft /> Quizzes
      </button>
      <h1>{quiz.id ? 'Edit draft' : 'New quiz'}</h1>
      <div className="q-columns">
        <div className="q-stack">
          <form id="quiz-settings" className="q-paper" onSubmit={validate}>
            {field('title', 'Quiz title', 'text', {
              maxLength: 160,
              placeholder: 'e.g. Frontend foundations',
            })}
            <div className="q-fields">
              {field('opens', 'Opens', 'datetime-local')}
              {field('closes', 'Closes', 'datetime-local')}
              {field('minutes', 'Duration in minutes', 'number', { min: 1, max: 480 })}
              {field('penalty', 'Deduction per wrong answer', 'number', { min: 0, max: 1000, step: 0.01 })}
            </div>
            <p>
              Times use your local time zone. The quiz ends at closing time even if a student starts late.
            </p>
          </form>
          <h2>Questions</h2>
          {questions.map((q, i) => (
            <div className="q-row q-paper" key={i}>
              <div>
                <small>
                  {types[q.kind]} · {q.marks} {q.marks === 1 ? 'mark' : 'marks'}
                </small>
                <h3>
                  {i + 1}. {q.prompt}
                </h3>
              </div>
              <div className="q-inline">
                <button disabled={editing !== null} onClick={() => edit(i)}>
                  Edit
                </button>
                <button
                  disabled={editing !== null}
                  aria-label={'Remove question ' + (i + 1)}
                  onClick={() => change(questions.filter((_, j) => i !== j))}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
          {editing === null ? (
            <button onClick={() => edit(questions.length)}>
              <Plus /> Add question
            </button>
          ) : (
            <QuestionEditor
              item={questions[editing] || newQuestion()}
              cancel={() => edit(null)}
              save={(q) => {
                const copy = questions.slice();
                copy[editing] = q;
                change(copy);
                edit(null);
              }}
            />
          )}
        </div>
        <aside className="q-stack">
          <section className="q-sheet">
            <h2>
              {questions.length} {questions.length === 1 ? 'question' : 'questions'}
            </h2>
            <p>
              {total} {total === 1 ? 'mark' : 'marks'} · {form.minutes} minutes
            </p>
            <p>
              Questions and options shuffle for each student. A sixth violation submits the quiz with answers
              saved so far.
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="q-actions">
              <button form="quiz-settings" disabled={busy || editing !== null}>
                Save draft
              </button>
              <button
                form="quiz-settings"
                value="preview"
                className="q-primary"
                disabled={busy || editing !== null}
              >
                <Eye /> Preview quiz
              </button>
            </div>
          </section>
          <QuizImport
            questions={questions}
            disabled={busy || editing !== null}
            add={(items) => {
              change([...questions, ...items]);
              report('');
            }}
          />
          {editing === null && (
            <Bank bank={bank} questions={questions} add={(items) => change([...questions, ...items])} />
          )}
        </aside>
      </div>
    </>
  );
}
