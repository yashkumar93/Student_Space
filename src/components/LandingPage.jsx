import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowRight, Braces, FileText, PanelsTopLeft } from 'lucide-react';
import Navbar from './Navbar';
import {
  fetchDbLinks,
  isStudentAuthError,
  isSupabaseConfigured,
  subscribeToClipboardBroadcast,
} from '../lib/supabase';

const COURSES = [
  { id: 'btn-html-css-track', track: 'assignment', label: 'Frontend Development', icon: PanelsTopLeft },
  { id: 'btn-genai-track', track: 'genai', label: 'LLM Applications', icon: Braces },
];

const HEADLINE = 'Your assignment\nworkspace.';
const BANDS = ['cover', 'chat', 'polls', 'presentations', 'quizzes'];
const SideRays = lazy(() => import('./SideRays'));

export default function LandingPage({
  showIntro,
  onSelectTrack,
  onOpenCoverPageBuilder,
  onOpenClipboard,
  studentName,
  sessionToken,
  onSessionExpired,
  theme,
  onToggleTheme,
  canManageLinks,
  onOpenInstructor,
}) {
  const [clipboardCount, setClipboardCount] = useState(0);
  const [hasNewDrop, setHasNewDrop] = useState(false);
  const name = studentName?.toLowerCase() === 'yash@niat.in' ? 'yash' : studentName;

  useEffect(() => {
    if (!isSupabaseConfigured || !sessionToken) {
      setClipboardCount(0);
      return;
    }
    let active = true;
    let noticeTimer;
    let requestId = 0;

    async function refreshCount() {
      const request = ++requestId;
      const { data, error } = await fetchDbLinks(sessionToken);
      if (!active || request !== requestId) return;
      if (isStudentAuthError(error)) {
        onSessionExpired?.();
        return;
      }
      if (data) setClipboardCount(data.length);
    }

    function handleNewDrop(payload) {
      if (payload?.action === 'insert') {
        setHasNewDrop(true);
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => setHasNewDrop(false), 4000);
      }
      void refreshCount();
    }

    void refreshCount();
    const unsubscribeBroadcast = subscribeToClipboardBroadcast(handleNewDrop);
    return () => {
      active = false;
      clearTimeout(noticeTimer);
      unsubscribeBroadcast();
    };
  }, [sessionToken]);

  return (
    <>
      <Navbar
        studentName={name}
        theme={theme}
        onToggleTheme={onToggleTheme}
        clipboardCount={clipboardCount}
        hasNewDrop={hasNewDrop}
        onOpenClipboard={() => {
          setHasNewDrop(false);
          onOpenClipboard();
        }}
        canManageLinks={canManageLinks}
        onOpenInstructor={onOpenInstructor}
      />
      <main className="classroom-home" tabIndex={-1}>
        {showIntro && (
          <div className="workspace-wipe" aria-hidden="true">
            {BANDS.map(color => <span key={color} style={{ background: `var(--workspace-${color})` }} />)}
          </div>
        )}
        <section className="classroom-intro" aria-labelledby="workspace-heading">
          <Suspense fallback={null}>
            <SideRays
              className="workspace-side-rays"
              rayColor1="#FFC46B"
              rayColor2="#96c8ff"
              origin="top-right"
              speed={2.5}
              intensity={1.5}
              spread={2}
              density={8}
              sharpness={0.72}
              falloff={1.15}
              followMouse
              lightMode={theme !== 'dark'}
              opacity={theme === 'dark' ? 0.9 : 0.72}
              maxDevicePixelRatio={1.25}
            />
          </Suspense>
          <h1 id="workspace-heading" aria-label={HEADLINE.replace('\n', ' ')}>
            {showIntro ? Array.from(HEADLINE, (letter, index) => (
              letter === '\n' ? <br key={index} /> :
                <span className="workspace-letter" aria-hidden="true" key={index}>{letter}</span>
            )) : HEADLINE}
          </h1>
          <p>Explore your courses, prepare a cover page, and get your next submission ready.</p>
          <div className="workspace-actions">
            <button type="button" className="portal-cover-link" id="btn-cover-page-builder" onClick={onOpenCoverPageBuilder}>
              <FileText size={19} aria-hidden="true" />
              Cover Page Builder
            </button>
            <a className="portal-cover-link" href="#student-chat">Student chat <ArrowRight size={17} /></a>
          </div>
          <div className="workspace-secondary-actions">
            <a className="polls-entry" href="#polls">Class polls <ArrowRight size={17} /></a>
            <a className="polls-entry" href="#presentations">Presentations <ArrowRight size={17} /></a>
            <a className="polls-entry" href="#quizzes">Quizzes <ArrowRight size={17} /></a>
          </div>
        </section>

        <section className="course-shelf" aria-labelledby="courses-heading">
          <h2 id="courses-heading">Course tracks</h2>
          <div className="course-tiles">
            {COURSES.map(({ id, track, label, icon: Icon }) => (
              <button type="button" key={id} id={id} className="portal-course" onClick={() => onSelectTrack(track)}>
                <span className="portal-course-icon"><Icon size={23} aria-hidden="true" /></span>
                <span className="portal-course-label">
                  <strong>{label}</strong>
                  <span>Theory and lab assessments</span>
                </span>
                <ArrowRight className="portal-course-arrow" size={20} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
