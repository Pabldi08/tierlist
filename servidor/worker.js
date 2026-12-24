// Guarda listas cifradas para sincronizar dispositivos (Cloudflare Worker + D1).
// El navegador cifra antes de enviar: aquí solo llegan un identificador y un texto ilegible.
const MAX = 1_500_000;
const QR_MS = 5 * 60_000;

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin'), ok = env.ORIGINS.split(',').includes(origin);
    const head = { 'Cache-Control': 'no-store', Vary: 'Origin', ...(ok && { 'Access-Control-Allow-Origin': origin }) };
    const send = (status, body) => new Response(body ? JSON.stringify(body) : null, { status, headers: { ...head, ...(body && { 'Content-Type': 'application/json' }) } });
    if (!ok) return send(403, { error: 'Origen no permitido' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...head, 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });

    const url = new URL(req.url), part = url.pathname.match(/^\/v1\/(account|login)(?:\/([0-9a-f]{64}))?$/);
    const [, qr, id] = url.pathname.match(/^\/v1\/(qr\/)?([0-9a-f]{64})$/) || [];
    if (!id && !part) return send(404, { error: 'No encontrado' });
    try {
      const { success } = await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' });
      if (!success) return send(429, { error: 'Demasiadas peticiones' });

      if (part) return await account(req, env, part[1], part[2], send);
      if (qr) return await pair(req, env, id, send);

      const find = () => env.DB.prepare('SELECT rev, data FROM lists WHERE id = ?').bind(id).first();
      if (req.method === 'GET') {
        const known = Number(url.searchParams.get('rev')) || 0;
        const row = await env.DB.prepare('SELECT rev, CASE WHEN rev = ?2 THEN NULL ELSE data END AS data FROM lists WHERE id = ?1').bind(id, known).first();
        if (!row) return send(404, { error: 'No existe' });
        return row.rev === known ? send(204) : send(200, row);
      }
      if (req.method === 'PUT') {
        if (Number(req.headers.get('Content-Length')) > MAX + 100) return send(413, { error: 'La lista es demasiado grande' });
        const b = await req.json().catch(() => null);
        if (!Number.isInteger(b?.rev) || b.rev < 0 || typeof b.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(b.data)) return send(400, { error: 'Datos no válidos' });
        if (b.data.length > MAX) return send(413, { error: 'La lista es demasiado grande' });
        const now = new Date().toISOString();
        // Solo se escribe si nadie ha guardado otra versión entre medias
        const r = b.rev === 0
          ? await env.DB.prepare('INSERT INTO lists (id, rev, data, updated) VALUES (?, 1, ?, ?) ON CONFLICT (id) DO NOTHING').bind(id, b.data, now).run()
          : await env.DB.prepare('UPDATE lists SET rev = rev + 1, data = ?, updated = ? WHERE id = ? AND rev = ?').bind(b.data, now, id, b.rev).run();
        if (r.meta.changes) return send(200, { rev: b.rev + 1 });
        return (await find()) ? send(409, { error: 'Hay una versión más nueva' }) : send(404, { error: 'No existe' });
      }
      if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(id).run(); return send(204); }
      return send(405, { error: 'Método no permitido' });
    } catch (e) { console.error(e); return send(503, { error: 'Servicio no disponible' }); }
  },
};

// QR temporal. PUT lo crea, GET dice si sigue vivo, POST lo canjea (una sola vez) y DELETE lo anula
async function pair(req, env, id, send) {
  const now = Date.now(), db = env.DB;
  if (req.method === 'PUT') {
    const b = await req.json().catch(() => null);
    if (typeof b?.data !== 'string' || b.data.length > 1000 || !/^[A-Za-z0-9+/]+=*$/.test(b.data)) return send(400, { error: 'Datos no válidos' });
    const [, r] = await db.batch([
      db.prepare('DELETE FROM pairs WHERE expires <= ?').bind(now),
      db.prepare('INSERT INTO pairs (id, data, expires) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING').bind(id, b.data, now + QR_MS),
    ]);
    return r.meta.changes ? send(200, { ms: QR_MS }) : send(409, { error: 'Ya existe' });
  }
  if (req.method === 'GET') return (await db.prepare('SELECT 1 AS n FROM pairs WHERE id = ? AND expires > ?').bind(id, now).first()) ? send(204) : send(404, { error: 'No existe' });
  if (req.method === 'POST') {
    const row = await db.prepare('DELETE FROM pairs WHERE id = ? AND expires > ? RETURNING data').bind(id, now).first();
    return row ? send(200, row) : send(404, { error: 'Caducado o ya usado' });
  }
  if (req.method === 'DELETE') { await db.prepare('DELETE FROM pairs WHERE id = ?').bind(id).run(); return send(204); }
  return send(405, { error: 'Método no permitido' });
}

// Cuentas. Quien conoce el identificador de la lista ya puede leerla y cambiarla: por eso sirve para cambiar la contraseña
async function account(req, env, kind, list, send) {
  const db = env.DB, m = req.method;
  if (kind === 'account' && m === 'GET') {
    const row = list && await db.prepare('SELECT user FROM accounts WHERE list = ?').bind(list).first();
    return row ? send(200, row) : send(404, { error: 'No existe' });
  }
  const b = await req.json().catch(() => null) || {};
  const hex = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x), user = typeof b.user === 'string' && /^[a-z0-9_.-]{3,20}$/.test(b.user);
  if (kind === 'account' && m === 'DELETE') {
    if (!hex(b.list)) return send(400, { error: 'Datos no válidos' });
    await db.batch([db.prepare('DELETE FROM accounts WHERE list = ?').bind(b.list), db.prepare('DELETE FROM lists WHERE id = ?').bind(b.list)]);
    return send(204);
  }
  if (!user || !hex(b.auth)) return send(400, { error: 'Datos no válidos' });
  // Freno para quien pruebe contraseñas
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const [one, two] = await Promise.all([env.LOGIN_IP.limit({ key: ip }), env.LOGIN_USER.limit({ key: b.user })]);
  if (!one.success || !two.success) return send(429, { error: 'Demasiados intentos' });
  const auth = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.user + ':' + b.auth)))].map(x => x.toString(16).padStart(2, '0')).join('');

  if (kind === 'login' && m === 'POST') {
    const row = await db.prepare('SELECT box FROM accounts WHERE user = ? AND auth = ?').bind(b.user, auth).first();
    return row ? send(200, row) : send(401, { error: 'Usuario o contraseña incorrectos' });
  }
  if (!hex(b.list) || typeof b.box !== 'string' || b.box.length > 400 || !/^[A-Za-z0-9+/]+=*$/.test(b.box)) return send(400, { error: 'Datos no válidos' });
  if (kind === 'account' && m === 'POST') {
    const r = await db.prepare('INSERT INTO accounts (user, auth, list, box, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(b.user, auth, b.list, b.box, new Date().toISOString()).run();
    if (r.meta.changes) return send(200, { ok: true });
    return send(409, { error: (await db.prepare('SELECT 1 AS n FROM accounts WHERE list = ?').bind(b.list).first()) ? 'list' : 'user' });
  }
  if (kind === 'account' && m === 'PUT') {
    const r = await db.prepare('UPDATE accounts SET auth = ?, box = ? WHERE user = ? AND list = ?').bind(auth, b.box, b.user, b.list).run();
    return r.meta.changes ? send(200, { ok: true }) : send(404, { error: 'No existe' });
  }
  return send(405, { error: 'Método no permitido' });
}
