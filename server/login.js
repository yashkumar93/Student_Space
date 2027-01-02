const maxBytes = 8192;

// Accept either a parsed body or the raw Next.js request stream.
async function readCredentials(req) {
  let body = req.body;
  if (body === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) return null;
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
  }
  if (Buffer.isBuffer(body) || typeof body === 'string') {
    if (Buffer.byteLength(body) > maxBytes) return null;
    body = JSON.parse(body.toString());
  }
  const { username, password } = body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' ||
      !username.trim() || username.length > 320 || !password || password.length > 1024 ||
      username.includes('\0') || password.includes('\0')) return null;
  return { p_username: username.trim(), p_password: password };
}

export function createLoginHandler(env, request = fetch) {
  const base = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return async function login(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const send = (status, data) => {
      res.statusCode = status;
      res.end(JSON.stringify(data));
    };
    const unavailable = () => send(503, { error: 'Sign-in is temporarily unavailable. Please try again.' });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(405, { error: 'POST required.' });
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') return send(403, { error: 'Forbidden.' });
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
      return send(415, { error: 'JSON required.' });
    if (Number(req.headers['content-length']) > maxBytes) return send(413, { error: 'Request too large.' });
    const credentials = await readCredentials(req).catch(() => null);
    if (!credentials) return send(400, { error: 'Check your username and password.' });
    if (!base?.startsWith('https://') || !key || key === env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        (!key.startsWith('sb_secret_') && !key.startsWith('eyJ'))) return unavailable();

    try {
      const headers = { apikey: key, 'Content-Type': 'application/json' };
      // Only legacy service_role keys are JWTs.
      if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
      const response = await request(new URL('/rest/v1/rpc/login_student', base), {
        method: 'POST', headers, body: JSON.stringify(credentials),
        redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (response.status === 429) return send(429, { error: 'Too many attempts. Try again in a minute.' });
      if (!response.ok) return unavailable();
      const result = await response.json();
      if (result?.rate_limited) {
        res.setHeader('Retry-After', '60');
        return send(429, { error: 'Too many attempts. Try again in a minute.' });
      }
      if (result?.authenticated === false) return send(401, { error: 'Invalid username or password.' });
      if (result?.authenticated !== true || !result.student?.username ||
          !/^[a-f0-9]{64}$/.test(result.session_token) || !(Date.parse(result.expires_at) > Date.now()))
        return unavailable();

      const { id, account_code, username, roll_number, avatar_variant, avatar_color, can_manage_links } = result.student;
      return send(200, {
        student: { id, account_code, username, roll_number, avatar_variant, avatar_color, can_manage_links },
        session_token: result.session_token,
        expires_at: result.expires_at,
      });
    } catch {
      return unavailable();
    }
  };
}
