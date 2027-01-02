import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import TinyAsrVoiceButton from './TinyAsrVoiceButton';
import './StudyChat.css';

export default function StudyChat({ token }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const log = useRef(null);
  const pending = useRef(null);
  const launcher = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages, busy, open]);
  function close() { setOpen(false); launcher.current?.focus(); }
  async function ask(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || pending.current) return;
    pending.current = new AbortController();
    setBusy(true);
    setQuestion('');
    setMessages(items => [...items.slice(-38), { who: 'You', text }]);
    try {
      const response = await fetch('/api/chat', { method: 'POST', signal: pending.current.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ question: text }),
      });
      const data = await response.json();
      if (typeof data.message !== 'string') throw new Error();
      setMessages(items => [...items, { who: 'Study assistant', text: data.message }]);
    } catch (error) {
      if (error.name !== 'AbortError') setMessages(items => [...items, { who: 'Study assistant', text: 'Chat is unavailable. Please try again later.' }]);
    } finally { pending.current = null; setBusy(false); }
  }
  return <div className="study-chat">
    {open && <section aria-label="Study assistant" onKeyDown={event => { if (event.key === 'Escape') close(); }}>
      <header><strong>Study assistant</strong><button aria-label="Close chat" onClick={close}><X size={18}/></button></header>
      <div ref={log} role="log" aria-live="polite" className="study-log">
        <p>Ask about your assessments, the portal, web development, or LLMs.</p>
        {messages.map((item, index) => <p key={index}><strong>{item.who}</strong>{item.text}</p>)}
        {busy && <p>Thinking…</p>}
      </div>
      <form onSubmit={ask}><TinyAsrVoiceButton className="study-voice" onTranscript={value => setQuestion(draft => [draft, value].filter(Boolean).join(' ').slice(0, 1500))} /><input autoFocus aria-label="Your question" maxLength={1500} placeholder="Ask a question…" value={question} onChange={e => setQuestion(e.target.value)}/><button disabled={busy || !question.trim()} aria-label="Send question"><Send size={18}/></button></form>
    </section>}
    <button className="study-launch" ref={launcher} aria-expanded={open} onClick={() => setOpen(!open)}><MessageCircle size={18}/> Study chat</button>
  </div>;
}
