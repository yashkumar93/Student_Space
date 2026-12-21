import React from 'react';
import { ArrowRight, BookOpen, FileText, FlaskConical } from 'lucide-react';
import Navbar from './Navbar';

const createAssessments = count => Array.from({ length: count }, (_, index) => ({
  number: index + 1,
  label: `Assessment ${index + 1}`,
  available: false,
}));

const THEORY = createAssessments(4);
const LAB = createAssessments(3);

export default function TrackAssessmentPage({
  track, studentName, onSelectAssessment, onBackToLanding, onOpenCoverPageBuilder, onOpenClipboard, theme, onToggleTheme,
  canManageLinks, onOpenInstructor,
}) {
  const trackLabel = track === 'genai' ? 'LLM Applications' : 'Frontend Development';
  const sections = [
    { id: 'theory', label: 'Theory', icon: BookOpen, items: THEORY },
    {
      id: 'lab', label: 'Lab', icon: FlaskConical,
      items: [...LAB, { number: 'lab', label: `${trackLabel} Lab Report`, available: false }],
    },
  ];

  return (
    <>
      <Navbar
        onBackToHome={onBackToLanding}
        studentName={studentName}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenClipboard={onOpenClipboard}
        canManageLinks={canManageLinks}
        onOpenInstructor={onOpenInstructor}
      />
      <main className="wrap portal-track" tabIndex={-1}>
        <header key={track} className="portal-page-intro motion-reveal">
          <h1>{trackLabel}</h1>
          <p>Assessment briefs and lab reports will appear here when they’re published.</p>
        </header>
        <div className="portal-track-sections">
          {sections.map(({ id, label, icon: Icon, items }) => (
            <section className="portal-assessments" key={id} aria-labelledby={`${id}-heading`}>
              <h2 id={`${id}-heading`}><Icon size={21} aria-hidden="true" />{label}</h2>
              <ul>
                {items.map(({ number, label: itemLabel, available }) => (
                  <li key={number}>
                    {available ? (
                      <button type="button" className="portal-assessment-row" onClick={() => onSelectAssessment(number)}>
                        {itemLabel}<ArrowRight size={17} aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="portal-assessment-row"><span>{itemLabel}</span><span className="portal-assessment-status">Coming soon</span></div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <button type="button" className="portal-inline-action" onClick={onOpenCoverPageBuilder}>
          <FileText size={18} aria-hidden="true" /> Cover Page Builder <ArrowRight size={16} aria-hidden="true" />
        </button>
      </main>
    </>
  );
}
