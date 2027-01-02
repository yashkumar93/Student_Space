import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, Download, Eye, LoaderCircle, Maximize2, Paperclip, PencilLine, RotateCcw, Undo2, X } from 'lucide-react';
import { fitCoverContent, saveLabCoverPdf } from '../lib/labCoverPdf';
import './LabCoverPageBuilder.css';

const LOGO_SRC = '/geeta-university-logo.png';
const DEFAULT_COLORS = { navy: '#1E2D6B', orange: '#F15A22' };
const COVER_FONTS = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Source+Serif+4:wght@400;600&display=swap';
const COVER_VIEWS = [
  { id: 'edit', target: 'editor', label: 'Edit details', Icon: PencilLine },
  { id: 'preview', target: 'preview', label: 'Preview', Icon: Eye },
];

const UNIVERSAL_OPTIONS = {
  subject: [
    'Frontend Development',
    'Frontend Development Lab',
    'Database Management Systems',
    'Database Management Systems Lab',
    'Foundations of Data Structures & Algorithms using C++',
    'Foundations of Data Structures & Algorithms using C++ Laboratory',
    'Numerical Ability',
    'Communicative English Advanced',
    'Building LLM Applications',
    'Building LLM Applications Lab',
    'Environmental Science',
  ],
  teacher: ['Mr. Yash Kumar', 'Mr. Inderjit Kumar', 'Mr. Skund Agarwal', 'Mr. Rishabh Shukla'],
  tag: ['Assessment 1', 'Assessment 2', 'Assessment 3', 'Assessment 4'],
  cls: Array.from({ length: 8 }, (_, index) => `Semester ${index + 1}`),
};

const COVER_TABLE_ROWS = [
  ['Student Name', 'name'],
  ['Roll Number', 'roll'],
  ['Class / Semester', 'cls'],
  ['Submitted To', 'teacher'],
  ['Date of Submission', 'submissionDate'],
  ['Academic Session', 'session'],
];

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit', month: 'long', year: 'numeric',
});

function buildCoverFields({ defaultSubject, defaultTitle, titlePlaceholder, defaultTag, defaultSemester }) {
  return [
    { key: 'school', label: 'College / University / School', placeholder: 'School / Department Name', defaultValue: 'Geeta University · School of Computer Science & Engineering' },
    { key: 'tag', label: 'Top label', defaultValue: defaultTag },
    { key: 'subject', label: 'Subject name', defaultValue: defaultSubject },
    { key: 'title', label: 'File Title', placeholder: titlePlaceholder, defaultValue: defaultTitle },
    { key: 'name', label: 'Student name', placeholder: 'Your Full Name' },
    { key: 'roll', label: 'Roll number', placeholder: 'Your Roll Number' },
    { key: 'cls', label: 'Class / Semester', placeholder: 'e.g., B.Tech CSE - Semester 2', defaultValue: defaultSemester },
    { key: 'teacher', label: "Submitted to (Teacher's name)", placeholder: "Teacher's Name, Designation" },
    { key: 'submissionDate', label: 'Date of Submission', type: 'date' },
    { key: 'session', label: 'Academic session', defaultValue: '2026–27' },
    { key: 'footL', label: 'Footer, left', defaultValue: 'Geeta University · Panipat, Delhi NCR, India' },
    { key: 'footR', label: 'Footer, right', defaultValue: 'Powering Education, Empowering Minds.' },
  ];
}

function createDefaultState(fields, initialMode, studentName) {
  const today = new Date();
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000);
  return {
    ...Object.fromEntries(fields.map(({ key, defaultValue = '' }) => [key, defaultValue])),
    ...DEFAULT_COLORS,
    mode: initialMode,
    name: studentName || '',
    submissionDate: localDate.toISOString().slice(0, 10),
  };
}

function loadCoverState(storageKey, defaults) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const state = { ...defaults };
    for (const key of Object.keys(defaults)) {
      if (typeof saved?.[key] === 'string') state[key] = saved[key];
    }
    if (state.mode !== 'lab' && state.mode !== 'assessment') state.mode = defaults.mode;
    for (const color of Object.keys(DEFAULT_COLORS)) {
      if (!/^#[0-9a-f]{6}$/i.test(state[color])) state[color] = defaults[color];
    }
    state.name ||= defaults.name;
    return state;
  } catch {
    return defaults;
  }
}

