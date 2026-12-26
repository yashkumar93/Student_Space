import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowRight, FileText } from 'lucide-react';
import Navbar from './Navbar';
import TechText from './TechText';
import useWorkspaceIntro from '../lib/useWorkspaceIntro';
import {
  fetchDbLinkCount,
  isStudentAuthError,
  isSupabaseConfigured,
  subscribeToClipboardBroadcast,
} from '../lib/supabase';

const HEADLINE = 'Your assignment\nworkspace.';
const BANDS = ['cover', 'chat', 'polls', 'presentations', 'quizzes'];
const STAR_COLORS = ['#96c8ff', '#b7aae7', '#ffc46b', '#f5f4ff'];
const Galaxy = lazy(() => import('./Galaxy'));

export default function LandingPage({
  showIntro,
  introRootRef,
  onIntroFinish,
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
  useWorkspaceIntro(introRootRef, Boolean(showIntro), onIntroFinish);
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
      const { data, error } = await fetchDbLinkCount(sessionToken);
      if (!active || request !== requestId) return;
      if (isStudentAuthError(error)) {
        onSessionExpired?.();
        return;
      }
      if (!error) setClipboardCount(data);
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
            <Galaxy
              className="workspace-galaxy"
              aria-hidden="true"
              starColors={STAR_COLORS}
              mouseInteraction={false}
              clickWarp={false}
              intro={showIntro}
              lightMode={theme !== 'dark'}
              opacity={theme === 'dark' ? 0.85 : 0.65}
              dpr={1}
            />
          </Suspense>
          <h1 id="workspace-heading" aria-label={HEADLINE.replace('\n', ' ')}>
            <TechText text={HEADLINE} aria-hidden="true" />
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

      </main>
    </>
  );
}
