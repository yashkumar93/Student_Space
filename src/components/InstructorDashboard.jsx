import { toast } from '@/components/ui/toast';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3, BookOpen, Check, ChevronRight, ClipboardList, Clock3,
  FilePlus2, GraduationCap, LayoutDashboard, LoaderCircle, Plus, Search,
  Users, ListChecks, Edit3, Trash2,
} from 'lucide-react';
import {
  fetchInstructorDashboard,
  isStudentAuthError,
} from '../lib/supabase';

import AssignmentEditor from './AssignmentEditor';
import AssignmentReview from './AssignmentReview';
import AssessmentEditForm from './AssessmentEditForm';
import { assignmentRpc } from '../lib/assignments';
import './Assignments.css';

function formatDate(value) {
  if (!value) return 'No deadline';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'No deadline' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function displayName(username = '') {
  return username.toLowerCase() === 'yash@niat.in' ? 'yash' : username.split('@')[0] || 'instructor';
}

export default function InstructorDashboard({ session, onLogout }) {
  const [data, setData] = useState({ instructor: null, students: [], assessments: [], resourceCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setError('');
    const result = await fetchInstructorDashboard(session.token);
    if (isStudentAuthError(result.error)) return onLogout?.();
    if (result.error) setError(result.error.message || 'The dashboard could not be loaded.');
    if (result.data) setData(result.data);
    setLoading(false);
  }

  useEffect(() => { void loadDashboard(); }, [session.token]);

  const published = data.assessments.filter(item => item.status === 'published').length;
  const drafts = data.assessments.filter(item => item.status === 'draft').length;
  const filteredStudents = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return data.students;
    return data.students.filter(student => [student.username, student.roll_number].filter(Boolean).some(value => value.toLowerCase().includes(needle)));
  }, [data.students, query]);

  return (
    <main className="instructor-dashboard wrap" tabIndex={-1}>
      <header className="instructor-hero motion-reveal">
        <div>
          <span className="instructor-kicker"><LayoutDashboard size={15} /> Instructor workspace</span>
          <h1>Good morning, {displayName(session.student?.username)}.</h1>
          <p>Manage your learners, publish assessment briefs, and keep the class moving.</p>
        </div>
        <button type="button" className="instructor-primary-action" onClick={() => setShowForm(true)}>
          <FilePlus2 size={18} /> Add assessment
        </button>
      </header>

      <nav className="instructor-tabs" aria-label="Instructor dashboard sections">
        {[
          ['overview', LayoutDashboard, 'Overview'],
          ['assessments', ClipboardList, 'Assessments'],
          ['students', Users, 'Students'],
          ['quizzes', ListChecks, 'Quizzes'],
        ].map(([id, Icon, label]) => (
          <button type="button" key={id} className={activeTab === id ? 'is-active' : ''} onClick={() => id === 'quizzes' ? window.location.hash = 'quizzes' : setActiveTab(id)}>
            <Icon size={17} /> {label}
          </button>
        ))}
      </nav>

      {error && <div className="instructor-alert" role="alert">{error} <button type="button" onClick={loadDashboard}>Try again</button></div>}

      {loading ? (
        <div className="instructor-loading" role="status"><LoaderCircle size={22} className="instructor-spin" /> Loading dashboard data…</div>
      ) : (
        <>
          {(activeTab === 'overview' || activeTab === 'assessments') && (
            <section className="instructor-stats" aria-label="Dashboard summary">
              <article><span className="instructor-stat-icon violet"><Users size={19} /></span><strong>{data.students.length}</strong><span>Students</span></article>
              <article><span className="instructor-stat-icon mint"><ClipboardList size={19} /></span><strong>{data.assessments.length}</strong><span>Total assessments</span></article>
              <article><span className="instructor-stat-icon peach"><Check size={19} /></span><strong>{published}</strong><span>Published</span></article>
              <article><span className="instructor-stat-icon butter"><Clock3 size={19} /></span><strong>{drafts}</strong><span>Drafts</span></article>
            </section>
          )}

          {activeTab === 'overview' && (
            <div className="instructor-overview-grid">
              <section className="instructor-panel instructor-panel-wide">
                <div className="instructor-panel-heading"><div><span className="instructor-panel-eyebrow">Live catalogue</span><h2>Recent assessments</h2></div><button type="button" className="instructor-text-button" onClick={() => setActiveTab('assessments')}>View all <ChevronRight size={15} /></button></div>
                {data.assessments.length ? <AssessmentList token={session.token} onPublished={loadDashboard} assessments={data.assessments.slice(0, 5)} /> : <EmptyState onAdd={() => setShowForm(true)} />}
              </section>
              <section className="instructor-panel">
                <div className="instructor-panel-heading"><div><span className="instructor-panel-eyebrow">Classroom</span><h2>Student activity</h2></div><GraduationCap size={20} /></div>
                <div className="instructor-mini-stat"><strong>{data.students.filter(student => student.last_login_at).length}</strong><span>students have signed in</span></div>
                <div className="instructor-resource-line"><BookOpen size={17} /><span>{data.resourceCount} shared classroom resources</span></div>
                <button type="button" className="instructor-soft-action" onClick={() => setActiveTab('students')}>Review student list <ChevronRight size={15} /></button>
              </section>
            </div>
          )}

          {activeTab === 'assessments' && (
            <section className="instructor-panel">
              <div className="instructor-panel-heading"><div><span className="instructor-panel-eyebrow">Manual publishing</span><h2>Assessment library</h2></div><button type="button" className="instructor-secondary-action" onClick={() => setShowForm(true)}><Plus size={17} /> New assessment</button></div>
              {data.assessments.length ? <AssessmentList token={session.token} onPublished={loadDashboard} assessments={data.assessments} /> : <EmptyState onAdd={() => setShowForm(true)} />}
            </section>
          )}

          {activeTab === 'students' && (
            <section className="instructor-panel">
              <div className="instructor-panel-heading"><div><span className="instructor-panel-eyebrow">Roster</span><h2>All students</h2></div><label className="instructor-search"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name or roll number" /></label></div>
              <div className="instructor-table-wrap"><table className="instructor-table"><thead><tr><th>Student</th><th>Roll number</th><th>Status</th><th>Last active</th></tr></thead><tbody>{filteredStudents.map(student => <tr key={student.id}><td><strong>{student.username}</strong></td><td>{student.roll_number || 'Not added'}</td><td><span className={`instructor-status ${student.is_active ? 'active' : 'inactive'}`}>{student.is_active ? 'Active' : 'Inactive'}</span></td><td>{student.last_login_at ? formatDate(student.last_login_at) : 'Not signed in'}</td></tr>)}</tbody></table></div>
            </section>
          )}
        </>
      )}

      {showForm && <AssignmentEditor token={session.token} onClose={() => setShowForm(false)}
        onSaved={message => {
          setShowForm(false);
          toast({
            state: 'success',
            message,
            action: activeTab === 'overview'
              ? { label: 'View all', run: () => setActiveTab('assessments') }
              : undefined,
          });
          void loadDashboard();
        }} />}
    </main>
  );
}

