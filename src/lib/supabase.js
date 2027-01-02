const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const rawKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const supabaseUrl = (rawUrl || '').trim();
const supabaseAnonKey = (rawKey || '').trim();

// Check if credentials are provided and not dummy placeholders
export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  !supabaseUrl.includes('your-project-id') &&
  !supabaseAnonKey.includes('your-supabase-anon-key')
);

// Session verification and successful sign-in initialize the client before
// mounting workspace features. The public login screen only uses /api/login.
export let supabase = null;
let clientPromise;
function loadClient() {
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => {
    supabase = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false } });
    return supabase;
  }).catch(error => {
    clientPromise = undefined;
    throw error;
  });
  return clientPromise;
}

/**
 * Transforms database record into app link model
 */
export function mapRowToLink(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    title: row.title || 'Resource Link',
    url: row.url,
    description: row.description || '',
    tag: row.tag || 'Live Resource',
    category: row.category || 'web',
    pinned: Boolean(row.pinned),
    addedAt: row.added_at || 'Class Resource',
    createdAt: row.created_at || null,
  };
}

/**
 * Transforms app link model into database row
 */
export function mapLinkToRow(link) {
  return {
    id: String(link.id),
    title: link.title,
    url: link.url,
    description: link.description || '',
    tag: link.tag || 'Live Resource',
    category: link.category || 'web',
    pinned: Boolean(link.pinned),
    added_at: link.addedAt || 'Class Resource',
  };
}

const CLASS_LINKS_SYNC_CHANNEL = 'niat_class_links_sync';
const syncListeners = new Set();
let syncChannel = null;
let isSyncSubscribed = false;

function createAuthRequiredError(message = 'Authentication required.') {
  const err = new Error(message);
  err.code = '42501';
  return err;
}

/**
 * Check whether a Supabase error came from an invalid or expired student session
 */
export function isStudentAuthError(error) {
  if (!error) return false;
  return error.code === '42501' || /authentication required/i.test(error.message || '');
}

