'use strict';
// Sincroniza la lista entre dispositivos. Cada lista tiene un código secreto que nunca sale del navegador:
// de él se obtienen el identificador de la copia y la clave con la que se cifra. La cuenta (usuario y contraseña)
// solo sirve para recuperar ese código: el servidor lo guarda cifrado y nunca ve la contraseña.
window.nube = (() => {
  const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8787/v1/' : 'https://tierlist-sync.pabldi08.workers.dev/v1/';
  const KEY = 'creditos:sync:v1', ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const listeners = [];
  let status = { state: 'idle' };

  /* ---- estado guardado: { code, rev, dirty, at, user } ---- */
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const set = s => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));
  const patch = (code, d) => { const s = get(); if (s?.code !== code) return false; set({ ...s, ...d }); return true; };
  const tell = (s, extra = {}) => { status = { state: s, ...extra }; listeners.forEach(f => f(status)); };

  /* ---- código y cifrado ---- */
  const newCode = () => [...crypto.getRandomValues(new Uint8Array(20))].map(x => ABC[x & 31]).join('');
  const norm = s => { const c = String(s).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(c) ? c : null; };
  const show = c => c.match(/.{4}/g).join('-');
  const enc = new TextEncoder();
  const made = new Map();
  async function keys(code, kind = '') { // kind separa las claves de la lista de las del QR
    if (made.has(kind + code)) return made.get(kind + code);
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
    const how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('creditos-sync'), info: enc.encode(info) });
    const id = [...new Uint8Array(await crypto.subtle.deriveBits(how(kind + 'id'), base, 256))].map(x => x.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.deriveKey(how(kind + 'datos'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const k = { id, key }; made.set(kind + code, k); return k;
  }
  const pipe = (data, t) => new Response(new Blob([data]).stream().pipeThrough(t)).arrayBuffer();
  async function seal(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await pipe(enc.encode(text), new CompressionStream('gzip'))));
    let s = ''; for (const part of [iv, body]) for (let i = 0; i < part.length; i += 8192) s += String.fromCharCode(...part.subarray(i, i + 8192));
    return btoa(s);
  }
  async function open(key, b64) {
    const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return new TextDecoder().decode(await pipe(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12)), new DecompressionStream('gzip')));
  }

  /* ---- red ---- */
  async function call(method, path, body) {
    let r;
    try { r = await fetch(API + path, { method, signal: AbortSignal.timeout(20000), ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); }
    catch { throw new Error('Sin conexión. Se sincronizará sola cuando vuelva.'); }
    if (r.status === 413) throw new Error('Tu lista es demasiado grande para sincronizarla');
    if (r.status === 429) throw new Error(/^(login|account)/.test(path) ? 'Demasiados intentos. Espera un minuto.' : 'Demasiados cambios seguidos. Se reintentará en un minuto.');
    if (![200, 204, 401, 404, 409].includes(r.status)) throw new Error('La sincronización no responde. Se reintentará sola.');
    return { status: r.status, body: r.status === 200 || r.status === 409 ? await r.json() : null };
  }

  async function pass() {
    for (let i = 0; i < 6; i++) {
      const s = get(); if (!s) return;
      const { id, key } = await keys(s.code), r = await call('GET', `${id}?rev=${s.rev}`);
      if (r.status === 404 && s.rev > 0) { // la han borrado de la nube desde otro dispositivo
        if (get()?.code === s.code) { set(null); tell('gone'); }
        return;
      }
      if (r.status === 200) {
        const remote = JSON.parse(await open(key, r.body.data));
        if (get()?.code !== s.code) return;
        const ahead = api.absorb(remote);
        patch(s.code, { rev: r.body.rev, ...(ahead && { dirty: get().dirty || crypto.randomUUID() }) });
      }
      const now = get(); if (now?.code !== s.code) return;
      if (now.dirty) {
        const p = await call('PUT', id, { rev: now.rev, data: await seal(key, JSON.stringify(api.state())) });
        if (p.status !== 200) continue; // otro dispositivo ha guardado antes: se vuelve a unir
        const after = get();
        if (!patch(s.code, { rev: p.body.rev, dirty: after?.dirty === now.dirty ? null : after?.dirty })) return;
        if (get().dirty) continue;
      }
      patch(s.code, { at: Date.now() }); tell('ok'); return;
    }
    throw new Error('Hay muchos cambios a la vez. Se reintentará sola.');
  }

  /* ---- QR temporal: lleva una clave de un solo uso, nunca el código de verdad ---- */
  const pair = {
    async create() {
      await run();
      const s = get(); if (!s?.rev) throw new Error(status.msg || 'Aún no se ha podido subir tu lista. Prueba otra vez.');
      const token = newCode(), { id, key } = await keys(token, 'qr-');
      const r = await call('PUT', 'qr/' + id, { data: await seal(key, s.code) });
      if (r.status !== 200) throw new Error('No se ha podido crear el QR. Prueba otra vez.');
      return { token, ends: Date.now() + r.body.ms - 5000, ms: r.body.ms - 5000, url: `${location.origin}${location.pathname}#c=${token}` };
    },
    alive: async token => (await call('GET', 'qr/' + (await keys(token, 'qr-')).id)).status === 204,
    cancel: async token => { await call('DELETE', 'qr/' + (await keys(token, 'qr-')).id); },
    async redeem(token) {
      const { id, key } = await keys(token, 'qr-'), r = await call('POST', 'qr/' + id);
      if (r.status !== 200) throw new Error('Este QR ha caducado o ya se ha usado. Crea otro en el otro dispositivo.');
      return open(key, r.body.data);
    },
    // Lee la clave de un enlace o de un QR escaneado
    parse: text => norm(String(text).match(/#c=([0-9A-Za-z]{20})$/)?.[1] || ''),
  };

  /* ---- cuenta ---- */
  const USER = /^[a-z0-9_.-]{3,20}$/;
  // La contraseña se convierte aquí en dos claves: una para entrar y otra para abrir el código de la lista
  async function login(user, pass) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: enc.encode('creditos-cuenta:' + user) }, base, 256);
    const main = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits', 'deriveKey']);
    const how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode(info) });
    return {
      auth: [...new Uint8Array(await crypto.subtle.deriveBits(how('entrar'), main, 256))].map(x => x.toString(16).padStart(2, '0')).join(''),
      key: await crypto.subtle.deriveKey(how('caja'), main, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    };
  }
  function check(name, pass, fresh) {
    const user = String(name).trim().toLowerCase();
    if (!USER.test(user)) throw new Error('El usuario debe tener entre 3 y 20 letras sin tilde, números, puntos o guiones.');
    if (fresh && pass.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
    if (fresh && pass.toLowerCase().includes(user)) throw new Error('La contraseña no puede contener tu usuario.');
    if (!pass) throw new Error('Escribe tu contraseña.');
    return user;
  }
  const account = {
    async signup(name, pass) {
      const user = check(name, pass, true), s = get(), code = s?.code || newCode(), k = await login(user, pass);
      const r = await call('POST', 'account', { user, auth: k.auth, list: (await keys(code)).id, box: await seal(k.key, code) });
      if (r.status === 409) { if (r.body.error === 'list') { await account.who(); throw new Error('Esta lista ya tiene una cuenta. Cierra esta ventana y vuelve a abrirla.'); } throw new Error('Ese usuario ya está cogido. Prueba con otro.'); }
      if (r.status !== 200) throw new Error('No se ha podido crear la cuenta. Prueba otra vez.');
      if (get()?.code !== code) set({ code, rev: 0, dirty: crypto.randomUUID() });
      patch(code, { user }); await run();
    },
    async signin(name, pass) {
      const user = check(name, pass, false), k = await login(user, pass), r = await call('POST', 'login', { user, auth: k.auth });
      if (r.status !== 200) throw new Error('Usuario o contraseña incorrectos.');
      set({ code: await open(k.key, r.body.box), rev: 0, dirty: crypto.randomUUID(), user }); await run();
    },
    async password(pass) {
      const s = get(); check(s.user, pass, true);
      const k = await login(s.user, pass), r = await call('PUT', 'account', { user: s.user, auth: k.auth, list: (await keys(s.code)).id, box: await seal(k.key, s.code) });
      if (r.status !== 200) throw new Error('No se ha podido cambiar la contraseña. Prueba otra vez.');
    },
    // Al entrar con un QR o con el código aún no se sabe de qué cuenta es la lista
    async who() {
      const s = get(); if (!s || s.user) return;
      const r = await call('GET', 'account/' + (await keys(s.code)).id); if (r.status === 200) patch(s.code, { user: r.body.user });
    },
    // La lista sale del dispositivo solo si ya está entera en la nube
    async signout() {
      await run(); const s = get();
      if (s && (s.dirty || status.state !== 'ok')) throw new Error('Hay cambios sin subir. Conéctate a internet y prueba otra vez.');
      set(null); api.clear(); tell('idle');
    },
    async remove() {
      const s = get(); if (!s) return;
      const r = await call('DELETE', 'account', { list: (await keys(s.code)).id }); if (r.status !== 204) throw new Error('No se ha podido eliminar. Prueba otra vez.');
      set(null); tell('idle');
    },
  };

  let running = null, again = false, timer;
  function run() {
    clearTimeout(timer);
    if (!get()) return Promise.resolve();
    if (running) { again = true; return running; }
    tell('busy');
    const job = () => pass().catch(e => tell('error', { msg: e.name === 'OperationError' ? 'No se ha podido leer la copia de la nube' : e.message }));
    return running = (navigator.locks ? navigator.locks.request('creditos-sync', job) : job()).finally(() => { running = null; if (again) { again = false; run(); } });
  }
  // Lo llama datos.js después de cada cambio
  function changed() { const s = get(); if (!s) return; set({ ...s, dirty: crypto.randomUUID() }); clearTimeout(timer); timer = setTimeout(run, 1200); }

  addEventListener('online', run);
  document.addEventListener('visibilitychange', run); // al salir sube lo pendiente; al volver, recoge lo nuevo
  setInterval(() => { if (!document.hidden) run(); }, 60000);

  return {
    KEY, run, changed, show, norm, pair, account,
    on: f => listeners.push(f),
    status: () => status,
    info: get,
    async join(text) {
      const code = norm(text); if (!code) throw new Error('El código tiene 20 letras y números. Revísalo.');
      if ((await call('GET', (await keys(code)).id + '?rev=0')).status === 404) throw new Error('Ese código no existe. Revísalo.');
      set({ code, rev: 0, dirty: null }); await run(); await account.who().catch(() => {});
    },
    leave() { set(null); tell('idle'); },
  };
})();
