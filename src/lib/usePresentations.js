import { useCallback, useEffect, useRef, useState } from 'react';
import { callSessionRpc, supabase } from './supabase';

export default function usePresentations(token, viewing) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const lastLive = useRef(null);
  const reload = useRef(null);
  const refresh = useCallback(() => reload.current?.(), []);
  const graphTopic = viewing && snapshot?.events?.find(event => event.status === 'live')?.graph_topic;

  useEffect(() => {
    lastLive.current = null;
    setSnapshot(null);
    setError('');
  }, [token]);

  useEffect(() => {
    if (!token || !supabase) return;
    let active = true;
    let fetching = false;
    let queued = false;
    async function read() {
      if (!active || document.hidden) return;
      if (fetching) { queued = true; return; }
      fetching = true;
      do {
        queued = false;
        const { data, error: failure } = await callSessionRpc('read_presentations', { p_details: viewing }, token);
        if (!active) return;
        if (failure) {
          if (failure.code === '42501') setSnapshot(null);
          setError(failure.code === 'PGRST202' ? 'The presentation database update is required.' : 'Could not load presentations. Reconnecting…');
        } else {
          setError('');
          if (viewing) setSnapshot({ ...data, sessionToken: token });
          // Bring an open workspace to the rating, or its result when that rating closes.
          if (lastLive.current !== data.live_id && !viewing) window.location.hash = 'presentations';
          lastLive.current = data.live_id;
        }
      } while (queued);
      fetching = false;
    }
    reload.current = read;
    const topics = ['presentation-class'];
    if (graphTopic) topics.push(graphTopic);
    const channels = topics.map(topic => supabase.channel(topic)
      .on('broadcast', { event: 'refresh' }, read)
      .subscribe(status => { if (active && status === 'SUBSCRIBED') read(); }));
    read();
    const timer = setInterval(read, graphTopic ? 1500 : 15000);
    window.addEventListener('online', read);
    window.addEventListener('focus', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      active = false;
      reload.current = null;
      clearInterval(timer);
      window.removeEventListener('online', read);
      window.removeEventListener('focus', read);
      document.removeEventListener('visibilitychange', read);
      channels.forEach(channel => { void supabase.removeChannel(channel); });
    };
  }, [token, viewing, graphTopic]);
  return { snapshot: snapshot?.sessionToken === token ? snapshot : null, error, refresh };
}
