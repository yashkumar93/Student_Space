import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileText, MessagesSquare, Pin, PinOff, Trash2 } from 'lucide-react';
import { ChatThread } from './chat-thread';
import StudentAvatar from './StudentAvatar';
import { callSessionRpc, isStudentAuthError } from '../lib/supabase';
import { toast } from './ui/toast';
import './StudentChat.css';

const accepted = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain';
const empty = { messages: [], presence: [] };

function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the attachment.'));
    reader.onload = () => resolve({ name: file.name, mime: file.type, data: reader.result.split(',')[1] });
    reader.readAsDataURL(file);
  });
}

// Fetch private content only when a preview enters the viewport or a file is requested.
function Attachment({ file, className, rpc }) {
  const link = useRef(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const { messageId, ordinal, mime, name, size } = file;
  const load = useCallback(async () => {
    const encoded = await rpc('chat_file', { id: messageId, ordinal });
    if (!encoded) throw new Error('This file is no longer available.');
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }, [rpc, messageId, ordinal, mime]);

  useEffect(() => {
    if (file.kind !== 'image') return;
    let active = true;
    let url;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      load().then(src => {
        if (!active) return URL.revokeObjectURL(src);
        url = src;
        setPreview(src);
      }).catch(() => { if (active) setPreview(''); });
    });
    observer.observe(link.current);
    return () => {
      active = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.kind, load]);

  async function download() {
    setBusy(true);
    try {
      const url = preview || await load();
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      if (!preview) setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      toast({ state: 'error', message: error.message });
    } finally { setBusy(false); }
  }

  return <button type="button" className={className} ref={link} disabled={busy}
    aria-label={'Download ' + name} title={name} onClick={download}>
    {preview ? <img src={preview} alt={name} /> : <>
      <FileText size={18} />
      <span className="room-filename">{name}<small>{Math.ceil(size / 1024)} KB</small></span>
      <Download size={15} />
    </>}
  </button>;
}

function threadData({ messages, presence }, student) {
  const people = new Map();
  const typing = [];
  const readBy = {};
  for (const person of presence) {
    const id = String(person.id);
    people.set(id, { id, name: person.name });
    if (person.typing) typing.push(id);
    if (person.seen) readBy[id] = String(person.seen);
  }
  const items = messages.map(row => {
    const id = String(row.id);
    const authorId = String(row.author_id);
    const profile = { id: authorId, avatar_color: row.avatar_color, avatar_variant: row.avatar_variant };
    people.set(authorId, { id: authorId, name: row.username, portrait: <StudentAvatar student={profile} size={28} /> });
    return {
      id, authorId, text: row.body, createdAt: row.created_at, reactions: row.reactions ?? [],
      attachments: row.files?.map(file => ({
        ...file, id: id + '-' + file.ordinal, messageId: id,
        kind: file.mime.startsWith('image/') ? 'image' : 'file',
      })),
      status: authorId === String(student.id) ? 'sent' : undefined,
    };
  });
  return { participants: [...people.values()], typing, readBy, messages: items };
}

