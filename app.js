'use strict';
{
const TIERS = [['S',9,10],['A',8,8.9],['B',7,7.9],['C',5,6.9],['D',0,4.9]];
const STATUS = { game: { done:'Pasado', playing:'Jugando', pending:'Pendiente', dropped:'Abandonado' }, anime: { done:'Visto', playing:'Viendo', pending:'Pendiente', dropped:'Abandonado' } };
const PARTS = { game: ['Historia','Jugabilidad','Arte','Música'], anime: ['Historia','Personajes','Animación','Música'] };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const nf = n => n == null ? '–' : n === 10 ? '10' : n.toFixed(1).replace('.', ',');
const tierOf = n => n == null ? '' : TIERS.find(t => n >= t[1])[0];
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mem = { get(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

/* ---- datos ---- */
const api = window.api;
let items = [], type = mem.get('type', 'game'), view = mem.get('view', 'tier'), filter = 'all', sort = 'score', query = '';
const put = it => { const i = items.findIndex(x => x.id === it.id); i < 0 ? items.push(it) : items[i] = it; };
const byScore = (a, b) => (b.score ?? -1) - (a.score ?? -1) || a.title.localeCompare(b.title, 'es');

/* ---- piezas ---- */
const INKS = [['#25222d','#d92f45'],['#f3f1f6','#2c62c9'],['#54458f','#f3b61f'],['#f3b61f','#d92f45'],['#0f5f5a','#f3f1f6'],['#f0a3b1','#54458f'],['#2c62c9','#f3b61f'],['#d92f45','#f3f1f6'],['#a9d6c4','#25222d']];
const lum = h => [1,3,5].reduce((s, i, k) => s + parseInt(h.slice(i, i + 2), 16) * [.3,.59,.11][k], 0);
function art(it) {
  let h = 7; for (const c of it.title) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [b, f] = INKS[h % INKS.length], src = it.cover_url;
  return `<span class="art" data-b="${b}" data-f="${f}"><i class="m${(h >>> 5) % 4}"></i><b lang="en" data-t="${lum(b) > 140 ? '#25222d' : '#fff'}">${esc(it.title)}</b>${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" draggable="false">` : ''}</span>`;
}
// Los colores se aplican por script para no necesitar estilos en línea (CSP)
function paint(root) {
  root.querySelectorAll('.art').forEach(a => { a.style.setProperty('--b', a.dataset.b); a.style.setProperty('--f', a.dataset.f); const t = a.querySelector('b'), w = Math.max(...t.textContent.split(/[\s-]+/).map(x => x.length)); t.style.color = t.dataset.t; t.style.fontSize = Math.min(15, Math.max(9, 112 / w)) + 'cqw'; });
}
document.addEventListener('error', e => { if (e.target.matches?.('.art img')) e.target.remove(); }, true);
// Los logotipos apaisados se ven enteros en vez de recortados
document.addEventListener('load', e => { const i = e.target; if (i.matches?.('.art img') && i.naturalWidth > i.naturalHeight * 1.05) i.classList.add('wide'); }, true);
const cover = it => `<button class="item" data-id="${it.id}" aria-label="${esc(it.title)}, ${it.score == null ? 'sin nota' : nf(it.score)}">${art(it)}${it.score == null ? '' : `<span class="score">${nf(it.score)}</span>`}</button>`;
const detail = it => [it.year, it.type === 'game' ? it.platform : it.info?.studio].filter(Boolean).map(esc).join(', ');

/* ---- vistas ---- */
// Safari borra lo guardado por las webs que no se usan en 7 días, salvo si están en la pantalla de inicio
const APPLE = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IOS = APPLE && !navigator.standalone ? '<p class="ios"><strong>En iPhone y iPad:</strong> antes de empezar, pulsa Compartir y «Añadir a pantalla de inicio», y usa la app desde ese icono. Si no, Safari puede borrar tu lista tras unos días sin usarla.</p>' : '';
function render() {
  document.querySelectorAll('[data-type]').forEach(b => b.setAttribute('aria-pressed', b.dataset.type === type));
  document.querySelectorAll('[data-view]').forEach(b => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const mine = items.filter(i => i.type === type), main = $('#main');
  if (!mine.length) main.innerHTML = `<section class="empty"><h2>${type === 'game' ? '¿Cuál fue el último juego que te pasaste?' : '¿Cuál fue el último anime que terminaste?'}</h2><p>Búscalo, ponle nota y aparecerá en su tier.</p><button class="big" data-add>Añadir ${type === 'game' ? 'juego' : 'anime'}</button><p>${nube.info() ? '' : '<button class="text" data-opensync="join">Ya la tengo en otro dispositivo</button>'}<button class="text" data-load>Cargar una lista</button></p>${IOS}</section>`;
  else if (view === 'tier') renderTier(mine, main); else renderList(mine, main);
  paint(main);
}
function renderTier(mine, main) {
  const scored = mine.filter(i => i.score != null).sort(byScore), tray = mine.filter(i => i.score == null && i.status === 'done');
  const avg = scored.length ? scored.reduce((s, i) => s + i.score, 0) / scored.length : null;
  main.innerHTML = `<p class="sum">${scored.length} con nota${avg == null ? '' : `, media de ${nf(Math.round(avg * 10) / 10)}`}</p>`
    + `<section class="band tray" data-tier="" ${tray.length ? '' : 'hidden'}><h2>Sin nota: arrástralos a su tier</h2><div class="covers">${tray.map(cover).join('')}</div></section>`
    + TIERS.map(([t, lo, hi]) => { const l = scored.filter(i => tierOf(i.score) === t);
      return `<section class="band ${t}" data-tier="${t}" aria-label="Tier ${t}"><div class="side"><span class="letter">${t}</span><small>${lo ? `${lo} a ${t === 'S' ? 10 : nf(hi)}` : 'Menos de 5'}</small></div><div class="covers">${l.map(cover).join('') || '<p class="none">Nada por aquí todavía</p>'}</div></section>`; }).join('');
}
function renderList(mine, main) {
  const st = STATUS[type], n = k => mine.filter(i => i.status === k).length;
  main.innerHTML = `<div class="tools"><div class="chips" role="group" aria-label="Estado"><button data-filter="all">Todos ${mine.length}</button>${Object.entries(st).map(([k, v]) => `<button data-filter="${k}">${v} ${n(k)}</button>`).join('')}</div>
    <div class="two"><input id="lq" type="search" placeholder="Filtrar por título" aria-label="Filtrar por título" value="${esc(query)}"><select id="sort" aria-label="Ordenar"><option value="score">Por nota</option><option value="new">Recientes</option><option value="az">A-Z</option></select></div></div><ul class="rows"></ul>`
    + `<section class="end"><h2>En todos tus dispositivos</h2><p data-sync></p><button class="text" data-opensync></button><button class="text" data-opensync="scan">Escanear QR</button><h2>Tu copia</h2><p>Tu lista se guarda sola en este navegador. Descárgala si quieres tener una copia en un archivo.</p><button class="text" data-save>Descargar mi lista</button><button class="text" data-load>Cargar una lista</button>${IOS}</section>`;
  $('#sort').value = sort; rows(); syncText();
}
function rows() {
  document.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.filter === filter));
  const l = items.filter(i => i.type === type && (filter === 'all' || i.status === filter) && plain(i.title).includes(plain(query)))
    .sort(sort === 'az' ? (a, b) => a.title.localeCompare(b.title, 'es') : sort === 'new' ? (a, b) => b.created.localeCompare(a.created) : byScore);
  const ul = $('.rows');
  ul.innerHTML = l.map(i => `<li><button class="row" data-open="${i.id}">${art(i)}<span><strong>${esc(i.title)}</strong><span class="d">${detail(i)}</span><span class="d">${STATUS[type][i.status]}</span></span><span class="pill ${tierOf(i.score)}">${nf(i.score)}</span></button></li>`).join('') || '<li class="msg">No hay nada con ese filtro.</li>';
  paint(ul);
}

/* ---- avisos ---- */
let tt;
function toast(msg, undo) {
  const t = $('#toast'); t.textContent = ''; const s = document.createElement('span'); s.textContent = msg; t.append(s);
  if (undo) { const b = document.createElement('button'); b.textContent = 'Deshacer'; b.onclick = () => { t.classList.remove('on'); undo(); }; t.append(b); }
  // Un <dialog> modal tapa todo lo demás: el aviso va dentro del que esté abierto
  (document.querySelector('dialog[open]') || document.body).append(t);
  t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 3500);
}
async function change(id, d, msg) {
  const old = items.find(i => i.id === id), prev = Object.fromEntries(Object.keys(d).map(k => [k, old[k]]));
  put({ ...old, ...d }); render();
  try { put(await api.set(id, d)); if (msg) toast(msg, () => change(id, prev)); } catch (e) { put(old); render(); toast(e.message); }
}

/* ---- buscador ---- */
let found = [], timer, turn = 0;
const lock = () => document.body.classList.toggle('lock', !!document.querySelector('dialog[open]'));
function openFinder() {
  $('#q').value = ''; $('#q').placeholder = type === 'game' ? 'Busca un juego' : 'Busca un anime'; $('#q').setAttribute('aria-label', $('#q').placeholder);
  found = []; $('#results').innerHTML = `<p class="msg">Escribe al menos dos letras.</p>`;
  if (!$('#finder').open) $('#finder').showModal(); $('#q').focus(); lock();
}
async function find() {
  const q = $('#q').value.trim(), me = ++turn, box = $('#results');
  if (q.length < 2) { found = []; box.innerHTML = ''; return; }
  const manual = `<button class="text" data-manual>Añadir «${esc(q)}» a mano</button>`;
  try {
    const r = await api.find(type, q); if (me !== turn) return; found = r;
    box.innerHTML = (r.length ? '' : `<p class="msg">No aparece nada con ese nombre.</p>`) + r.map((x, i) => { const own = items.find(y => y.source_id && y.type === x.type && y.source === x.source && y.source_id === x.source_id);
      return `<button class="row" ${own ? `data-open="${own.id}"` : `data-pick="${i}"`}>${art(x)}<span><strong>${esc(x.title)}</strong><span class="d">${[x.year, x.info.studio].filter(Boolean).map(esc).join(', ')}</span><span class="d">${esc(x.info.genres.slice(0, 3).join(', '))}</span></span>${own ? `<span class="pill ${tierOf(own.score)}">${nf(own.score)}</span>` : '<span></span>'}</button>`; }).join('') + manual;
  } catch (e) { if (me !== turn) return; box.innerHTML = `<p class="msg">${esc(e.message)}</p>${manual}`; }
  paint(box);
}
$('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(find, 350); });
$('#finder form').addEventListener('submit', e => { if (e.submitter?.value !== 'x' || document.activeElement === $('#q')) { e.preventDefault(); clearTimeout(timer); find(); $('#q').blur(); } });
$('#finder .text').addEventListener('click', e => { e.preventDefault(); $('#finder').close(); });

/* ---- ficha ---- */
let draft;
function openEditor(it) {
  draft = structuredClone(it); draft.parts ||= {}; draft.info ||= {};
  const g = draft.type === 'game', st = STATUS[draft.type], plats = draft.info.platforms || [];
  $('#form').innerHTML = `<div class="head">${art(draft)}<div><h2>${esc(draft.title)}</h2><p>${esc([draft.year, draft.info.studio, draft.info.episodes && draft.info.episodes + ' episodios'].filter(Boolean).join(', '))}</p><p>${esc((draft.info.genres || []).slice(0, 3).join(', '))}</p></div></div>
  <div class="edit">
    <div class="note"><label class="lab" for="score">Nota global</label><output for="score"></output><div class="step"><button type="button" data-step="-0.1" aria-label="Bajar una décima">−</button><button type="button" data-step="0.1" aria-label="Subir una décima">+</button><button type="button" data-clear>Quitar</button></div><input id="score" type="range" min="0" max="10" step="0.1"></div>
    <details><summary>Puntuar por apartados</summary>${PARTS[draft.type].map((p, i) => `<div class="part"><label for="p${i}">${p}</label><input id="p${i}" data-part="${p}" type="range" min="0" max="10" step="0.5" value="${draft.parts[p] ?? 5}"><output>${nf(draft.parts[p])}</output></div>`).join('')}<button type="button" class="text" data-avg></button></details>
    <div><span class="lab">Estado</span><div class="chips" role="group" aria-label="Estado">${Object.entries(st).map(([k, v]) => `<button type="button" data-status="${k}">${v}</button>`).join('')}</div></div>
    <div class="grid2"><div><label for="fin">Terminado el</label><input id="fin" type="date" value="${esc(draft.finished)}"></div>${g ? `<div><label for="hrs">Horas</label><input id="hrs" inputmode="decimal" placeholder="Ej. 40" value="${draft.hours == null ? '' : String(draft.hours).replace('.', ',')}"></div>` : ''}</div>
    ${g ? `<div><label for="plat">Dónde lo jugaste</label>${plats.length ? `<select id="plat"><option value="">Sin indicar</option>${[...new Set([...plats, ...(draft.platform ? [draft.platform] : [])])].map(p => `<option ${p === draft.platform ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>` : `<input id="plat" value="${esc(draft.platform)}" placeholder="Ej. PC">`}</div>` : ''}
    <div><label for="txt">Comentario</label><textarea id="txt" rows="3">${esc(draft.notes)}</textarea></div>
  </div>
  <div class="acts">${draft.id ? '<button type="button" class="text" data-del>Eliminar</button>' : ''}<button type="button" class="text" data-cancel>Cancelar</button><button class="big">${draft.id ? 'Guardar' : 'Añadir'}</button></div>`;
  paint($('#form')); sync(); if (!$('#editor').open) $('#editor').showModal(); lock();
}
function sync() {
  const f = $('#form'), t = tierOf(draft.score);
  f.querySelector('.head').className = 'head ' + t;
  f.querySelector('.note output').textContent = nf(draft.score); $('#score').value = draft.score ?? 5;
  f.querySelector('[data-clear]').hidden = draft.score == null;
  f.querySelectorAll('[data-status]').forEach(b => b.setAttribute('aria-pressed', b.dataset.status === draft.status));
  const v = Object.values(draft.parts), a = f.querySelector('[data-avg]'); a.hidden = !v.length;
  if (v.length) { a.dataset.avg = Math.round(v.reduce((x, y) => x + y, 0) / v.length * 10) / 10; a.textContent = `Usar la media (${nf(+a.dataset.avg)}) como nota global`; }
}
$('#form').addEventListener('input', e => {
  if (e.target.id === 'score') { draft.score = +e.target.value; sync(); }
  if (e.target.dataset.part) { draft.parts[e.target.dataset.part] = +e.target.value; e.target.nextElementSibling.textContent = nf(+e.target.value); sync(); }
});
$('#form').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.step) { draft.score = Math.min(10, Math.max(0, Math.round(((draft.score ?? 5) + +d.step) * 10) / 10)); sync(); }
  if ('clear' in d) { draft.score = null; sync(); }
  if (d.avg) { draft.score = +d.avg; sync(); }
  if (d.status) { draft.status = d.status; sync(); }
  if ('cancel' in d) $('#editor').close();
  if ('del' in d) {
    const old = items.find(i => i.id === draft.id);
    try { await api.del(old.id); } catch (x) { return toast(x.message); }
    items = items.filter(i => i !== old); $('#editor').close(); render();
    toast('Eliminado: ' + old.title, async () => { try { put(await api.add(old)); render(); } catch (x) { toast(x.message); } });
  }
});
$('#form').addEventListener('submit', async e => {
  e.preventDefault(); const big = $('#form .big'), h = $('#hrs')?.value.trim().replace(',', '.');
  if (h && !(+h >= 0)) return toast('Las horas tienen que ser un número');
  Object.assign(draft, { finished: $('#fin').value || null, notes: $('#txt').value.trim() || null, ...(draft.type === 'game' && { hours: h ? +h : null, platform: $('#plat').value || null }) });
  const isNew = !draft.id; big.disabled = true;
  try {
    put(isNew ? await api.add(draft) : await api.set(draft.id, draft)); $('#editor').close(); render();
    // Al añadir se vuelve al buscador, para meter varios seguidos
    if (isNew) openFinder(); toast(isNew ? 'Añadido: ' + draft.title : 'Guardado');
  } catch (x) { toast(x.message); } finally { big.disabled = false; }
});
document.querySelectorAll('dialog').forEach(d => d.addEventListener('close', () => { if (d.contains($('#toast'))) (document.querySelector('dialog[open]') || document.body).append($('#toast')); lock(); }));

/* ---- arrastrar: con ratón al mover, con el dedo al mantener pulsado ---- */
let drag = null, skip = false;
const main = $('#main');
function lift(d) {
  const r = d.el.getBoundingClientRect(); d.on = true; d.dx = d.x - r.left; d.dy = d.y - r.top;
  d.ghost = d.el.cloneNode(true); d.ghost.className = 'item ghost'; d.ghost.style.width = r.width + 'px'; document.body.append(d.ghost);
  d.el.classList.add('lift'); document.body.classList.add('dragging'); navigator.vibrate?.(12); move(d); loop();
}
function move(d) {
  d.ghost.style.transform = `translate(${d.x - d.dx}px,${d.y - d.dy}px) scale(1.12) rotate(-3deg)`;
  const b = document.elementFromPoint(d.x, d.y)?.closest('.band'); if (b === d.over) return;
  d.over?.classList.remove('over'); b?.classList.add('over'); d.over = b;
}
function loop() {
  if (!drag?.on) return; const top = 130, bot = innerHeight - 130;
  const v = drag.y < top ? (drag.y - top) / 8 : drag.y > bot ? (drag.y - bot) / 8 : 0; if (v) { scrollBy(0, v); move(drag); }
  requestAnimationFrame(loop);
}
function drop(ok) {
  const d = drag; drag = null; if (!d) return; clearTimeout(d.hold); if (!d.on) return;
  d.ghost.remove(); d.el.classList.remove('lift'); d.over?.classList.remove('over'); document.body.classList.remove('dragging');
  skip = true; setTimeout(() => skip = false, 60);
  if (!ok || !d.over) return;
  const it = items.find(i => i.id === d.el.dataset.id), t = d.over.dataset.tier; if (tierOf(it.score) === t) return;
  if (!t) return change(it.id, { score: null }, `${it.title}, sin nota`);
  const [, lo, hi] = TIERS.find(x => x[0] === t), score = it.score == null ? (t === 'D' ? 4 : t === 'C' ? 6 : lo + .5) : Math.min(hi, Math.max(lo, it.score));
  change(it.id, { score }, `${it.title}: ${nf(score)}`);
}
main.addEventListener('pointerdown', e => {
  const el = e.target.closest('.item'); if (!el || e.button || drag) return;
  const d = drag = { el, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' };
  if (d.touch) d.hold = setTimeout(() => drag === d && lift(d), 260);
});
addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return; drag.x = e.clientX; drag.y = e.clientY;
  if (drag.on) return move(drag);
  if (Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 7) drag.touch ? (clearTimeout(drag.hold), drag = null) : lift(drag);
});
addEventListener('pointerup', e => drag?.id === e.pointerId && drop(true));
addEventListener('pointercancel', e => drag?.id === e.pointerId && drop(false));
addEventListener('keydown', e => e.key === 'Escape' && drop(false));
document.addEventListener('touchmove', e => { if (drag?.on) e.preventDefault(); }, { passive: false });
main.addEventListener('contextmenu', e => { if (e.target.closest('.item')) e.preventDefault(); });
main.addEventListener('dragstart', e => e.preventDefault());

