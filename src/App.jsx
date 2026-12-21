import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import StructureSection from './components/StructureSection';
import RequirementsSection from './components/RequirementsSection';
import RubricSection from './components/RubricSection';
import Footer from './components/Footer';
import LandingPage from './components/LandingPage';
import LoginPage from './components/LoginPage';
import StudyChat from './components/StudyChat';
import OnlineClipboardModal from './components/OnlineClipboardModal';
import TrackAssessmentPage from './components/TrackAssessmentPage';
import LabCoverPageBuilder from './components/LabCoverPageBuilder';
import InstructorDashboard from './components/InstructorDashboard';
import usePresentations from './lib/usePresentations';
import useWorkspaceIntro from './lib/useWorkspaceIntro';
import installClickFeedback from './lib/clickFeedback';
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

export default function App() {
  useEffect(installClickFeedback, []);
  const [studentSession, setStudentSession] = useState(null);
  const [checkingSession, setCheckingSession] = useState(() => Boolean(readStoredStudentSession()?.token));
  const studentName = studentSession?.student?.username || '';

  const [theme, setTheme] = useState(() => {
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
  const previousView = useRef(currentView);
  const showWorkspaceIntro = useWorkspaceIntro(appRef, Boolean(studentSession), currentView);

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
    setStudentSession(null);
    void logoutStudent(token);
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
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
  const navigationActions = {
    canManageLinks: studentSession?.student?.can_manage_links === true,
    onOpenInstructor: handleOpenInstructor,
    onOpenClipboard: ['quizzes', 'presentations'].includes(currentView) ? undefined : () => setShowClipboardModal(true),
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
      {checkingSession ? (
        <div className="portal-auth-loading" role="status" aria-live="polite">
          <div className="portal-auth-loading-inner">
            <span>Verifying your session…</span>
          </div>
        </div>
      ) : !studentSession ? (
        <LoginPage
          onLoginSuccess={handleLoginSuccess}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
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
          <InstructorDashboard session={studentSession} onLogout={handleLogout} />
        </>
      ) : currentView === 'landing' ? (
        <LandingPage
          {...navigationActions}
          showIntro={showWorkspaceIntro}
          onSelectTrack={handleSelectTrack}
          onOpenCoverPageBuilder={handleOpenCoverPageBuilder}
          studentName={studentName}
          sessionToken={studentSession?.token}
          onSessionExpired={handleLogout}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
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
            </div>
          </main>
        </>
      ) : currentView === 'html-css-track-select' || currentView === 'genai-track-select' ? (
        <TrackAssessmentPage
          {...navigationActions}
          track={selectedTrack}
          studentName={studentName}
          onSelectAssessment={(num) => handleSelectAssessment(selectedTrack, num)}
          onBackToLanding={handleBackToLanding}
          onOpenCoverPageBuilder={handleOpenCoverPageBuilder}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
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
          <Footer
            onBackToHome={handleBackToLanding}
            studentName={studentName}
          />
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
          <Footer
            onBackToHome={handleBackToLanding}
            studentName={studentName}
          />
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
          <Footer
            onBackToHome={handleBackToLanding}
            studentName={studentName}
          />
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
          <Footer
            onBackToHome={handleBackToLanding}
            studentName={studentName}
          />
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
          <Footer
            onBackToHome={handleBackToLanding}
            studentName={studentName}
          />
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
                <Suspense fallback={pageLoading}>
                  <CoverPageBuilder studentName={studentName} track="html-css" assessmentNumber={selectedAssessment} />
                </Suspense>
              </div>
            </section>

            {/* Official Google Form Submission Action */}
            <section id="submission-form" style={{ scrollMarginTop: '6rem' }}>
              <div className="wrap">
                <div className="submission-card">
                  <div className="pill" style={{ marginBottom: '1rem', width: 'fit-content' }}>
                    <span>Final Step · Official Submission</span>
                  </div>
                  <h2 style={{ fontSize: 'clamp(1.5rem, 3vw, 2.25rem)', marginBottom: '0.75rem', fontWeight: 700 }}>
                    Ready to submit your portfolio?
                  </h2>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: '1rem', lineHeight: 1.6, maxWidth: '64ch', marginBottom: '2rem' }}>
                    Make sure you have completed all 3 requirements before opening the submission form: your live deployed portfolio URL, your public GitHub repository link, and your exported full-page screenshot PDF.
                  </p>

                  <div className="submission-checklist-preview">
                    <div className="sub-check-pill">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>1. Live Deployment URL</span>
                    </div>
                    <div className="sub-check-pill">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>2. Public GitHub Repo URL</span>
                    </div>
                    <div className="sub-check-pill">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>3. Full-Page Screenshot PDF</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBlockStart: '2rem' }}>
                    <a
                      href="https://forms.gle/1wHqKKibLkC69xBJ7"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary"
                      id="btn-open-google-form"
                      style={{
                        minHeight: '48px',
                        paddingInline: '28px',
                        fontSize: '1rem',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.625rem',
                        textDecoration: 'none',
                      }}
                    >
                      <span style={{ color: 'inherit', fontWeight: 600 }}>Open Google Form</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'inherit' }}>
                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                        <polyline points="15 3 21 3 21 9"></polyline>
                        <line x1="10" y1="14" x2="21" y2="3"></line>
                      </svg>
                    </a>
                    <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-tertiary)' }}>
                      Opens Google Form in a new tab
                    </span>
                  </div>

                  <div style={{ marginTop: '2.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--color-border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
                    <button
                      type="button"
                      onClick={handleBackToTrackSelect}
                      className="btn-icon"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        padding: '8px 16px',
                        fontSize: '0.875rem',
                        fontWeight: 600,
                        color: 'var(--color-text-secondary)',
                        borderRadius: '8px',
                        border: '1px solid var(--color-border-default)',
                        background: 'var(--color-bg-surface)',
                        cursor: 'pointer'
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="19" y1="12" x2="5" y2="12"></line>
                        <polyline points="12 19 5 12 12 5"></polyline>
                      </svg>
                      <span>Choose Another Assessment</span>
                    </button>
                    <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-tertiary)' }}>
                      Want to switch tasks? Return to the assessment dashboard.
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </main>
          <Footer
            onBackToHome={handleBackToLanding}
            studentName={studentName}
          />
        </>
      )}

      {/* Global Realtime Online Clipboard Modal */}
      {studentSession && !['student-chat','presentations','quizzes'].includes(currentView) && !showClipboardModal && <StudyChat key={studentSession.token} token={studentSession.token} />}
      {studentSession && !['presentations','quizzes'].includes(currentView) && (
        <OnlineClipboardModal
          isOpen={showClipboardModal}
          onClose={() => setShowClipboardModal(false)}
          studentName={studentName}
          canManageLinks={studentSession.student?.can_manage_links === true}
          sessionToken={studentSession?.token}
          onSessionExpired={handleLogout}
        />
      )}
    </div>
  );
}