export async function callSessionRpc(rpcName, args, sessionToken = readStoredStudentSession()?.token) {
  if (!isSupabaseConfigured) return { data: null, error: new Error('Supabase not configured') };

  const token = typeof sessionToken === 'string' ? sessionToken.trim() : '';
  if (!token) {
    return { data: null, error: createAuthRequiredError() };
  }

  try {
    const client = await loadClient();
    const { data, error } = await client.rpc(rpcName, {
      p_session_token: token,
      ...args,
    });
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

/**
 * Fetch all class links from Supabase using an authenticated student session
 */
export async function fetchDbLinks(sessionToken) {
  const { data, error } = await callSessionRpc('get_class_links', {}, sessionToken);
  if (error) {
    console.error('Supabase fetch error:', error);
    return { data: null, error };
  }
  return { data: (Array.isArray(data) ? data : []).map(mapRowToLink), error: null };
}

export async function fetchDbLinkCount(sessionToken) {
  const count = await callSessionRpc('get_class_link_count', {}, sessionToken);
  if (count.error?.code !== 'PGRST202') return count;
  // Older installations still expose the authenticated full-feed RPC.
  const { data, error } = await fetchDbLinks(sessionToken);
  return { data: data?.length, error };
}

/**
 * Insert a single link using an authenticated student session
 */
export async function insertDbLink(link, sessionToken) {
  const row = mapLinkToRow(link);
  const { data, error } = await callSessionRpc('create_class_link', { p_link: row }, sessionToken);
  if (error) {
    console.error('Supabase insert error:', error);
    return { data: null, error };
  }
  return { data: data ? mapRowToLink(data) : null, error: null };
}

/**
 * Bulk insert multiple links using an authenticated student session
 */
export async function insertDbLinksBulk(links, sessionToken) {
  const rows = links.map(mapLinkToRow);
  const { data, error } = await callSessionRpc('create_class_links_bulk', { p_links: rows }, sessionToken);
  if (error) {
    console.error('Supabase bulk insert error:', error);
    return { data: null, error };
  }
  return { data: (Array.isArray(data) ? data : []).map(mapRowToLink), error: null };
}

/**
 * Update a link (e.g. pinned state) using an authenticated student session
 */
export async function updateDbLink(id, updates, sessionToken) {
  const dbUpdates = {};
  if ('pinned' in updates) dbUpdates.pinned = Boolean(updates.pinned);
  if ('title' in updates) dbUpdates.title = updates.title;
  if ('url' in updates) dbUpdates.url = updates.url;
  if ('description' in updates) dbUpdates.description = updates.description;
  if ('tag' in updates) dbUpdates.tag = updates.tag;
  if ('category' in updates) dbUpdates.category = updates.category;

  const { data, error } = await callSessionRpc(
    'update_class_link',
    { p_id: String(id), p_updates: dbUpdates },
    sessionToken
  );
  if (error) {
    console.error('Supabase update error:', error);
    return { data: null, error };
  }
  return { data: data ? mapRowToLink(data) : null, error: null };
}

/**
 * Delete a link by ID using an authenticated student session
 */
export async function deleteDbLink(id, sessionToken) {
  const { error } = await callSessionRpc('delete_class_link', { p_id: String(id) }, sessionToken);
  if (error) {
    console.error('Supabase delete error:', error);
    return { error };
  }
  return { error: null };
}

/**
 * Delete all links using an authenticated student session
 */
export async function clearAllDbLinks(sessionToken) {
  const { error } = await callSessionRpc('clear_class_links', {}, sessionToken);
  if (error) {
    console.error('Supabase clear all error:', error);
    return { error };
  }
  return { error: null };
}

/**
 * Retained for compatibility; direct table streaming is disabled once class_links is gated behind student sessions.
 */
export function subscribeToClassLinks() {
  return () => {};
}

function notifySyncStatus(subscribed) {
  isSyncSubscribed = subscribed;
  for (const listener of syncListeners) {
    if (typeof listener.onStatus === 'function') {
      try {
        listener.onStatus(subscribed);
      } catch (err) {
        console.warn('Sync status callback error:', err);
      }
    }
  }
}

function ensureSyncChannel() {
  if (!supabase) return null;
  if (syncChannel) return syncChannel;

  syncChannel = supabase
    .channel(CLASS_LINKS_SYNC_CHANNEL, {
      config: { broadcast: { self: true } },
    })
    .on('broadcast', { event: 'clipboard_sync' }, ({ payload }) => {
      for (const listener of syncListeners) {
        if (typeof listener.onMessage === 'function') {
          try {
            listener.onMessage(payload || { action: 'refresh' });
          } catch (err) {
            console.warn('Broadcast message handling error:', err);
          }
        }
      }
    })
    .subscribe((status) => {
      notifySyncStatus(status === 'SUBSCRIBED');
    });

  return syncChannel;
}

/**
 * Subscribe to lightweight sync notifications for the Online Clipboard (carries no link data).
 */
export function subscribeToClipboardBroadcast(onMessage, onStatus) {
  if (!supabase) return () => {};

  const listener = { onMessage, onStatus };
  try {
    syncListeners.add(listener);
    ensureSyncChannel();
    if (isSyncSubscribed && typeof onStatus === 'function') {
      onStatus(true);
    }

    return () => {
      syncListeners.delete(listener);
      if (syncListeners.size === 0 && syncChannel) {
        const channelToRemove = syncChannel;
        syncChannel = null;
        isSyncSubscribed = false;
        try {
          supabase.removeChannel(channelToRemove);
        } catch (err) {
          // Safe channel cleanup
        }
      }
    };
  } catch (err) {
    console.warn('Broadcast subscription error:', err);
    syncListeners.delete(listener);
    return () => {};
  }
}

/**
 * Broadcast an invalidation signal so signed-in peers re-fetch via their authenticated session.
 */
export async function broadcastClipboardDrop(
  action = 'refresh',
  sessionToken = readStoredStudentSession()?.token
) {
  const token = typeof sessionToken === 'string' ? sessionToken.trim() : '';
  if (!supabase || !token) return;

  const payload = { action: typeof action === 'string' ? action : 'refresh', ts: Date.now() };
  try {
    if (syncChannel && isSyncSubscribed) {
      await syncChannel.send({
        type: 'broadcast',
        event: 'clipboard_sync',
        payload,
      });
      return;
    }

    const tempChannel = supabase.channel(`${CLASS_LINKS_SYNC_CHANNEL}_tx_${Date.now()}`);
    await tempChannel.httpSend('clipboard_sync', payload);
    try {
      supabase.removeChannel(tempChannel);
    } catch (err) {
      // Safe channel cleanup
    }
  } catch (err) {
    console.warn('Broadcast send error:', err);
  }
}

/* ==============================================================================
   STUDENT AUTHENTICATION (Supabase-backed username + password + session token)
   ============================================================================== */

export const STUDENT_SESSION_STORAGE_KEY = 'niat_student_session_v1';

export const SESSION_IDLE_MS = 30 * 60 * 1000;

function sessionDeadline(serverExpiry) {
  return new Date(Math.min(Date.parse(serverExpiry) || 0, Date.now() + SESSION_IDLE_MS)).toISOString();
}

export async function recordStudentActivity(token, activityTime) {
  return supabase.rpc('record_student_activity', {
    p_session_token: token,
    p_active_at: new Date(activityTime).toISOString(),
  });
}

export function readStoredStudentSession() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STUDENT_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.student?.username) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredStudentSession(session) {
  if (typeof window === 'undefined' || !session) return;
  try {
    localStorage.setItem(STUDENT_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearStoredStudentSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STUDENT_SESSION_STORAGE_KEY);
    localStorage.removeItem('niat_student_name');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Exchange credentials for the portal session through the same-origin API.
 */
export async function loginStudent(username, password) {
  if (!isSupabaseConfigured) {
    return {
      data: null,
      error: new Error('Supabase is not configured. Check your environment variables.'),
    };
  }

  const trimmedUsername = (username || '').trim();
  const rawPassword = password || '';

  if (!trimmedUsername || !rawPassword) {
    return {
      data: null,
      error: new Error('Please enter both your username and password.'),
    };
  }

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: trimmedUsername, password: rawPassword }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const message = {
        400: 'Check your username and password.',
        401: 'Invalid username or password.',
        429: 'Too many attempts. Try again in a minute.',
      }[response.status] || 'Sign-in is temporarily unavailable. Please try again.';
      return { data: null, error: new Error(message) };
    }
    const data = await response.json();
    if (!data?.session_token || !data?.student?.username || !data?.expires_at) throw new Error();
    await loadClient();

    const session = {
      token: data.session_token,
      student: data.student,
      expiresAt: sessionDeadline(data.expires_at),
    };
    saveStoredStudentSession(session);
    return { data: session, error: null };
  } catch {
    return {
      data: null,
      error: new Error('Unable to sign in right now. Please try again.'),
    };
  }
}