/* ---- sincronización ---- */
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : `el ${new Date(t).toLocaleString('es', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`; };
function syncText() {
  const i = nube.info(), s = nube.status();
  const msg = !i ? 'Usa la misma lista en el móvil y en el ordenador. Sin cuentas: solo escanear un QR.' : s.state === 'error' ? s.msg : s.state === 'busy' && !i.at ? 'Sincronizando…' : i.at ? `Sincronizada ${ago(i.at)}.` : 'Pendiente de sincronizar.';
  document.querySelectorAll('[data-sync]').forEach(p => p.textContent = msg);
  document.querySelectorAll('.end [data-opensync=""]').forEach(b => b.textContent = i ? 'Conectar otro dispositivo' : 'Sincronizar mis dispositivos');
}
const lib = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)?.dataset.ready) return ok(); const x = document.createElement('script'); x.src = src; x.onload = () => { x.dataset.ready = 1; ok(); }; x.onerror = () => { x.remove(); no(new Error('No se ha podido cargar. Revisa tu conexión.')); }; document.head.append(x); });
let stopSync = () => {}; // para la cámara o la cuenta atrás de lo que esté abierto
function openSync(mode) {
  stopSync(); stopSync = () => {};
  const i = nube.info(), box = $('#syncbox');
  if (mode === 'scan') box.innerHTML = `<h2>Escanear QR</h2><p>En el otro dispositivo, abre Colección y pulsa «Conectar otro dispositivo».</p><div class="cam"><video playsinline muted></video><i></i><i></i><i></i><i></i></div><p class="bad" role="alert"></p><p><button class="text" data-opensync="join">Escribir el código</button></p>`;
  else if (mode === 'link') box.innerHTML = `<h2>¿Conectar este dispositivo?</h2><p>Tendrá la misma lista que el dispositivo del QR. Si aquí ya hay títulos, se juntarán con los de allí. Hazlo solo si el QR es tuyo.</p>${APPLE && !navigator.standalone ? '<p><strong>¿Usas la app desde la pantalla de inicio?</strong> No pulses Conectar aquí: abre la app desde su icono y pulsa «Escanear QR».</p>' : ''}<p class="bad" role="alert"></p><button class="big" data-link>Conectar</button>`;
  else if (mode === 'join') box.innerHTML = `<h2>Conectar con mi lista</h2><p>En el otro dispositivo, abre Colección y pulsa «Conectar otro dispositivo». Si aquí ya tienes títulos, se juntan con los de allí.</p>
      <button class="big" data-opensync="scan">Escanear QR</button><label for="code" class="or">O escribe el código</label>
      <div class="two"><input id="code" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"><button class="big" data-join>Conectar</button></div><p class="bad" role="alert"></p>`;
  else if (!i) box.innerHTML = `<h2>Tu lista en todas partes</h2><p>Escanea un QR con el móvil y tendrás la misma lista en los dos sitios. Se guarda cifrada en la nube: solo tus dispositivos pueden leerla.</p>
      <button class="big" data-create>Crear mi QR</button><p><button class="text" data-opensync="join">Ya la tengo en otro dispositivo</button></p>`;
  else {
    box.innerHTML = `<h2>Conecta otro dispositivo</h2><div class="card wait" data-tier="S"><div class="grip"></div><div class="label"><div class="qr" role="img" aria-label="Código QR para conectar otro dispositivo"></div><div class="over"><b>Creando…</b></div></div><div class="meter" aria-hidden="true">${TIERS.map(t => `<span class="${t[0]}"><i></i><b>${t[0]}</b></span>`).join('')}</div><div class="pins"></div></div>
      <p class="left" role="status"></p><p>Escanéalo con la cámara. Si en el iPhone usas la app desde su icono, ábrela y pulsa «Escanear QR».</p>
      <details><summary>Código y opciones</summary><p class="code">${nube.show(i.code)}</p><button class="text" data-copy>Copiar código</button>
      <p><strong>Guárdalo bien:</strong> quien lo tenga puede ver y cambiar tu lista, y es la única forma de recuperarla si pierdes tus dispositivos. No caduca, al contrario que el QR.</p>
      <p data-sync></p><p><button class="text" data-leave>Dejar de sincronizar aquí</button><button class="text" data-erase>Borrar de la nube</button></p></details>`;
    showCard();
  }
  syncText(); if (!$('#sync').open) $('#sync').showModal(); lock();
  if (mode === 'scan') scan(); else if (mode !== 'join') $('#sync .big')?.focus();
}