function CoverPreview({ pageRef, state, placeholders, logo, showFooter }) {
  const value = key => {
    const text = state[key].trim();
    if (text && key === 'submissionDate') {
      const date = new Date(`${text}T00:00:00`);
      return Number.isNaN(date.getTime()) ? text : dateFormatter.format(date);
    }
    if (text) return text;
    return placeholders[key] && (
      <span className="lab-cover-placeholder">[ {placeholders[key]} ]</span>
    );
  };

  return (
    <article
      ref={pageRef}
      className="lab-cover-sheet"
      aria-label="Cover page preview"
      style={{ '--cover-navy': state.navy, '--cover-orange': state.orange }}
    >
      <div className="lab-cover-accent" />
      <div className="lab-cover-content-frame">
        <div className="lab-cover-content">
          <header>
            <div className="lab-cover-logo"><img src={logo} alt="University logo" /></div>
            <div className="lab-cover-rule" />
            <p className="lab-cover-school">{value('school')}</p>
            {state.tag.trim() && <div className="lab-cover-tag">{value('tag')}</div>}
            <h1>{state.mode === 'assessment' ? 'Assessment' : 'Lab Report'}</h1>
            <div className="lab-cover-divider" />
            <div className="lab-cover-subject-label">Subject</div>
            <p className={state.subject.trim().length > 40 ? 'lab-cover-subject lab-cover-subject-long' : 'lab-cover-subject'}>
              {value('subject')}
            </p>
          </header>
          <dl className="lab-cover-title">
            <dt>File Title</dt>
            <dd className="lab-cover-title-value">{value('title')}</dd>
          </dl>
          <dl className="lab-cover-table">
            {COVER_TABLE_ROWS.map(([label, key]) => (
              <div className="lab-cover-row" key={key}>
                <dt>{label}</dt>
                <dd>{value(key)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {showFooter && (
        <>
          <footer className="lab-cover-footer">
            <span>{value('footL')}</span>
            <span>{value('footR')}</span>
          </footer>
          <div className="lab-cover-accent" />
        </>
      )}
    </article>
  );
}

function ExpandedCoverPreview({ onClose, ...coverProps }) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const scrollRef = useRef(null);
  const pageRef = useRef(null);
  const [actualSize, setActualSize] = useState(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    closeRef.current.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const page = pageRef.current;
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(scroll);
      const width = scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const scale = actualSize ? 1 : Math.min(1, width / page.offsetWidth);
      scroll.style.setProperty('--cover-preview-scale', scale);
      fitCoverContent(page);
    });
    observer.observe(scroll);
    observer.observe(page.querySelector('.lab-cover-content'));
    return () => observer.disconnect();
  }, [actualSize]);

  return (
    <dialog
      ref={dialogRef}
      className="lab-cover-expanded"
      aria-labelledby={titleId}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="lab-cover-expanded-panel">
        <header className="lab-cover-expanded-header">
          <h2 id={titleId}>Cover preview</h2>
          <div>
            <button type="button" className="btn-icon" onClick={() => setActualSize(size => !size)}>
              {actualSize ? 'Fit width' : 'Actual size'}
            </button>
            <button ref={closeRef} type="button" className="btn-icon" onClick={onClose} aria-label="Close cover preview">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div ref={scrollRef} className="lab-cover-expanded-scroll" tabIndex={0} aria-label="Scrollable A4 cover">
          <div className="lab-cover-viewport">
            <CoverPreview pageRef={pageRef} {...coverProps} />
          </div>
        </div>
      </div>
    </dialog>
  );
}