function AssessmentList({ assessments, token, onPublished }) {
  const [open, setOpen] = useState(null);
  const [editing, setEditing] = useState(null);
  async function remove(item) {
    if (!window.confirm(`Delete “${item.title}”? This removes its submissions and cannot be undone.`)) return;
    try {
      await toast.promise(assignmentRpc('delete_assignment_form', token, { id: item.id }), {
        loading: 'Deleting assessment...',
        success: 'Assessment deleted.',
        error: error => error.message || 'The assessment could not be deleted.',
      });
    } catch {
      // The same notification displays the server error.
      return;
    }
    onPublished();
  }
  return <div className="instructor-assessment-list">{assessments.map(item =>
    <div key={item.id}>
      <button type="button" className="instructor-assessment-row assignment-review-toggle"
        aria-expanded={open === item.id} onClick={() => setOpen(id => id === item.id ? null : item.id)}>
        <span className={`instructor-assessment-mark ${item.status}`}><ClipboardList size={17} /></span>
        <span className="instructor-assessment-copy"><strong>{item.title}</strong><span>{item.track} · {item.assessment_type} · {item.points} points</span></span>
        <span className="instructor-assessment-meta"><span className={`instructor-status ${item.status}`}>{item.status}</span><span>{formatDate(item.due_at)}</span></span>
        <ChevronRight size={16} />
      </button>
      <div className="assignment-list-actions"><button type="button" className="instructor-text-button" onClick={() => setEditing(item)}><Edit3 size={14} /> Edit</button><button type="button" className="instructor-text-button assignment-delete" onClick={() => remove(item)}><Trash2 size={14} /> Delete</button></div>
      {open === item.id && <AssignmentReview brief={item} token={token} onPublished={onPublished} />}
      {editing?.id === item.id && <AssessmentEditForm brief={item} token={token} onClose={() => setEditing(null)} onSaved={() => {
        setEditing(null);
        toast({ state: 'success', message: 'Assessment updated.' });
        onPublished();
      }} />}
    </div>
  )}</div>;
}

function EmptyState({ onAdd }) {
  return <div className="instructor-empty"><ClipboardList size={24} /><h3>No assessments yet</h3><p>Create the first brief for your class.</p><button type="button" className="instructor-soft-action" onClick={onAdd}>Add assessment <Plus size={15} /></button></div>;
}