/* El QR va en una tarjeta de memoria que baja de tier cada minuto hasta caducar */
function qrSvg(url) {
  const q = qrcode(0, 'Q'); q.addData(url); q.make();
  const n = q.getModuleCount(), c = (n - 5) / 2, eye = (r, k) => (r < 7 && (k < 7 || k >= n - 7)) || (r >= n - 7 && k < 7);
  const on = (r, k) => r >= 0 && k >= 0 && r < n && k < n && q.isDark(r, k) && !eye(r, k) && !(r >= c && r < c + 5 && k >= c && k < c + 5);
  let d = '';
  // Módulos unidos, redondeados solo en las esquinas libres: se leen mejor que puntos sueltos
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (on(r, k)) {
    const u = on(r - 1, k), l = on(r, k - 1), b = on(r + 1, k), g = on(r, k + 1), a = free => (free ? .45 : 0), [tl, tr, br, bl] = [a(!u && !l), a(!u && !g), a(!b && !g), a(!b && !l)];
    d += `M${k + tl} ${r}H${k + 1 - tr}a${tr} ${tr} 0 0 1 ${tr} ${tr}V${r + 1 - br}a${br} ${br} 0 0 1 ${-br} ${br}H${k + bl}a${bl} ${bl} 0 0 1 ${-bl} ${-bl}V${r + tl}a${tl} ${tl} 0 0 1 ${tl} ${-tl}`;
  }
  const eyes = [[0, 0, '#d92f45'], [n - 7, 0, '#2c62c9'], [0, n - 7, '#127a4d']].map(([x, y, f]) => `<rect x="${x + .5}" y="${y + .5}" width="6" height="6" rx="1.7" fill="none" stroke="#25222d"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx=".9" fill="${f}"/>`).join('');
  return `<svg viewBox="-3 -3 ${n + 6} ${n + 6}"><path d="${d}" fill="#25222d"/>${eyes}<rect x="${c + .3}" y="${c + .3}" width="4.4" height="4.4" rx="1.1" fill="#d92f45"/><text x="${n / 2}" y="${n / 2 + 1.25}" text-anchor="middle" font-family="Dela" font-size="3.4" fill="#fff">S</text></svg>`;
}
async function showCard() {
  let live = true, p = null, used = false, tick, poll;
  stopSync = () => { live = false; clearInterval(tick); clearInterval(poll); if (p && !used && Date.now() < p.ends) nube.pair.cancel(p.token).catch(() => {}); };
  const card = $('.card'), over = $('.card .over'), left = $('#sync .left');
  const end = (cls, msg, note, again) => { clearInterval(tick); clearInterval(poll); card.classList.add(cls); over.innerHTML = `<b>${msg}</b>${again ? '<button type="button" class="big" data-again>Nuevo QR</button>' : ''}`; left.textContent = note; };
  try {
    const [x] = await Promise.all([nube.pair.create(), lib('lib/qrcode.js')]);
    p = x; if (!live) return nube.pair.cancel(p.token).catch(() => {});
  } catch (e) { if (live) end('off', 'Sin QR', e.message, true); return; }
  $('.card .qr').innerHTML = qrSvg(p.url); card.classList.remove('wait'); over.textContent = '';
  const bars = [...card.querySelectorAll('.meter i')];
  const draw = () => {
    const ms = p.ends - Date.now(), gone = (1 - ms / p.ms) * 5; // 0 a 5
    if (ms <= 0) { p = null; card.dataset.tier = ''; return end('off', 'Caducado', 'Este QR ya no sirve.', true); }
    card.dataset.tier = TIERS[Math.min(4, Math.floor(gone))][0];
    bars.forEach((b, k) => b.style.transform = `scaleX(${Math.min(1, Math.max(0, k + 1 - gone))})`);
    const s = Math.ceil(ms / 1000), t = `Caduca en ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}. Un solo uso.`; if (left.textContent !== t) left.textContent = t;
  };
  left.removeAttribute('role'); draw(); tick = setInterval(draw, 250);
  poll = setInterval(async () => {
    try { if (await nube.pair.alive(p.token) || !live || !p) return; } catch { return; }
    if (Date.now() < p.ends - 4000) { used = true; card.dataset.tier = 'B'; navigator.vibrate?.(30); end('done', '¡Conectado!', 'El otro dispositivo ya tiene tu lista.'); setTimeout(() => nube.run(), 2500); }
  }, 3000);
}
async function connect(token) {
  const code = await nube.pair.redeem(token);
  if (nube.info()?.code !== code) await nube.join(code);
  stopSync(); stopSync = () => {}; $('#sync').close(); await load(); toast(nube.status().state === 'error' ? nube.status().msg : 'Conectado: tu lista ya está aquí');
}
async function scan() {
  const video = $('.cam video'), bad = $('#syncbox .bad'); let live = true, stream;
  stopSync = () => { live = false; stream?.getTracks().forEach(t => t.stop()); };
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no deja usar la cámara. Escribe el código.');
    [stream] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }), lib('lib/jsqr.js')]);
    if (!live) return stream.getTracks().forEach(t => t.stop());
    video.srcObject = stream; await video.play();
  } catch (e) { if (live) { stopSync(); bad.textContent = e.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Actívalo en los ajustes o escribe el código.' : e.name === 'NotFoundError' ? 'No se ha encontrado ninguna cámara. Escribe el código.' : e.name === 'NotReadableError' ? 'Otra aplicación está usando la cámara.' : e.message; } return; }
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  let ignore = '';
  while (live) {
    if (video.videoWidth) {
      const k = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight)); cv.width = video.videoWidth * k; cv.height = video.videoHeight * k;
      cx.drawImage(video, 0, 0, cv.width, cv.height);
      const r = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
      if (r?.data && r.data !== ignore) {
        ignore = r.data; const token = nube.pair.parse(r.data);
        if (!token) bad.textContent = 'Ese QR no es de Créditos.';
        else {
          navigator.vibrate?.(30); $('.cam').classList.add('got'); bad.textContent = 'Conectando…';
          try { await connect(token); return; } catch (x) { if (!live) return; $('.cam').classList.remove('got'); bad.textContent = x.message; }
        }
      }
    }
    await new Promise(r => setTimeout(r, 120));
  }
}
let linkToken = null;
function fromLink() {
  if (!location.hash.startsWith('#c=')) return;
  linkToken = nube.pair.parse(location.hash); history.replaceState(null, '', location.pathname); // que no quede en el historial
  if (linkToken) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); openSync('link'); }
}
addEventListener('hashchange', fromLink);

