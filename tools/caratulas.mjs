// Completa las carátulas de juegos.json: primero Steam y, si no hay, la portada del artículo de Wikipedia.
// Solo se guardan direcciones, no imágenes. Uso: node tools/caratulas.mjs
// Va despacio a propósito para respetar el límite de Wikipedia. Si se corta, al repetirlo sigue donde estaba.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, '..', 'juegos.json');
const UA = { 'User-Agent': 'tierlist-catalog/1.0' };
const LANGS = ['en', 'es', 'fr', 'it', 'pt', 'de', 'ja', 'ru', 'pl'];
const CACHE = path.join(os.tmpdir(), 'tierlist-caratulas.jsonl');
const seen = new Map(fs.existsSync(CACHE) ? fs.readFileSync(CACHE, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const byId = new Map(data.juegos.map(j => ['Q' + j[0], j]));
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, opt = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...opt, headers: { ...UA, ...opt.headers }, signal: AbortSignal.timeout(90000) });
      if (r.status === 429) await sleep((+r.headers.get('retry-after') || 20) * 1000);
      if (!r.ok) throw new Error(new URL(url).host + ' ' + r.status);
      return await r.json();
    } catch (e) { if (i === 8) throw e; console.log('reintento:', e.message); await sleep(6000 * i); }
  }
}
const sparql = async query => (await get('https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json' }, body: new URLSearchParams({ query }) }))
  .results.bindings.map(b => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.replace('http://www.wikidata.org/entity/', '')])));
const values = ids => `VALUES ?g {${ids.map(x => 'wd:' + x).join(' ')}}`;
const found = new Map(); // id -> 's/…' (Steam) o 'w/…' (Wikipedia)

/* ---- Steam ---- */
const apps = new Map();
for (const c of chunk([...byId.keys()], 1500)) for (const r of await sparql(`SELECT ?g ?s WHERE { ${values(c)} ?g wdt:P1733 ?s }`)) if (/^\d+$/.test(r.s)) apps.set(+r.s, r.g);
for (const c of chunk([...apps.keys()], 100)) {
  const q = { ids: c.map(appid => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true } };
  const j = await get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + encodeURIComponent(JSON.stringify(q)));
  for (const it of j.response?.store_items || []) {
    const a = it.assets, g = apps.get(it.id); if (!a?.library_capsule || !g) continue;
    const old = found.get(g), app = +old?.split('/')[1];
    if (!old || it.id < app) found.set(g, `s/${it.id}/${a.library_capsule}`);
  }
}
console.log('Steam:', found.size, 'de', new Set(apps.values()).size);

/* ---- Wikipedia: se prefiere una imagen vertical, aunque sea de otro idioma ---- */
const wide = new Map();
for (const lang of LANGS) {
  const left = [...byId.keys()].filter(g => !found.has(g)), pages = new Map();
  for (const c of chunk(left, 1500)) for (const r of await sparql(`SELECT ?g ?t WHERE { ${values(c)} ?a schema:about ?g; schema:isPartOf <https://${lang}.wikipedia.org/>; schema:name ?t }`)) pages.set(r.t, r.g);
  let n = 0;
  for (const c of chunk([...pages.keys()].sort(), 50)) {
    const key = lang + '|' + c.join('|');
    if (!seen.has(key)) {
      const j = await get(`https://${lang}.wikipedia.org/w/api.php`, { method: 'POST', body: new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '330', pilimit: '50', pilicense: 'any', titles: c.join('|') }) });
      seen.set(key, (j.query?.pages || []).filter(p => p.thumbnail).map(p => ({ title: p.title, thumbnail: p.thumbnail })));
      fs.appendFileSync(CACHE, JSON.stringify([key, seen.get(key)]) + '\n');
      await sleep(2000);
    }
    for (const p of seen.get(key)) {
      const g = pages.get(p.title), t = p.thumbnail; if (!g || !t) continue;
      const u = new URL(t.source); if (!/^(upload|thumb)\.wikimedia\.org$/.test(u.hostname)) { console.log('host', u.hostname); continue; }
      const ref = (u.hostname[0] === 't' ? 't' : 'w') + u.pathname.replace('/wikipedia/', '/');
      if (t.height >= t.width) { found.set(g, ref); n++; } else if (!wide.has(g)) wide.set(g, ref);
    }
  }
  console.log(lang, 'artículos', pages.size, 'verticales', n);
}
for (const [g, r] of wide) if (!found.has(g)) found.set(g, r);
// Juegos sin artículo propio que redirigen a uno compartido («Pokémon Red»): solo se aceptan portadas verticales
for (const c of chunk([...byId].filter(([g]) => !found.has(g)), 50)) {
  const j = await get('https://en.wikipedia.org/w/api.php', { method: 'POST', body: new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '330', pilimit: '50', pilicense: 'any', redirects: '1', titles: c.map(([, x]) => x[1].replace(/[|#<>\[\]{}]/g, ' ')).join('|') }) });
  const to = new Map((j.query?.redirects || []).map(r => [r.from, r.to])), img = new Map((j.query?.pages || []).map(p => [p.title, p.thumbnail]));
  for (const [g, x] of c) {
    const t = img.get(to.get(x[1])); if (!t || t.height < t.width) continue;
    const u = new URL(t.source); if (u.hostname === 'upload.wikimedia.org' && u.pathname.startsWith('/wikipedia/en/')) { found.set(g, 'w' + u.pathname.replace('/wikipedia/', '/')); console.log('compartida:', x[1], '->', to.get(x[1])); }
  }
  await sleep(2000);
}
// Correcciones a mano
const POKE = 't/en/thumb/a/af/Pok%C3%A9mon_Red_and_Blue_cover_art.webp/330px-Pok%C3%A9mon_Red_and_Blue_cover_art.webp';
const FIX = { 'Pokémon Red': POKE, 'Pokémon Blue': POKE, 'Pokémon Green': POKE, 'Super Mario Advance': 'w/en/d/d8/Super_Mario_Advance_cover_art.jpg', 'Cyberpunk 2': null };
for (const [g, j] of byId) if (j[1] in FIX) FIX[j[1]] ? found.set(g, FIX[j[1]]) : found.delete(g);
for (const [g, j] of byId) j[3] = found.get(g) || 0;
fs.writeFileSync(FILE, JSON.stringify(data));
const no = data.juegos.filter(j => !j[3]);
console.log(`con carátula: ${data.juegos.length - no.length} de ${data.juegos.length}; ${Math.round(fs.statSync(FILE).size / 1024)} KB`);
console.log('sin carátula, los más conocidos:', no.slice(0, 40).map(j => j[1]).join(' · '));
