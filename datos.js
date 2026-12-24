'use strict';
// Guarda la lista en este navegador y busca juegos (catálogo propio) y anime (AniList). No hay servidor.
window.api = (() => {
  const KEY = 'creditos:lista:v1', BAD = KEY + ':ilegible', GONE = KEY + ':borrados';
  const HOSTS = ['shared.fastly.steamstatic.com', 'cdn.cloudflare.steamstatic.com', 'upload.wikimedia.org', 'thumb.wikimedia.org', 's4.anilist.co'];
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

  /* ---- validación: también protege de archivos cargados con datos raros ---- */
  const text = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
  const num = (v, lo, hi, name) => {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} debe estar entre ${lo} y ${hi}`);
    return Math.round(n * 10) / 10;
  };
  const list = v => (Array.isArray(v) ? v.slice(0, 40).map(x => String(x).slice(0, 80)) : []);
  const date = v => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
  function clean(v) {
    if (!['game', 'anime'].includes(v.type)) throw new Error('Tipo no válido');
    if (!['done', 'playing', 'pending', 'dropped'].includes(v.status)) throw new Error('Estado no válido');
    const title = text(v.title, 200)?.trim();
    if (!title) throw new Error('Falta el título');
    if (v.finished && !/^\d{4}-\d\d-\d\d$/.test(v.finished)) throw new Error('Fecha no válida');
    let cover = null;
    try { const u = new URL(v.cover_url); if (u.protocol === 'https:' && HOSTS.includes(u.hostname)) cover = u.href; } catch {}
    const parts = {};
    for (const [k, x] of Object.entries(v.parts || {}).slice(0, 8)) { const n = num(x, 0, 10, 'El apartado'); if (n != null) parts[k.slice(0, 20)] = n; }
    const i = v.info || {}, now = new Date().toISOString();
    return {
      id: UUID.test(v.id) ? v.id : crypto.randomUUID(), type: v.type, source: text(v.source, 20), source_id: text(v.source_id, 40),
      title, year: num(v.year, 1900, 2200, 'El año'), cover_url: cover,
      info: { genres: list(i.genres), platforms: list(i.platforms), studio: text(i.studio, 100), episodes: num(i.episodes, 0, 99999, 'Episodios') },
      status: v.status, score: num(v.score, 0, 10, 'La nota'), parts, finished: v.finished || null, platform: text(v.platform, 80),
      hours: num(v.hours, 0, 99999, 'Las horas'), notes: text(v.notes, 5000), created: date(v.created) || now, updated: date(v.updated) || now,
    };
  }
  const same = (a, b) => a.id === b.id || (a.source_id && a.type === b.type && a.source === b.source && a.source_id === b.source_id);

  /* ---- almacén: se relee antes de cada cambio para no pisar otra pestaña ---- */
  function read() {
    let raw;
    try { raw = localStorage.getItem(KEY); } catch { throw new Error('Este navegador no permite guardar datos. Revisa si bloquea las cookies.'); }
    if (!raw) return [];
    try { const l = JSON.parse(raw); if (Array.isArray(l)) return l; } catch {}
    // Nunca se machaca una lista que no se entiende: se aparta
    localStorage.setItem(BAD, raw); localStorage.removeItem(KEY);
    return [];
  }
  function write(l) {
    try { localStorage.setItem(KEY, JSON.stringify(l)); }
    catch { throw new Error('No se ha podido guardar: el navegador no deja más espacio o está en modo privado'); }
    navigator.storage?.persist?.().catch(() => {}); // pide que no lo borre si falta espacio
  }

  /* ---- unir con otro dispositivo: gana el cambio más reciente de cada título ---- */
  const readGone = () => { try { const g = JSON.parse(localStorage.getItem(GONE)); return g && typeof g === 'object' ? g : {}; } catch { return {}; } };
  const writeGone = g => localStorage.setItem(GONE, JSON.stringify(g));
  const touched = () => window.nube?.changed();
  // El orden no puede depender del dispositivo, o nunca se pondrían de acuerdo
  const rank = x => [x.updated, x.cover_url ? '1' : '0', JSON.stringify(x)];
  const newer = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? -1 : 1; return 0; };
  function merge(lists, gones) {
    const gone = {}, limit = new Date(Date.now() - 365 * 864e5).toISOString();
    for (const g of gones) for (const [id, t] of Object.entries(g || {})) if (UUID.test(id) && date(t) > limit && !(gone[id] >= date(t))) gone[id] = date(t);
    const ids = new Set(), titles = new Set(), items = [];
    for (const x of lists.flat().sort(newer)) {
      if (ids.has(x.id)) continue;
      ids.add(x.id);
      const t = x.source_id && `${x.type}|${x.source}|${x.source_id}`;
      if (gone[x.id] >= x.updated || (t && titles.has(t))) continue;
      if (t) titles.add(t);
      items.push(x);
    }
    return { v: 1, items: items.sort((a, b) => (a.id < b.id ? -1 : 1)), gone: Object.fromEntries(Object.entries(gone).sort(([a], [b]) => (a < b ? -1 : 1))) };
  }
  const state = () => merge([read()], [readGone()]);

  /* ---- juegos ---- */
  const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };
  const words = s => String(s).normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => String(ROMAN[w] ?? w));
  let catalog;
  const load = () => catalog ||= (async () => {
    const r = await fetch('juegos.json?v=2'); if (!r.ok) throw 0;
    const d = await r.json();
    for (const j of d.juegos) {
      const w = words(j[1]), es = j[6] ? words(j[6]) : [];
      j.t = w.join(' '); j.s = ' ' + j.t + ' | ' + es.join(' ') + ' '; j.i = w.map(x => (/^\d+$/.test(x) ? x : x[0])).join('');
    }
    return d;
  })().catch(() => { catalog = null; throw new Error('No se ha podido cargar el catálogo de juegos. Revisa tu conexión.'); });
  // 's/…' Steam, 'w/…' y 't/…' Wikipedia (lo genera tools/caratulas.mjs)
  const BASES = { s: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/', w: 'https://upload.wikimedia.org/wikipedia/', t: 'https://thumb.wikimedia.org/wikipedia/' };
  const coverOf = j => (j[3] ? BASES[j[3][0]] + j[3].slice(2) : null);
  async function games(q) {
    const d = await load(), w = words(q), full = w.join(' ');
    if (!w.length) return [];
    const hits = [];
    d.juegos.forEach((j, pos) => {
      let pts = 0;
      // Cada palabra tiene que estar en el título o en sus iniciales («gta 5», «botw»)
      for (const x of w) { if (j.s.includes(' ' + x + ' ')) pts += 2.5; else if (x.length > 2 && j.i.startsWith(x)) pts += 2.3; else if (j.s.includes(' ' + x)) pts += 2; else if (x.length > 2 && (j.s.includes(x) || j.i.includes(x))) pts += 1; else return; }
      pts /= w.length;
      if (j.t === full) pts += 3; else if (j.t.startsWith(full)) pts += .1;
      hits.push([pts - pos / d.juegos.length, j]);
    });
    return hits.sort((a, b) => b[0] - a[0]).slice(0, 25).map(([, j]) => ({ type: 'game', source: 'wikidata', source_id: 'Q' + j[0], title: j[1], year: j[2] || null,
      cover_url: coverOf(j),
      info: { genres: j[4].map(i => d.generos[i]), platforms: j[5].map(i => d.plataformas[i]) } }));
  }

  /* ---- anime ---- */
  const cache = new Map();
  async function anime(q) {
    const k = q.toLowerCase(); if (cache.has(k)) return cache.get(k);
    const query = 'query($q:String){Page(perPage:20){media(search:$q,type:ANIME,isAdult:false,sort:SEARCH_MATCH){id title{romaji english} startDate{year} episodes genres coverImage{large} studios(isMain:true){nodes{name}}}}}';
    let r;
    try { r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables: { q } }), signal: AbortSignal.timeout(10000) }); }
    catch { throw new Error('No se puede conectar con AniList. Espera un momento y prueba otra vez.'); }
    if (!r.ok) throw new Error(r.status === 429 ? 'Demasiadas búsquedas seguidas. Espera un minuto.' : 'AniList no responde ahora mismo');
    const l = (await r.json()).data.Page.media.map(m => ({ type: 'anime', source: 'anilist', source_id: String(m.id), title: m.title.english || m.title.romaji,
      year: m.startDate?.year ?? null, cover_url: m.coverImage?.large ?? null, info: { genres: m.genres || [], platforms: [], studio: m.studios?.nodes?.[0]?.name ?? null, episodes: m.episodes } }));
    cache.set(k, l); return l;
  }

  return {
    KEY,
    all: async () => read(),
    async add(d) {
      const l = read(), it = clean({ ...d, updated: null });
      if (l.some(x => same(x, it))) throw new Error('Ese título ya está en tu lista');
      write([...l, it]); touched(); return it;
    },
    async set(id, d) {
      const l = read(), i = l.findIndex(x => x.id === id);
      if (i < 0) throw new Error('Ese título ya no existe');
      l[i] = clean({ ...l[i], ...d, id, created: l[i].created, updated: null }); write(l); touched(); return l[i];
    },
    // Pone carátula a los juegos guardados cuando aún no la había. Devuelve si ha cambiado algo
    async refill() {
      const lacks = x => x.source === 'wikidata' && (!x.cover_url || /\/apps\/[swt]\//.test(x.cover_url));
      if (!read().some(lacks)) return false;
      const d = await load(), covers = new Map(d.juegos.map(j => ['Q' + j[0], coverOf(j)])), l = read();
      let n = 0;
      for (const x of l) if (lacks(x) && covers.get(x.source_id)) { x.cover_url = covers.get(x.source_id); n++; }
      if (n) write(l);
      return n > 0;
    },
    async del(id) { writeGone({ ...readGone(), [id]: new Date().toISOString() }); write(read().filter(x => x.id !== id)); touched(); },
    state,
    clear() { for (const k of [KEY, GONE]) localStorage.removeItem(k); },
    // Une lo que llega de la nube. Devuelve si aquí hay algo que la nube no tiene
    absorb(remote) {
      if (!Array.isArray(remote?.items)) throw new Error('No se ha podido leer la copia de la nube');
      const theirs = remote.items.flatMap(x => { try { return [clean(x)]; } catch { return []; } });
      const before = JSON.stringify(state()), all = merge([read(), theirs], [readGone(), remote.gone]), after = JSON.stringify(all);
      if (after !== before) { write(all.items); writeGone(all.gone); dispatchEvent(new Event('lista')); }
      return after !== JSON.stringify(remote);
    },
    find: (type, q) => (type === 'anime' ? anime(q) : games(q)),
    // Une el archivo con lo que ya hay: no borra nada y, si coincide un título, gana el cambio más reciente
    async load(raw) {
      let src; try { src = JSON.parse(raw); } catch {}
      if (!Array.isArray(src)) throw new Error('Ese archivo no es una lista de Créditos');
      const l = read(), n = { added: 0, updated: 0, bad: 0 };
      for (const x of src) {
        let it; try { it = clean(x); } catch { n.bad++; continue; }
        const i = l.findIndex(y => same(y, it));
        if (i < 0) { l.push(it); n.added++; } else if (it.updated > l[i].updated) { l[i] = { ...it, id: l[i].id }; n.updated++; }
      }
      if (src.length && n.bad === src.length) throw new Error('Ese archivo no es una lista de Créditos');
      write(l); touched(); return n;
    },
  };
})();
