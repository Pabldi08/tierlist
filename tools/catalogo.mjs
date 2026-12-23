// Genera juegos.json a partir de Wikidata (datos CC0) y comprueba qué carátulas existen en Steam.
// Uso: node tools/catalogo.mjs            (lo descarga todo de nuevo)
//      node tools/catalogo.mjs --pulir    (solo repasa los nombres del archivo que ya existe)
import fs from 'node:fs';
import path from 'node:path';

const MIN = 5; // número mínimo de Wikipedias que hablan del juego
const OUT = path.join(import.meta.dirname, '..', 'juegos.json');
const BASE = `VALUES ?t {wd:Q7889 wd:Q4393107 wd:Q65963104 wd:Q209163} ?g wdt:P31 ?t; wikibase:sitelinks ?n. FILTER(?n >= ${MIN})`;
const UA = { 'User-Agent': 'creditos-catalog/1.0' };

const cap = s => s[0].toUpperCase() + s.slice(1);
const GENEROS = { '3D platform game': 'Plataformas en 3D', 'Dark fantasy video game': 'Fantasía oscura', 'Turn-based role-playing game': 'Rol por turnos', 'Roguelike deck-building game': 'Cartas roguelike', 'Farm life sim': 'Simulación de granja', 'Action roguelike': 'Roguelike de acción' };
const PLATS = { 'Microsoft Windows': 'PC (Windows)', 'Xbox Series X and Series S': 'Xbox Series X|S', 'Mac operating system': 'macOS', Mac: 'macOS', 'Nintendo Entertainment System': 'NES', 'Super Nintendo Entertainment System': 'Super Nintendo', 'ARM architecture': '', 'Java virtual machine': '' };
const genero = x => /^videojuego con /i.test(x) ? '' : cap(GENEROS[x] || x.replace(/^videojuegos? (de |en )?/i, '') || x);
function pulir(d) {
  const G = [], P = [], idx = (t, v) => { const i = t.indexOf(v); return i < 0 ? t.push(v) - 1 : i; };
  const map = (l, from, f, to) => [...new Set(l.map(i => f(from[i])).filter(Boolean))].map(x => idx(to, x));
  const juegos = d.juegos.map(j => [...j.slice(0, 4), map(j[4], d.generos, genero, G), map(j[5], d.plataformas, x => PLATS[x] ?? x, P), ...j.slice(6)]);
  fs.writeFileSync(OUT, JSON.stringify({ generado: d.generado, generos: G, plataformas: P, juegos }));
  console.log(`escritos: ${juegos.length}, con carátula: ${juegos.filter(j => j[3]).length}, ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
}
if (process.argv.includes('--pulir')) { pulir(JSON.parse(fs.readFileSync(OUT, 'utf8'))); process.exit(); }

async function sparql(query, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', signal: AbortSignal.timeout(90000),
        headers: { ...UA, Accept: 'application/sparql-results+json' }, body: new URLSearchParams({ query }) });
      if (!r.ok) throw new Error('Wikidata ' + r.status);
      return (await r.json()).results.bindings.map(b => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.replace('http://www.wikidata.org/entity/', '')])));
    } catch (e) { if (i === tries) throw e; console.log('reintento:', e.message); await new Promise(r => setTimeout(r, 8000 * i)); }
  }
}
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

const games = new Map();
for (const r of await sparql(`SELECT DISTINCT ?g ?n WHERE { ${BASE} }`)) games.set(r.g, { n: +r.n, year: null, steam: [], genres: new Set(), plats: new Set(), l: {} });
console.log('juegos:', games.size);

const labels = async (ids, langs) => {
  const m = new Map();
  for (const c of chunk(ids, 1500)) for (const r of await sparql(`SELECT ?g ?l (LANG(?l) AS ?k) WHERE { VALUES ?g {${c.map(x => 'wd:' + x).join(' ')}} ?g rdfs:label ?l. FILTER(LANG(?l) IN (${langs.map(x => `"${x}"`)})) }`))
    m.set(r.g, { ...m.get(r.g), [r.k]: r.l });
  return m;
};
for (const [id, l] of await labels([...games.keys()], ['es', 'en', 'mul'])) games.get(id).l = l;
for (const c of chunk([...games.keys()], 1500)) {
  const v = `VALUES ?g {${c.map(x => 'wd:' + x).join(' ')}}`;
  for (const r of await sparql(`SELECT ?g (MIN(YEAR(?d)) AS ?y) WHERE { ${v} ?g wdt:P577 ?d } GROUP BY ?g`)) games.get(r.g).year = +r.y || null;
  for (const r of await sparql(`SELECT ?g ?s WHERE { ${v} ?g wdt:P1733 ?s }`)) games.get(r.g).steam.push(r.s);
  for (const r of await sparql(`SELECT ?g ?x WHERE { ${v} ?g wdt:P136 ?x }`)) games.get(r.g).genres.add(r.x);
  for (const r of await sparql(`SELECT ?g ?x WHERE { ${v} ?g wdt:P400 ?x }`)) games.get(r.g).plats.add(r.x);
}
const all = [...games.values()], names = await labels([...new Set(all.flatMap(g => [...g.genres, ...g.plats]))].filter(x => /^Q\d+$/.test(x)), ['es', 'en', 'mul']);

// Solo se guardan los identificadores de Steam que de verdad tienen carátula vertical
const jobs = all.flatMap(g => g.steam.map(s => ({ g, s }))).filter(j => /^\d+$/.test(j.s));
let ok = 0;
await Promise.all(Array.from({ length: 16 }, async () => {
  for (let j; (j = jobs.pop());) {
    for (let i = 0; i < 3; i++) try {
      const r = await fetch(`https://cdn.cloudflare.steamstatic.com/steam/apps/${j.s}/library_600x900.jpg`, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
      if (r.ok && !(j.g.cover < +j.s)) { ok++; j.g.cover = +j.s; }
      break;
    } catch {}
  }
}));

const G = [], P = [], idx = (t, v) => { let i = t.indexOf(v); if (i < 0) i = t.push(v) - 1; return i; };
const juegos = [...games].sort((a, b) => b[1].n - a[1].n).flatMap(([id, g]) => {
  const title = g.l.en || g.l.mul || g.l.es; if (!title) return [];
  const es = g.l.es && g.l.es !== title ? g.l.es : 0;
  const lab = (set, order) => [...set].map(x => names.get(x)).filter(Boolean).map(n => order.map(k => n[k]).find(Boolean));
  return [[+id.slice(1), title, g.year || 0, g.cover || 0, lab(g.genres, ['es', 'mul', 'en']).slice(0, 4).map(x => idx(G, cap(x))), lab(g.plats, ['en', 'mul', 'es']).sort().map(x => idx(P, x)), ...(es ? [es] : [])]];
});
pulir({ generado: new Date().toISOString().slice(0, 10), generos: G, plataformas: P, juegos });
