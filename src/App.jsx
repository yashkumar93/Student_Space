import React, { useCallback, useState, useEffect, useRef, Suspense, lazy } from 'react';
import { flushSync } from 'react-dom';
import Navbar from './components/Navbar';
import usePresentations from './lib/usePresentations';
import {
  clearStoredStudentSession,
  logoutStudent,
  recordStudentActivity,
  SESSION_IDLE_MS,
  STUDENT_SESSION_STORAGE_KEY,
  readStoredStudentSession,
  saveStoredStudentSession,
  verifyStudentSession,
} from './lib/supabase';

const Hero = lazy(() => import('./components/Hero'));
const StructureSection = lazy(() => import('./components/StructureSection'));
const RequirementsSection = lazy(() => import('./components/RequirementsSection'));
const RubricSection = lazy(() => import('./components/RubricSection'));
const Footer = lazy(() => import('./components/Footer'));
const LandingPage = lazy(() => import('./components/LandingPage'));
import LoginPage from './components/LoginPage';
const StudyChat = lazy(() => import('./components/StudyChat'));
const OnlineClipboardModal = lazy(() => import('./components/OnlineClipboardModal'));
const TrackAssessmentPage = lazy(() => import('./components/TrackAssessmentPage'));
const LabCoverPageBuilder = lazy(() => import('./components/LabCoverPageBuilder'));
const InstructorDashboard = lazy(() => import('./components/InstructorDashboard'));
const ProfilePage = lazy(() => import('./components/ProfilePage'));
const StudentChat = lazy(() => import('./components/StudentChat'));
const QuizList = lazy(() => import('./components/QuizList'));
const PollsPage = lazy(() => import('./components/PollsPage'));
const PresentationsPage = lazy(() => import('./components/PresentationsPage'));
const GitHubGuide = lazy(() => import('./components/GitHubGuide'));
const ScreenshotGuide = lazy(() => import('./components/ScreenshotGuide'));
const GenAiSection = lazy(() => import('./components/GenAiSection'));
const GenAiLabReport = lazy(() => import('./components/GenAiLabReport'));
const WebLabReport = lazy(() => import('./components/WebLabReport'));
const CoverPageBuilder = lazy(() => import('./components/CoverPageBuilder'));

const GuideLoadingFallback = () => (
  <div className="wrap portal-guide-loading" role="status">
    <span>Loading guide…</span>
    <div className="portal-guide-skeleton" aria-hidden="true"><i /><i /><i /></div>
  </div>
);

const pageLoading = <div className="wrap portal-page-intro" role="status"><p>Loading page…</p></div>;

