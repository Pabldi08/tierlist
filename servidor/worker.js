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

    const url = new URL(req.url), [, qr, id] = url.pathname.match(/^\/v1\/(qr\/)?([0-9a-f]{64})$/) || [];
    if (!id) return send(404, { error: 'No encontrado' });
    try {
      const { success } = await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' });
      if (!success) return send(429, { error: 'Demasiadas peticiones' });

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