/**
 * Validate persisted session token against Supabase
 */
export async function verifyStudentSession(sessionToken) {
  if (!isSupabaseConfigured || !sessionToken) {
    return { valid: false, student: null };
  }

  try {
    const client = await loadClient();
    const { data, error } = await client.rpc('verify_student_session', {
      p_session_token: sessionToken,
    });

    if (error || !data?.valid || !data?.student?.username) {
      return { valid: false, student: null };
    }

    return {
      valid: true,
      student: data.student,
      expiresAt: sessionDeadline(data.expires_at),
    };
  } catch (err) {
    console.error('Session verification error:', err);
    return { valid: false, student: null };
  }
}

/**
 * Revoke active session in Supabase and clear local storage
 */
export async function logoutStudent(sessionToken) {
  clearStoredStudentSession();
  if (!supabase || !sessionToken) return;

  try {
    await supabase.rpc('logout_student', {
      p_session_token: sessionToken,
    });
  } catch (err) {
    console.warn('Logout revoke warning:', err);
  }
}

/* ============================================================================
   INSTRUCTOR DASHBOARD
   ============================================================================ */

export async function fetchInstructorDashboard(sessionToken) {
  const { data, error } = await callSessionRpc('get_instructor_dashboard', {}, sessionToken);
  if (error) return { data: null, error };
  return {
    data: {
      instructor: data?.instructor || null,
      students: Array.isArray(data?.students) ? data.students : [],
      assessments: Array.isArray(data?.assessments) ? data.assessments : [],
      resourceCount: Number(data?.resource_count || 0),
    },
    error: null,
  };
}

export async function createInstructorAssessment(assessment, sessionToken) {
  const { data, error } = await callSessionRpc(
    'create_instructor_assessment',
    { p_assessment: assessment },
    sessionToken
  );
  return { data, error };
}