function resolveRouteFromHash(rawHash = '') {
  const hash = rawHash.replace(/^#/, '').toLowerCase().trim();
  if (hash === 'quizzes') return { view: 'quizzes' };
  if (hash === 'profile') return { view: 'profile' };
  if (hash === 'instructor' || hash === 'dashboard') return { view: 'instructor' };
  if (hash === 'student-chat') return { view: 'student-chat' };
  if (hash === 'polls') return { view: 'polls' };
  if (hash === 'presentations') return { view: 'presentations' };
  if (!hash) return { view: 'landing' };
  if (hash === 'github-guide') return { view: 'github-guide' };
  if (hash === 'pdf-guide') return { view: 'pdf-guide' };
  if (hash === 'cover-page-builder') return { view: 'cover-page-builder' };
  if (hash === 'genai-assessment-select') return { view: 'genai-track-select', track: 'genai' };
  if (hash === 'html-css-assessment-select') return { view: 'html-css-track-select', track: 'html-css' };
  if (hash === 'web-lab-report') return { view: 'html-css-track-select', track: 'html-css' };
  if (hash === 'genai-lab-report') return { view: 'genai-track-select', track: 'genai' };
  if (hash === 'genai-assessment-3') return { view: 'genai-track-select', track: 'genai' };
  if (hash === 'genai-assessment-2') return { view: 'genai-track-select', track: 'genai' };
  if (hash === 'genai') return { view: 'genai-track-select', track: 'genai' };
  if (hash === 'html-css') return { view: 'html-css-track-select', track: 'html-css' };
  return null;
}

const subscribeHydration = () => () => {};

export default function App() {
  // Use the same public shell on the server and during hydration.
  const hydrated = React.useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [studentSession, setStudentSession] = useState(null);
  const [checkingSession, setCheckingSession] = useState(() => Boolean(readStoredStudentSession()?.token));
  const studentName = studentSession?.student?.username || '';

  const [theme, setTheme] = useState(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = localStorage.getItem('niat_react_theme');
    if (saved) return saved;
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  useEffect(() => {
    const stored = readStoredStudentSession();
    if (!stored?.token) {
      setCheckingSession(false);
      return;
    }

    let cancelled = false;
    setCheckingSession(true);
    verifyStudentSession(stored.token).then((res) => {
      if (cancelled) return;
      if (res.valid && res.student) {
        const refreshed = {
          token: stored.token,
          student: res.student,
          expiresAt: res.expiresAt || stored.expiresAt || null,
        };
        saveStoredStudentSession(refreshed);
        setStudentSession(refreshed);
      } else {
        clearStoredStudentSession();
        setStudentSession(null);
      }
      setCheckingSession(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!studentSession) return;
    const { token } = studentSession;
    let deadline = Math.min(Date.parse(studentSession.expiresAt) || 0, Date.now() + SESSION_IDLE_MS);
    let expirationTimer;
    let activityTimer;
    let latestActivity = 0;
    let nextSend = 0;
    let sending = false;
    let stopped = false;

    function signOut(revoke) {
      stopped = true;
      setShowClipboardModal(false);
      setStudentSession(null);
      if (revoke) void logoutStudent(token);
    }

    function checkDeadline() {
      clearTimeout(expirationTimer);
      const stored = readStoredStudentSession();
      if (stored && stored.token !== token) return signOut(false);
      if (stored) deadline = Math.max(deadline, Math.min(Date.parse(stored.expiresAt), Date.now() + SESSION_IDLE_MS));
      if (Date.now() >= deadline) return signOut(true);
      expirationTimer = setTimeout(checkDeadline, deadline - Date.now());
    }

    async function sendActivity() {
      activityTimer = undefined;
      if (stopped || sending || !latestActivity) return;
      checkDeadline();
      if (stopped) return;
      const activity = latestActivity;
      latestActivity = 0;
      nextSend = Date.now() + 15000;
      sending = true;
      try {
        const { data, error } = await recordStudentActivity(token, activity);
        if (stopped || error) return;
        if (!data) return signOut(true);
        const stored = readStoredStudentSession();
        if (stored && stored.token !== token) return signOut(false);
        deadline = Math.max(deadline, Date.parse(data), Date.parse(stored?.expiresAt) || 0);
        saveStoredStudentSession({ ...studentSession, expiresAt: new Date(deadline).toISOString() });
        checkDeadline();
      } finally {
        sending = false;
        if (!stopped && latestActivity) scheduleActivity();
      }
    }

    function scheduleActivity() {
      if (!sending && activityTimer === undefined) {
        activityTimer = setTimeout(sendActivity, Math.max(0, nextSend - Date.now()));
      }
    }

    function onActivity(event) {
      if (stopped || !event.isTrusted || document.hidden) return;
      if (Date.now() >= deadline) checkDeadline();
      if (stopped) return;
      latestActivity = Date.now();
      scheduleActivity();
    }

    function onStorage(event) {
      if (event.key !== STUDENT_SESSION_STORAGE_KEY && event.key !== null) return;
      if (!readStoredStudentSession()) return signOut(false);
      checkDeadline();
    }

    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove', 'input'];
    checkDeadline();
    events.forEach(type => window.addEventListener(type, onActivity, { passive: true, capture: true }));
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', checkDeadline);
    return () => {
      stopped = true;
      clearTimeout(expirationTimer);
      clearTimeout(activityTimer);
      events.forEach(type => window.removeEventListener(type, onActivity, true));
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', checkDeadline);
    };
  }, [studentSession]);

  // selectedTrack: 'html-css' | 'genai' — remembered when on track-select view
  const [selectedAssessment, setSelectedAssessment] = useState(1);

  const [selectedTrack, setSelectedTrack] = useState(() => {
    if (typeof window !== 'undefined') {
      const resolved = resolveRouteFromHash(window.location.hash);
      if (resolved?.track) return resolved.track;
      if (window.location.hash.includes('genai')) return 'genai';
    }
    return 'html-css';
  });

  const [currentView, setCurrentView] = useState(() => {
    if (typeof window !== 'undefined') {
      const resolved = resolveRouteFromHash(window.location.hash);
      if (resolved?.view) return resolved.view;
    }
    return 'landing';
  });
  const [coverReturnTrack, setCoverReturnTrack] = useState(null);
  const appRef = useRef(null);
  const presentations = usePresentations(currentView === 'quizzes' ? null : studentSession?.token, currentView === 'presentations');
  const [playing, setPlaying] = useState(false);
  const [introPending, setIntroPending] = useState(true);
  const [clipboardMounted, setClipboardMounted] = useState(false);
  const previousView = useRef(currentView);
  const finishIntro = useCallback(() => setIntroPending(false), []);

  useEffect(() => {
    if (!studentSession) setIntroPending(true);
    else if (currentView !== 'landing') setIntroPending(false);
  }, [studentSession, currentView]);

  const showWorkspaceIntro = introPending && Boolean(studentSession) && currentView === 'landing';

  useEffect(() => {
    if (previousView.current === currentView) return;
    previousView.current = currentView;
    appRef.current?.querySelector('main')?.focus({ preventScroll: true });
  }, [currentView]);

  useEffect(() => {
    const handleHash = () => {
      if (playing && studentSession) {
        history.replaceState(null, '', '#quizzes');
        return;
      }
      const resolved = resolveRouteFromHash(window.location.hash);
      if (!resolved) return; // Ignore in-page section anchors like #top or #lab-overview
      if (resolved.track) setSelectedTrack(resolved.track);
      if (resolved.assessment) setSelectedAssessment(resolved.assessment);
      setCurrentView(resolved.view);
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [playing, studentSession]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('niat_react_theme', theme);
    } catch (e) { }
  }, [theme]);

  const handleLoginSuccess = (session) => {
    setStudentSession(session);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleLogout = () => {
    const token = studentSession?.token;
    setShowClipboardModal(false);
    setClipboardMounted(false);
    setStudentSession(null);
    void logoutStudent(token);
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof document.startViewTransition !== 'function') {
      setTheme(nextTheme);
      return;
    }

    const root = document.documentElement;
    root.dataset.themeTransition = 'blinds';
    const transition = document.startViewTransition(() => {
      flushSync(() => setTheme(nextTheme));
    });
    transition.finished.finally(() => {
      delete root.dataset.themeTransition;
    });
  };

  const handleOpenCoverPageBuilder = () => {
    setCoverReturnTrack(currentView.endsWith('-track-select') ? selectedTrack : null);
    setCurrentView('cover-page-builder');
    window.location.hash = 'cover-page-builder';
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenInstructor = () => {
    if (studentSession?.student?.can_manage_links !== true) return;
    setCurrentView('instructor');
    window.location.hash = 'instructor';
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleSelectTrack = (track) => {
    if (track === 'assignment' || track === 'html-css') {
      setSelectedTrack('html-css');
      setCurrentView('html-css-track-select');
      window.location.hash = 'html-css-assessment-select';
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (track === 'genai') {
      setSelectedTrack('genai');
      setCurrentView('genai-track-select');
      window.location.hash = 'genai-assessment-select';
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  // Called from TrackAssessmentPage when a specific assessment card is clicked
  const handleSelectAssessment = (track, assessmentNumber) => {
    if (track === 'html-css' && (assessmentNumber === 'lab' || assessmentNumber === 'lab-report')) {
      setSelectedTrack('html-css');
      setCurrentView('web-lab-report');
      window.location.hash = 'web-lab-report';
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (track === 'genai' && (assessmentNumber === 'lab' || assessmentNumber === 'lab-report')) {
      setSelectedTrack('genai');
      setCurrentView('genai-lab-report');
      window.location.hash = 'genai-lab-report';
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    setSelectedAssessment(assessmentNumber);
    if (track === 'html-css') {
      if (assessmentNumber !== 1) return; // Only assessment 1 active for html-css
      setCurrentView('assignment');
      window.location.hash = 'html-css';
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (track === 'genai' && assessmentNumber === 1) {
      setCurrentView('genai');
      window.location.hash = 'genai';
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  // Back from assessment page → track selection page
  const handleBackToTrackSelect = () => {
    if (selectedTrack === 'genai') {
      setCurrentView('genai-track-select');
      window.location.hash = 'genai-assessment-select';
    } else {
      setCurrentView('html-css-track-select');
      window.location.hash = 'html-css-assessment-select';
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const [guideReturnTrack, setGuideReturnTrack] = useState('assignment');
  const [showClipboardModal, setShowClipboardModal] = useState(false);

  const handleOpenGithubGuide = (origin = 'assignment') => {
    setGuideReturnTrack(origin);
    setCurrentView('github-guide');
    window.location.hash = 'github-guide';
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleOpenPdfGuide = (origin = 'assignment') => {
    setGuideReturnTrack(origin);
    setCurrentView('pdf-guide');
    window.location.hash = 'pdf-guide';
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleBackToAssignment = () => {
    if (guideReturnTrack === 'landing') {
      handleBackToLanding();
      return;
    }
    if (guideReturnTrack === 'genai') {
      setCurrentView('genai');
      window.location.hash = 'genai';
    } else {
      setCurrentView('assignment');
      window.location.hash = 'html-css';
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleBackToLanding = () => {
    setCurrentView('landing');
    if (window.location.hash) {
      window.location.hash = '';
      history.replaceState(null, '', window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const guideTrack = guideReturnTrack === 'genai' ? 'genai' : 'assignment';
  const guideBackLabel = guideReturnTrack === 'landing' ? 'Back to workspace' : 'Back to assessments';
  const openClipboardModal = useCallback(() => {
    setClipboardMounted(true);
    setShowClipboardModal(true);
  }, []);

  const navigationActions = {
    canManageLinks: studentSession?.student?.can_manage_links === true,
    onOpenInstructor: handleOpenInstructor,
    onOpenClipboard: ['quizzes', 'presentations'].includes(currentView) ? undefined : openClipboardModal,
  };

  return (
    <div
      ref={appRef}
      className="app-container"
      onPointerDownCapture={event => event.currentTarget.removeAttribute('data-keyboard-input')}
      onKeyDownCapture={event => event.currentTarget.setAttribute('data-keyboard-input', '')}
      onClickCapture={event => {
        if (event.detail === 0) event.currentTarget.setAttribute('data-keyboard-input', '');
      }}
    >
      {hydrated && checkingSession ? (
        <div className="portal-auth-loading" role="status" aria-live="polite">
          <div className="portal-auth-loading-inner">
            <span>Verifying your session…</span>
          </div>
        </div>
      ) : !studentSession ? (
        <Suspense fallback={<div className="portal-auth-loading" role="status" aria-live="polite"><div className="portal-auth-loading-inner"><span>Loading sign in…</span></div></div>}>
          <LoginPage
            onLoginSuccess={handleLoginSuccess}
            theme={hydrated ? theme : 'light'}
            onToggleTheme={toggleTheme}
          />
        </Suspense>
      ) : currentView === 'quizzes' ? (
        <>
          {!playing && <Navbar {...navigationActions} onBackToHome={handleBackToLanding} onBackToAssignment={handleBackToLanding}
            backLabel="Workspace" studentName={studentName}
            theme={theme} onToggleTheme={toggleTheme} />}
          <Suspense fallback={pageLoading}>
            <QuizList key={studentSession.token} session={studentSession} onPlaying={setPlaying} onExpired={handleLogout} />
          </Suspense>
        </>
      ) : currentView === 'presentations' ? (
        <>
          <Navbar {...navigationActions} onBackToHome={handleBackToLanding} onBackToAssignment={handleBackToLanding}
            backLabel="Workspace" studentName={studentName}
            theme={theme} onToggleTheme={toggleTheme} />
          <Suspense fallback={pageLoading}>
            <PresentationsPage key={studentSession.token} session={studentSession} {...presentations} />
          </Suspense>
        </>
      ) : currentView === 'student-chat' || currentView === 'polls' ? (
        <>
          <Navbar {...navigationActions} onBackToHome={handleBackToLanding} onBackToAssignment={handleBackToLanding}
            backLabel="Workspace" studentName={studentName}
            theme={theme} onToggleTheme={toggleTheme} />
          <Suspense fallback={pageLoading}>
            {currentView === 'polls'
              ? <PollsPage key={studentSession.token} session={studentSession} onExpired={handleLogout} />
              : <StudentChat key={studentSession.token} session={studentSession} onExpired={handleLogout} />}
          </Suspense>
        </>
      ) : currentView === 'profile' ? (
        <>
          <Navbar {...navigationActions} onBackToHome={handleBackToLanding} onBackToAssignment={handleBackToLanding}
            backLabel="Workspace" studentName={studentName} theme={theme} onToggleTheme={toggleTheme} />
          <Suspense fallback={pageLoading}>
            <ProfilePage key={studentSession.token} session={studentSession} onLogout={handleLogout}
              onSave={changes => {
                const stored = readStoredStudentSession();
                if (stored?.token !== studentSession.token) return;
                const updated = { ...stored, student: { ...stored.student, ...changes } };
                saveStoredStudentSession(updated);
                setStudentSession(updated);
              }} />
          </Suspense>
        </>
      ) : currentView === 'instructor' ? (
        <>
          <Navbar {...navigationActions} onBackToHome={handleBackToLanding} backLabel="Workspace" studentName={studentName}
            theme={theme} onToggleTheme={toggleTheme} />
          <Suspense fallback={pageLoading}>
            <InstructorDashboard session={studentSession} onLogout={handleLogout} />
          </Suspense>
        </>
      ) : currentView === 'landing' ? (
        <Suspense fallback={pageLoading}>
          <LandingPage
            {...navigationActions}
            showIntro={showWorkspaceIntro}
            introRootRef={appRef}
            onIntroFinish={finishIntro}
            onOpenCoverPageBuilder={handleOpenCoverPageBuilder}
            studentName={studentName}
            sessionToken={studentSession?.token}
            onSessionExpired={handleLogout}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </Suspense>
      ) : currentView === 'cover-page-builder' ? (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssessments={coverReturnTrack ? () => handleSelectTrack(coverReturnTrack) : handleBackToLanding}
            backLabel={coverReturnTrack ? 'Back to course' : 'Back to workspace'}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" className="portal-builder" tabIndex={-1}>
            <div className="wrap">
              <header className="portal-page-intro motion-reveal">
                <h1>Cover Page Builder</h1>
                <p>Create an A4 cover for an assessment or lab report.</p>
              </header>
              <Suspense fallback={pageLoading}>
                <LabCoverPageBuilder
                  studentName={studentName}
                  storageKey="universal-cover-v5"
                  defaultSubject={coverReturnTrack === 'genai' ? 'Building LLM Applications' : 'Frontend Development'}
                  defaultTitle="Assessment Cover Page"
                  titlePlaceholder="e.g., Assessment Cover Page"
                  defaultTag="Assessment 1"
                  defaultSemester="Semester 2"
                  accentColor="var(--color-accent-solid)"
                  universal
                  initialMode="assessment"
                  showFooter={false}
                />
              </Suspense>
            </div>
          </main>
        </>
      ) : currentView === 'html-css-track-select' || currentView === 'genai-track-select' ? (
        <Suspense fallback={pageLoading}>
          <TrackAssessmentPage
            key={studentSession.token + selectedTrack}
            token={studentSession.token}
            {...navigationActions}
            track={selectedTrack}
            studentName={studentName}
            onSelectAssessment={(num) => handleSelectAssessment(selectedTrack, num)}
            onBackToLanding={handleBackToLanding}
            onOpenCoverPageBuilder={handleOpenCoverPageBuilder}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </Suspense>
      ) : currentView === 'github-guide' ? (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssignment={handleBackToAssignment}
            backLabel={guideBackLabel}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" tabIndex={-1}>
            <Suspense fallback={<GuideLoadingFallback />}>
              <GitHubGuide
                onBackToAssignment={handleBackToAssignment}
                studentName={studentName}
                initialTrack={guideTrack}
                backLabel={guideBackLabel}
              />
            </Suspense>
          </main>
          <Suspense fallback={pageLoading}>
            <Footer
              onBackToHome={handleBackToLanding}
              studentName={studentName}
            />
          </Suspense>
        </>
      ) : currentView === 'pdf-guide' ? (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssignment={handleBackToAssignment}
            backLabel={guideBackLabel}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" tabIndex={-1}>
            <Suspense fallback={<GuideLoadingFallback />}>
              <ScreenshotGuide
                onBackToAssignment={handleBackToAssignment}
                studentName={studentName}
                track={guideTrack}
                backLabel={guideBackLabel}
              />
            </Suspense>
          </main>
          <Suspense fallback={null}>
            <Footer
              onBackToHome={handleBackToLanding}
              studentName={studentName}
            />
          </Suspense>
        </>
      ) : currentView === 'web-lab-report' ? (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssessments={handleBackToTrackSelect}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" tabIndex={-1}>
            <Suspense fallback={pageLoading}>
              <WebLabReport studentName={studentName} onBackToAssessments={handleBackToTrackSelect} />
            </Suspense>
          </main>
          <Suspense fallback={null}>
            <Footer
              onBackToHome={handleBackToLanding}
              studentName={studentName}
            />
          </Suspense>
        </>
      ) : currentView === 'genai-lab-report' ? (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssessments={handleBackToTrackSelect}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" tabIndex={-1}>
            <Suspense fallback={pageLoading}>
              <GenAiLabReport studentName={studentName} onBackToAssessments={handleBackToTrackSelect} />
            </Suspense>
          </main>
          <Suspense fallback={null}>
            <Footer
              onBackToHome={handleBackToLanding}
              studentName={studentName}
            />
          </Suspense>
        </>
      ) : currentView === 'genai' ? (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssessments={handleBackToTrackSelect}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" tabIndex={-1}>
            <Suspense fallback={pageLoading}>
              <GenAiSection
                studentName={studentName}
                onBackToHome={handleBackToLanding}
                onBackToAssessments={handleBackToTrackSelect}
                onOpenGithubGuide={() => handleOpenGithubGuide('genai')}
                onOpenPdfGuide={() => handleOpenPdfGuide('genai')}
                assessmentNumber={selectedAssessment}
              />
            </Suspense>
          </main>
          <Suspense fallback={null}>
            <Footer
              onBackToHome={handleBackToLanding}
              studentName={studentName}
            />
          </Suspense>
        </>
      ) : (
        <>
          <Navbar {...navigationActions}
            onBackToHome={handleBackToLanding}
            onBackToAssessments={handleBackToTrackSelect}
            studentName={studentName}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          <main id="top" tabIndex={-1}>
            <Suspense fallback={pageLoading}>
              <Hero
                onBackToHome={handleBackToLanding}
                onBackToAssessments={handleBackToTrackSelect}
                studentName={studentName}
                assessmentNumber={selectedAssessment}
              />
              <StructureSection
                studentName={studentName}
              />
              <RequirementsSection
                onOpenGithubGuide={handleOpenGithubGuide}
                onOpenPdfGuide={handleOpenPdfGuide}
                studentName={studentName}
              />
              <RubricSection />

              {/* Cover Page Builder */}
              <section style={{ scrollMarginTop: '6rem' }} id="cover-page-builder-section">
                <div className="wrap">
                  <CoverPageBuilder studentName={studentName} track="html-css" assessmentNumber={selectedAssessment} />
                </div>
              </section>

              <section id="submission-form"><div className="wrap submission-card">
                <h2>Submit your portfolio</h2>
                <a className="btn btn-primary" href="#html-css-assessment-select">View assignment forms</a>
              </div></section>
            </Suspense>
          </main>
          <Suspense fallback={null}>
            <Footer
              onBackToHome={handleBackToLanding}
              studentName={studentName}
            />
          </Suspense>
        </>
      )}

      {/* Global Realtime Online Clipboard Modal */}
      {studentSession && !['student-chat','presentations','quizzes'].includes(currentView) && !showClipboardModal && (
        <Suspense fallback={null}>
          <StudyChat key={studentSession.token} token={studentSession.token} />
        </Suspense>
      )}
      {studentSession && !['presentations','quizzes'].includes(currentView) && (clipboardMounted || showClipboardModal) && (
        <Suspense fallback={null}>
          <OnlineClipboardModal
            isOpen={showClipboardModal}
            onClose={() => setShowClipboardModal(false)}
            studentName={studentName}
            canManageLinks={studentSession.student?.can_manage_links === true}
            sessionToken={studentSession?.token}
            onSessionExpired={handleLogout}
          />
        </Suspense>
      )}
    </div>
  );
}