async function syncClick(d, b) {
  if ('opensync' in d) return openSync(d.opensync);
  if ('again' in d) return openSync();
  if ('copy' in d) { try { await navigator.clipboard.writeText(nube.show(nube.info().code)); toast('Código copiado'); } catch { toast('No se ha podido copiar. Apúntalo a mano.'); } }
  if ('create' in d) { b.disabled = true; await nube.create(); openSync(); }
  if ('link' in d) { b.disabled = true; try { await connect(linkToken); } catch (x) { $('#syncbox .bad').textContent = x.message; } }
  if ('join' in d) {
    b.disabled = true;
    try { await nube.join($('#code').value); $('#sync').close(); await load(); toast(nube.status().state === 'error' ? nube.status().msg : 'Conectado: tu lista ya está aquí'); }
    catch (x) { $('#syncbox .bad').textContent = x.message; b.disabled = false; }
  }
  if ('leave' in d) { nube.leave(); $('#sync').close(); render(); toast('Este dispositivo ya no se sincroniza. Tu lista sigue aquí.'); }
  if ('erase' in d) {
    if (!('sure' in d)) { d.sure = ''; b.textContent = 'Pulsa otra vez para borrar'; return; }
    try { await nube.erase(); $('#sync').close(); render(); toast('Borrada de la nube. Sigue guardada en este dispositivo.'); } catch (x) { toast(x.message); }
  }
}
// El aviso de cierre puede llegar cuando ya se ha vuelto a abrir
$('#sync').addEventListener('close', () => { if ($('#sync').open) return; stopSync(); stopSync = () => {}; $('#syncbox').textContent = ''; });
$('#sync form').addEventListener('submit', e => { if (e.submitter?.value === 'x') { stopSync(); stopSync = () => {}; } else { e.preventDefault(); $('#syncbox [data-join]')?.click(); } });
nube.on(s => { syncText(); if (s.state === 'gone') { render(); toast('Se ha borrado la copia de la nube. Tu lista sigue en este dispositivo.'); } });
// Ha llegado algo de otro dispositivo. Si hay una ficha abierta, se pinta al cerrarla
let late = false;
const arrived = () => { if (document.querySelector('dialog[open]') || drag) late = true; else { late = false; load(); } };
addEventListener('lista', arrived);
addEventListener('pointerup', () => setTimeout(() => late && arrived(), 100));
document.querySelectorAll('dialog').forEach(d => d.addEventListener('close', () => late && arrived()));

