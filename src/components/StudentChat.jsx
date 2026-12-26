import React, { useEffect, useRef, useState } from 'react';
import { MessagesSquare, Pin, PinOff, Send, Trash2 } from 'lucide-react';
import './StudentChat.css';
import StudentAvatar from './StudentAvatar';
import { callSessionRpc, isStudentAuthError } from '../lib/supabase';

const timestamp = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function roomAction(token, payload) {
  const calls = {
    read: ['read_student_chat', {}],
    send: ['post_student_chat', { p_body: payload.body, p_request_id: payload.requestId }],
    pin: ['pin_student_chat', { p_id: payload.id, p_pinned: payload.pinned }],
    del: ['delete_student_chat', { p_id: payload.id }],
  };
  const [name, args] = calls[payload.action];
  const { data, error } = await callSessionRpc(name, args, token);
  return { data: error ? { message: error.code === 'PZ001' ? error.message : error.code === 'PGRST202' ? 'The student chat database setup is pending.' : 'Could not reach student chat.' } : data,
    status: isStudentAuthError(error) ? 401 : undefined, error };
}

function Composer({ onSend }) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      if (await onSend(body)) setDraft('');
    } finally {
      setSending(false);
    }
  }
  return <form className="room-compose" onSubmit={submit}>
    <input aria-label="Message your classmates" placeholder="Message your classmates…" maxLength={1000}
      value={draft} readOnly={sending} onChange={e => setDraft(e.target.value)} />
    <button aria-label="Send message" disabled={sending || !draft.trim()}><Send size={18} /></button>
  </form>;
}

export default function StudentChat({ session, onExpired }) {
  const [rows, setRows] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [readError, setReadError] = useState('');
  const [sendError, setSendError] = useState('');
  const [revision, refresh] = useState(0);
  const isAdmin = session.student?.can_manage_links === true;
  const retry = useRef(null);
  const expired = useRef(onExpired);
  expired.current = onExpired;
  const feed = useRef(null);
  const follow = useRef(true);

  useEffect(() => {
    let active = true;
    let timer;
    async function load() {
      if (!document.hidden) {
        const { data, error, status } = await roomAction(session.token, { action: 'read' });
        if (!active) return;
        if (status === 401) return expired.current();
        setReadError(error ? data?.message || 'Could not load messages. Reconnecting…' : '');
        if (error?.code === 'PZ001') setRows([]);
        if (Array.isArray(data)) setRows(data);
      }
      if (active) timer = setTimeout(load, 3000);
    }
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [session.token, revision]);

  const last = rows?.at(-1)?.id;
  useEffect(() => {
    if (follow.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [last]);

  async function send(body) {
    if (retry.current?.body !== body) retry.current = { body, id: crypto.randomUUID() };
    setSendError('');
    const { error, status } = await roomAction(session.token, { action: 'send', body, requestId: retry.current.id });
    if (status === 401) return expired.current();
    if (error) return setSendError('Could not send. Your message is ready to retry.');
    retry.current = null;
    follow.current = true;
    refresh(n => n + 1);
    return true;
  }

  async function pin(row) {
    if (!isAdmin) return;
    const { error, status } = await roomAction(session.token, { action: 'pin', id: row.id, pinned: !row.pinned });
    if (status === 401) return expired.current();
    if (error) return setSendError(error.message || 'Could not update the pin. Try again.');
    setSendError('');
    refresh(n => n + 1);
  }

  async function remove(row) {
    if (deletingId === row.id) return;
    if (!window.confirm('Delete this message for everyone?')) return;
    setDeletingId(row.id);
    const { error, status } = await roomAction(session.token, { action: 'del', id: row.id });
    setDeletingId(null);
    if (status === 401) return expired.current();
    if (error) return setSendError(error.message || 'Could not delete the message. Try again.');
    setSendError('');
    setRows(prev => prev?.filter(item => item.id !== row.id) ?? null);
    refresh(n => n + 1);
  }

  const pins = rows?.filter(row => row.pinned) || [];
  return <main className="room-page" tabIndex={-1}>
    <header className="room-heading"><MessagesSquare aria-hidden="true" /><div>
      <h1>Student chat</h1><p>A shared room for students in your workspace.</p>
    </div></header>
    {pins.length > 0 && <details className="room-pins"><summary>Pinned messages ({pins.length})</summary>
      {pins.map(row => <p key={row.id}>
        <StudentAvatar
          student={{ id: row.author_id, avatar_variant: row.avatar_variant, avatar_color: row.avatar_color }}
          size={20}
        />
        <strong>{row.username}</strong>
        <span>{row.body}</span>
      </p>)}</details>}
    <div className="room-feed" role="log" aria-label="Class conversation" ref={feed}
      onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64; }}>
      {!rows?.length && <p className="room-empty">{readError || (rows ? 'Start the conversation with your classmates.' : 'Loading conversation…')}</p>}
      {rows?.map(row => {
        const isOwn = String(row.author_id) === String(session.student.id);
        const canDelete = isOwn || isAdmin;
        return <article key={row.id} className="room-message" data-own={isOwn}>
          <div className="room-message-avatar" aria-hidden="true">
            <StudentAvatar
              student={{ id: row.author_id, avatar_variant: row.avatar_variant, avatar_color: row.avatar_color }}
              size={32}
            />
          </div>
          <div className="room-message-content">
            <header>
              <strong>{isOwn ? 'You' : row.username}</strong>
              <time dateTime={row.created_at}>{timestamp.format(new Date(row.created_at))}</time>
              {row.pinned && !isAdmin && (
                <span className="room-pinned-badge" title="Pinned by admin" aria-label="Pinned message">
                  <Pin size={12} aria-hidden="true" />
                </span>
              )}
              {isAdmin && (
                <button
                  type="button"
                  className="room-action-btn room-pin"
                  aria-pressed={Boolean(row.pinned)}
                  aria-label={row.pinned ? 'Unpin message' : 'Pin message'}
                  title={row.pinned ? 'Unpin message' : 'Pin message'}
                  onClick={() => pin(row)}
                >
                  {row.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  className="room-action-btn room-delete"
                  disabled={deletingId === row.id}
                  aria-label="Delete message for everyone"
                  title="Delete for everyone"
                  onClick={() => remove(row)}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </header>
            <p>{row.body}</p>
          </div>
        </article>;
      })}
    </div>
    {((rows?.length > 0 && readError) || sendError) && <p role="status">{sendError || readError}</p>}
    <Composer onSend={send} />
  </main>;
}