export default function StudentChat({ session, onExpired }) {
  const { token, student } = session;
  const isAdmin = student.can_manage_links === true;
  const [room, setRoom] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState([]);
  const [revision, refresh] = useState(0);
  const following = useRef(true);
  const last = useRef(null);
  const typingUntil = useRef(0);
  const expired = useRef(onExpired);
  expired.current = onExpired;
  const reload = useCallback(() => refresh(n => n + 1), []);
  const rpc = useCallback(async (name, data, args = { p_data: data }) => {
    const result = await callSessionRpc(name, args, token);
    if (isStudentAuthError(result.error)) expired.current();
    if (result.error) {
      const { code, message } = result.error;
      const fallback = code === 'PGRST202'
        ? 'Student chat needs the latest database migration.'
        : 'Could not connect to student chat. Please retry.';
      throw Object.assign(new Error(code === 'PZ001' ? message : fallback), { code });
    }
    return result.data;
  }, [token]);

  useEffect(() => {
    let active = true;
    let timer;
    async function load() {
      if (!document.hidden) {
        try {
          const result = await rpc('read_chat_thread', {
            seen: following.current && document.hasFocus() ? last.current : null,
          });
          if (!active) return;
          last.current = result.messages.at(-1)?.id;
          setRoom(result);
          const confirmed = new Set(result.messages.map(row => row.request_id));
          setPending(prev => prev.filter(message => !confirmed.has(message.id)));
          setError('');
        } catch (err) {
          if (active) {
            setError(err.message);
            if (err.code === 'PZ001') setRoom(empty);
          }
        }
      }
      if (active) timer = setTimeout(load, 2500);
    }
    load();
    document.addEventListener('visibilitychange', reload);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [rpc, revision, reload]);

  const data = useMemo(() => threadData(room || empty, student), [room, student]);
  const messages = [...data.messages, ...pending];
  const pins = room?.messages.filter(message => message.pinned) || [];

  function typing(active) {
    const now = Date.now();
    if (active ? now < typingUntil.current : !typingUntil.current) return;
    typingUntil.current = active ? now + 2200 : 0;
    void rpc('read_chat_thread', { typing: active }).catch(() => {});
  }

  async function send({ text, files }) {
    if (files.length > 3 || files.reduce((sum, file) => sum + file.size, 0) > 2097152 ||
      files.some(file => !file.size || !accepted.split(',').includes(file.type) || file.name.length > 200)) {
      toast({ state: 'warning', message: 'Check your attachments', description: 'Choose up to three images, PDFs or text files. Maximum 2 MB combined.' });
      throw new Error('Invalid files');
    }
    const draft = { id: crypto.randomUUID(), text: text || files.map(file => file.name).join(', '), body: text, files, authorId: String(student.id), createdAt: new Date() };
    await post(draft);
  }

  async function post(draft) {
    function update(status) {
      setPending(prev => {
        const entry = { ...draft, status };
        if (!prev.some(message => message.id === draft.id)) {
          return status === 'sending' ? [...prev, entry] : prev;
        }
        return prev.map(message => message.id === draft.id ? entry : message);
      });
    }
    update('sending');
    try {
      const files = await Promise.all(draft.files.map(encodeFile));
      await rpc('send_chat_message', { text: draft.body, files, requestId: draft.id });
      update('sent');
      reload();
    } catch (err) {
      update('failed');
      toast({ state: 'error', message: err.message });
    }
  }

  async function change(name, args) {
    try {
      await rpc(name, null, args);
      reload();
    } catch (err) { toast({ state: 'error', message: err.message }); }
  }

  function react(id, emoji) {
    const message = data.messages.find(m => m.id === id);
    if (!message) return;
    const reaction = message.reactions.find(r => r.emoji === emoji);
    return change('react_student_chat', { p_data: { id, emoji, active: !reaction?.mine } });
  }

  function controls(message) {
    if (pending.some(draft => draft.id === message.id)) return null;
    const pinned = pins.some(row => String(row.id) === message.id);
    const own = message.authorId === String(student.id);
    return <div className="room-actions">
      {isAdmin ? <button type="button" aria-label={pinned ? 'Unpin message' : 'Pin message'} aria-pressed={pinned}
        onClick={() => change('pin_student_chat', { p_id: message.id, p_pinned: !pinned })}>
        {pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
        : pinned && <Pin size={14} aria-label="Pinned message" />}
      {(own || isAdmin) && <button type="button" aria-label="Delete message for everyone" onClick={() => {
        if (window.confirm('Delete this message for everyone?')) change('delete_student_chat', { p_id: message.id });
      }}><Trash2 size={14} /></button>}
    </div>;
  }

  return <main className="room-page" tabIndex={-1}>
    <header className="room-heading">
      <MessagesSquare size={21} aria-hidden />
      <h1>Student chat</h1>
      {pins.length > 0 && <details className="room-pins">
        <summary><Pin size={14} /> Pinned ({pins.length})</summary>
        <div>{pins.map(row => <p key={row.id}><strong>{row.username}</strong> {row.body || row.files?.[0]?.name}</p>)}</div>
      </details>}
    </header>
    {!messages.length && <p className="room-empty" role="status">
      {error || (room ? 'Start the conversation with your classmates.' : 'Loading conversation…')}
    </p>}
    {!!messages.length && error && <p role="alert">{error}</p>}
    <ChatThread {...data} messages={messages} currentUserId={String(student.id)}
      onAtBottom={value => { following.current = value; }} onTyping={typing}
      label="Class conversation" placeholder="Message your classmates…" labels={{ send: 'Send message' }}
      allowAttachments={false} voiceInput onSend={send} onRetry={id => {
        const draft = pending.find(item => item.id === id);
        if (draft?.status === 'failed') void post(draft);
      }} onReact={react}
      renderActions={controls}
      renderAttachment={(file, className) => <Attachment key={file.id} file={file} className={className} rpc={rpc} />} />
  </main>;
}
