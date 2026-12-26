import { callSessionRpc, readStoredStudentSession, saveStoredStudentSession } from './supabase';

const eventLabels = {
  fullscreen: 'Left fullscreen',
  hidden: 'Quiz tab hidden',
  blur: 'Quiz window lost focus',
  reconnect: 'Reopened the quiz session',
  copy: 'Copy attempted',
  cut: 'Cut attempted',
  paste: 'Paste attempted',
  shortcut: 'Blocked keyboard shortcut',
  away: 'Away from the quiz for 30 seconds',
  contextmenu: 'Context menu opened',
  connection: 'Connection interrupted',
};

export const quizEventLabel = (event) => eventLabels[event] || event;

export async function quizRpc(session, action, payload) {
  const { data, error } = await callSessionRpc(
    'quiz_' + action,
    payload === undefined ? {} : { p_data: payload },
    session.token,
  );
  if (error) {
    if (error.code === 'PGRST202')
      throw new Error('Quizzes are waiting for database setup. Contact your instructor.');
    throw error;
  }
  if (data?.expires) {
    const stored = readStoredStudentSession();
    if (stored?.token === session.token && Date.parse(data.expires) > Date.parse(stored.expiresAt)) {
      saveStoredStudentSession({ ...stored, expiresAt: data.expires });
    }
  }
  return data;
}

export const formatDate = (date) =>
  new Date(date).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

export function systemChecks() {
  const ua = navigator.userAgent;
  const os =
    /Windows NT 10|Macintosh/.test(ua) &&
    !/Android|Mobile/.test(ua) &&
    !(/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return [
    ['Windows 10 or later, or a recent Mac', os],
    [
      'Chrome or Microsoft Edge',
      /Chrome\/\d+/.test(ua) && !/OPR|SamsungBrowser/.test(ua) && !!document.fullscreenEnabled,
    ],
    ['Screen of at least 1280 × 720', screen.width >= 1280 && screen.height >= 720],
    [
      screen.isExtended === undefined ? 'One display only. Please check manually.' : 'One display',
      !screen.isExtended,
    ],
    ['Connected to the internet', navigator.onLine],
    ['Local answer storage', !!window.indexedDB],
  ];
}

// Persist only pending changes. IDB transaction order also orders rapid edits,
// so a delayed response cannot delete a newer answer.
let connection;
export function answerStore(mode, run) {
  connection ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('space-quiz', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('outbox', { autoIncrement: true });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return connection.then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction('outbox', mode);
        const request = run(tx.objectStore('outbox'));
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export const enqueue = (item) => answerStore('readwrite', (store) => store.add(item));
export const removePending = (key) => answerStore('readwrite', (store) => store.delete(key));
export function pendingFor(attempt) {
  const entries = [];
  return answerStore('readonly', (store) => {
    const query = store.openCursor();
    query.onsuccess = () => {
      const cursor = query.result;
      if (!cursor) return;
      if (cursor.value.attempt === attempt) entries.push({ ...cursor.value, key: cursor.key });
      cursor.continue();
    };
  }).then(() => entries);
}