/* ---- navegación ---- */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || skip) return; const d = b.dataset;
  if (d.type) { type = d.type; filter = 'all'; query = ''; mem.set('type', type); render(); scrollTo(0, 0); }
  if (d.view) { view = d.view; mem.set('view', view); render(); scrollTo(0, 0); }
  if (b.id === 'add' || 'add' in d) openFinder();
  if (d.filter) { filter = d.filter; rows(); }
  if (b.classList.contains('item')) openEditor(items.find(i => i.id === d.id));
  if (d.open) openEditor(items.find(i => i.id === d.open));
  if (d.pick) openEditor({ ...found[d.pick], status: 'done', score: null });
  if ('save' in d) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(items, null, 1)], { type: 'application/json' }));
    a.download = `creditos-${new Date().toLocaleDateString('sv')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  if ('load' in d) $('#file').click();
  syncClick(d, b);
  if ('manual' in d) openEditor({ type, title: $('#q').value.trim(), status: 'done', score: null, info: { genres: [], platforms: [] } });
});
main.addEventListener('input', e => { if (e.target.id === 'lq') { query = e.target.value; rows(); } if (e.target.id === 'sort') { sort = e.target.value; rows(); } });
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const n = await api.load(await f.text()); await load(); toast(`Lista cargada: ${n.added} nuevos, ${n.updated} actualizados${n.bad ? `, ${n.bad} no válidos` : ''}`); } catch (x) { toast(x.message); }
});
async function load() { try { items = await api.all(); render(); } catch (e) { if (items.length) return toast(e.message); main.innerHTML = '<section class="empty"><h2>No se puede cargar tu lista</h2><p></p><button class="big">Reintentar</button></section>'; main.querySelector('p').textContent = e.message; main.querySelector('.big').onclick = load; } }
// Cambios hechos en otra pestaña
addEventListener('storage', e => { if (e.key === api.KEY && !document.querySelector('dialog[open]') && !drag) load(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.querySelector('dialog[open]') && !drag && document.activeElement?.id !== 'lq') load(); });
load().then(() => { fromLink(); return nube.run(); }).then(() => api.refill()).then(changed => changed && !document.querySelector('dialog[open]') && !drag && load()).catch(() => {});
}