function readLogo(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function LabCoverPageBuilder({
  studentName,
  storageKey = 'web-lab-cover-v1',
  defaultSubject = 'Web Application Development',
  defaultTitle = 'Web Development Lab Assignments',
  titlePlaceholder = 'e.g., Web Development Lab Assignments (Practicals 1-5)',
  defaultTag = 'Practical File',
  defaultSemester = '',
  accentColor = '#2563EB',
  universal = false,
  initialMode = 'lab',
  showFooter = true,
}) {
  const fields = useMemo(
    () => buildCoverFields({ defaultSubject, defaultTitle, titlePlaceholder, defaultTag, defaultSemester }),
    [defaultSubject, defaultTitle, titlePlaceholder, defaultTag, defaultSemester],
  );
  const placeholders = useMemo(
    () => Object.fromEntries(fields.map(({ key, placeholder }) => [key, placeholder])),
    [fields],
  );
  const [state, setState] = useState(
    () => loadCoverState(storageKey, createDefaultState(fields, initialMode, studentName)),
  );
  const [logo, setLogo] = useState(LOGO_SRC);
  const [readingLogo, setReadingLogo] = useState(false);
  const [pdfOperation, setPdfOperation] = useState(null);
  const [pdfResult, setPdfResult] = useState('');
  const [error, setError] = useState('');
  const [view, setView] = useState('edit');
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [resetSnapshot, setResetSnapshot] = useState(null);
  const formId = useId();
  const workspaceRef = useRef(null);
  const stageRef = useRef(null);
  const pageRef = useRef(null);
  const pdfInputRef = useRef(null);
  const logoInputRef = useRef(null);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const page = pageRef.current;
    const fitPreview = ([{ contentRect }]) => {
      const fitHeight = getComputedStyle(stage).getPropertyValue('--cover-fit-height').trim() === '1';
      const widthScale = contentRect.width / page.offsetWidth;
      const heightScale = fitHeight ? contentRect.height / page.offsetHeight : 1;
      const scale = Math.min(1, widthScale, heightScale);
      stage.style.setProperty('--cover-preview-scale', scale);
    };
    const stageObserver = new ResizeObserver(fitPreview);
    const contentObserver = new ResizeObserver(() => fitCoverContent(page));
    stageObserver.observe(stage);
    contentObserver.observe(page.querySelector('.lab-cover-content-frame'));
    contentObserver.observe(page.querySelector('.lab-cover-content'));
    fitCoverContent(page);
    return () => {
      stageObserver.disconnect();
      contentObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch { /* Storage can be unavailable. */ }
  }, [state, storageKey]);

  const update = (key, value) => {
    setPdfResult('');
    setResetSnapshot(null);
    setState(previous => ({ ...previous, [key]: value }));
  };

  const handleLogoChange = async ({ currentTarget: input }) => {
    const file = input.files[0];
    if (!file) return;
    setReadingLogo(true);
    setPdfResult('');
    setError('');
    try {
      const source = await readLogo(file);
      const image = new Image();
      image.src = source;
      await image.decode();
      setLogo(source);
      setResetSnapshot(null);
    } catch {
      setError('Could not open the logo. Choose a valid image and try again.');
      input.value = '';
    } finally {
      setReadingLogo(false);
    }
  };

  const toggleReset = () => {
    if (resetSnapshot) {
      setState(resetSnapshot.state);
      setLogo(resetSnapshot.logo);
      setResetSnapshot(null);
    } else {
      setResetSnapshot({ state, logo });
      setState(createDefaultState(fields, initialMode, studentName));
      setLogo(LOGO_SRC);
    }
    setPdfResult('');
    setError('');
    logoInputRef.current.value = '';
  };

  const showView = nextView => {
    if (view === nextView) return;
    setView(nextView);
    workspaceRef.current.scrollIntoView({ block: 'start', behavior: 'instant' });
  };

  const exportPdf = async file => {
    setPdfOperation(file ? 'attach' : 'cover');
    setPdfResult('');
    setError('');
    try {
      await saveLabCoverPdf(pageRef.current, file);
      setPdfResult(file ? 'Combined PDF ready.' : 'Cover PDF ready.');
    } catch (error) {
      console.error('Cover PDF export failed:', error);
      setError(error.message || 'Could not save the cover page. Please try again.');
    } finally {
      setPdfOperation(null);
    }
  };

  const handlePdfChange = ({ currentTarget: input }) => {
    const file = input.files[0];
    input.value = '';
    if (file) void exportPdf(file);
  };

  const busy = Boolean(pdfOperation) || readingLogo;

  return (
    <div
      ref={workspaceRef}
      className={`lab-cover-grid${universal ? ' lab-cover-workspace' : ''}`}
      data-view={view}
      style={{ '--cover-action': accentColor }}
    >
      <style href="lab-cover-fonts" precedence="default">{`@import url('${COVER_FONTS}');`}</style>
      {universal && (
        <div role="group" aria-label="Cover builder view" className="lab-cover-view-switch">
          {COVER_VIEWS.map(({ id, target, label, Icon }) => (
            <button key={id} type="button" aria-pressed={view === id} aria-controls={`${formId}-${target}`} onClick={() => showView(id)}>
              <Icon size={17} aria-hidden="true" /> {label}
            </button>
          ))}
          <div className="lab-cover-view-highlight" aria-hidden="true">
            {COVER_VIEWS.map(({ id, label, Icon }) => (
              <span key={id}><Icon size={17} /> {label}</span>
            ))}
          </div>
        </div>
      )}
      <div className="lab-cover-panel">
        <div className="lab-cover-editor" id={`${formId}-editor`}>
          <header className="lab-cover-editor-header">
            <h2>Cover details</h2>
            <button type="button" className="lab-cover-reset" disabled={busy} onClick={toggleReset}>
              {resetSnapshot ? <Undo2 size={15} aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />}
              {resetSnapshot ? 'Undo reset' : 'Reset'}
            </button>
          </header>
          <div className="lab-cover-field-scroll">
            <fieldset className="lab-cover-fields" disabled={busy}>
              {universal && (
                <div className="lab-cover-field">
                  <label htmlFor={`${formId}-mode`}>Cover Page Mode</label>
                  <select id={`${formId}-mode`} className="lab-cover-input" value={state.mode} onChange={e => update('mode', e.target.value)}>
                    <option value="assessment">Assessment</option>
                    <option value="lab">Lab Report</option>
                  </select>
                </div>
              )}
              {fields.map(({ key, label, placeholder, type = 'text' }) => {
                if (!showFooter && (key === 'footL' || key === 'footR')) return null;
                const options = universal ? UNIVERSAL_OPTIONS[key] : undefined;
                const inputProps = {
                  id: `${formId}-${key}`,
                  className: 'lab-cover-input',
                  value: state[key],
                  onChange: e => update(key, e.target.value),
                };
                return (
                  <div className={key === 'title' ? 'lab-cover-field lab-cover-field-title' : 'lab-cover-field'} key={key}>
                    <label htmlFor={inputProps.id}>{label}</label>
                    {options ? (
                      <select {...inputProps}>
                        <option value="" disabled>Select an option</option>
                        {state[key] && !options.includes(state[key]) && <option value={state[key]}>{state[key]}</option>}
                        {options.map(option => <option key={option} value={option}>{option}</option>)}
                      </select>
                    ) : (
                      <input {...inputProps} type={type} placeholder={placeholder} />
                    )}
                  </div>
                );
              })}
              <div className="lab-cover-colors">
                {[['navy', 'Main colour'], ['orange', 'Accent colour']].map(([key, label]) => (
                  <div className="lab-cover-field" key={key}>
                    <label htmlFor={`${formId}-${key}`}>{label}</label>
                    <input id={`${formId}-${key}`} className="lab-cover-input" type="color" value={state[key]} onChange={e => update(key, e.target.value)} />
                  </div>
                ))}
              </div>
              <div className="lab-cover-field">
                <label htmlFor={`${formId}-logo`}>Logo (PNG, JPG or SVG)</label>
                <input ref={logoInputRef} id={`${formId}-logo`} className="lab-cover-logo-input" type="file" accept="image/*" onChange={handleLogoChange} />
                {(readingLogo || logo !== LOGO_SRC) && <p className="lab-cover-logo-note">{readingLogo ? 'Loading logo…' : 'Custom logo active'}</p>}
              </div>
            </fieldset>
          </div>
        </div>
        <div className="lab-cover-action-area">
          <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" disabled={busy} hidden onChange={handlePdfChange} />
          {error && (
            <p className="lab-cover-error lab-cover-feedback" role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>
          )}
          <div role="status">
            {busy && <span className="sr-only">{readingLogo ? 'Loading logo…' : 'Preparing PDF…'}</span>}
            {pdfResult && <p className="lab-cover-feedback lab-cover-success"><CheckCircle2 size={16} aria-hidden="true" />{pdfResult}</p>}
          </div>
          <div className="lab-cover-actions">
            <button type="button" disabled={busy} onClick={() => exportPdf()}>
              {pdfOperation === 'cover' ? <><LoaderCircle size={17} className="lab-cover-spinner" aria-hidden="true" /> Preparing…</> : <><Download size={17} aria-hidden="true" /> Save cover PDF</>}
            </button>
            <button type="button" disabled={busy} onClick={() => pdfInputRef.current.click()}>
              {pdfOperation === 'attach' ? <><LoaderCircle size={17} className="lab-cover-spinner" aria-hidden="true" /> Combining…</> : <><Paperclip size={17} aria-hidden="true" /> Attach to PDF</>}
            </button>
          </div>
        </div>
      </div>
      <div id={`${formId}-preview`} className="lab-cover-preview-pane">
        {universal && (
          <header className="lab-cover-preview-header">
            <h2>Live preview</h2>
            <button type="button" className="lab-cover-reset" aria-haspopup="dialog" onClick={() => setPreviewExpanded(true)}>
              <Maximize2 size={15} aria-hidden="true" /> Expand preview
            </button>
          </header>
        )}
        <div ref={stageRef} className="lab-cover-stage">
          <div className="lab-cover-viewport">
            <CoverPreview pageRef={pageRef} state={state} placeholders={placeholders} logo={logo} showFooter={showFooter} />
          </div>
        </div>
      </div>
      {previewExpanded && (
        <ExpandedCoverPreview state={state} placeholders={placeholders} logo={logo} showFooter={showFooter} onClose={() => setPreviewExpanded(false)} />
      )}
    </div>
  );
}
