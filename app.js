/* Moje finance – PWA za branje tabel FINANCE in INVESTICIJE (samo branje, zaklenjeno s PIN-om). */
'use strict';
const VER = 'v1';
// Ena tabela (ena aplikacija, en URL): Web app URL spletne aplikacije FINANCE.
const APP_URL = 'https://script.google.com/macros/s/AKfycbwGhvxsVz8KgG-CjQ0iWkDcx1XRz8qiE9hvdxbXwib0w31_kuVTeBe3pAEpoRe48J2eZQ/exec';
function normCfg(c) { return Object.assign({}, c, { fin: APP_URL, inv: APP_URL }); }
const BUILD = '2026-12-23.4';   // različica – vidna v ⚙️ Nastavitvah
const LS = { cfg: 'fa_' + VER + '_cfg', fin: 'fa_' + VER + '_fin', inv: 'fa_' + VER + '_inv', fail: 'fa_' + VER + '_fail', parser: 'fa_' + VER + '_parser' };
const LOCK_MS = 5 * 60 * 1000;
const $app = document.getElementById('app');
const st = { key: null, cfg: null, data: { fin: null, inv: null }, busy: { fin: false, inv: false }, view: 'home', tab: {}, ui: {}, hiddenAt: 0 };

// ---------------------------------------------------------------- pomožne
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf2 = new Intl.NumberFormat('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('sl-SI', { maximumFractionDigits: 0 });
const num = x => typeof x === 'number' && isFinite(x) ? x : (x === '' || x == null ? null : (isFinite(+x) ? +x : null));
const eur = (x, d) => { x = num(x); return x == null ? '—' : (d === 0 ? nf0.format(x) : nf2.format(x)) + ' €'; };
const pct = (x, d) => { x = num(x); return x == null ? '—' : (x * 100).toFixed(d == null ? 1 : d).replace('.', ',') + ' %'; };
const sgn = x => num(x) == null ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : '';
const dfmt = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).replace(/-/g, '/') : (s == null ? '' : String(s));
const ym = s => typeof s === 'string' ? s.slice(0, 7).replace('-', '/') : '';
const today = () => new Date().toISOString().slice(0, 10);
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
function chip(text, cls) { return `<span class="chip ${cls || ''}">${esc(text)}</span>`; }

// ---------------------------------------------------------------- šifriranje (PBKDF2 + AES-GCM)
async function deriveKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function enc(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(ct) };
}
async function dec(key, box) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function saveCfg(pin, cfg) {
  cfg = normCfg(cfg);
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(pin, salt);
  const box = await enc(key, cfg); box.salt = b64(salt);
  localStorage.setItem(LS.cfg, JSON.stringify(box));
  st.key = key; st.cfg = cfg;
  if (st.data.fin) await saveData('fin');
}
async function saveData(w) {
  try { localStorage.setItem(LS[w], JSON.stringify(await enc(st.key, st.data[w]))); }
  catch (e) { localStorage.removeItem(LS[w]); }   // premalo prostora – podatki se naložijo ob naslednjem odprtju
}

// ---------------------------------------------------------------- PIN
function pinScreen(opts) {
  // opts: {title, sub, onDone(pin) -> Promise<true|string>}
  let pin = '';
  $app.innerHTML = `<div class="pin"><img class="logo" src="icon-192.png" alt=""><h1>${esc(opts.title)}</h1><div class="sub" id="psub">${esc(opts.sub || '')}</div>
    <div class="dots" id="dots">${'<i></i>'.repeat(4)}</div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-n="${n}">${n}</button>`).join('')}
      <button class="fn" data-x="cancel">${opts.cancel ? 'Prekliči' : ''}</button><button data-n="0">0</button><button class="fn" data-x="del">⌫</button></div></div>`;
  const dots = $app.querySelector('#dots'), sub = $app.querySelector('#psub');
  const paint = () => dots.querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
  let lock = false;
  $app.querySelector('.pad').onclick = async e => {
    const b = e.target.closest('button'); if (!b || lock) return;
    if (b.dataset.x === 'del') { pin = pin.slice(0, -1); paint(); return; }
    if (b.dataset.x === 'cancel') { if (opts.cancel) opts.cancel(); return; }
    if (!b.dataset.n || pin.length >= 4) return;
    pin += b.dataset.n; paint();
    if (pin.length === 4) {
      lock = true; sub.textContent = 'Preverjam …';
      const r = await opts.onDone(pin);
      if (r !== true) {
        sub.textContent = r || 'Napačen PIN.'; dots.classList.add('shake');
        setTimeout(() => { dots.classList.remove('shake'); pin = ''; paint(); lock = false; }, 450);
      }
    }
  };
}
function failInfo() { try { return JSON.parse(localStorage.getItem(LS.fail)) || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } }
function unlockScreen() {
  st.key = null; st.cfg = null; st.data = { fin: null, inv: null };
  pinScreen({ title: 'Moje finance', sub: 'Vpiši PIN', onDone: async pin => {
    const f = failInfo();
    if (Date.now() < f.until) return 'Preveč poskusov. Počakaj ' + Math.ceil((f.until - Date.now()) / 1000) + ' s.';
    const box = JSON.parse(localStorage.getItem(LS.cfg));
    try {
      const key = await deriveKey(pin, unb64(box.salt)); const cfg = await dec(key, box);
      st.key = key; st.cfg = normCfg(cfg); localStorage.removeItem(LS.fail); st.model = {}; st.ui = {};
      for (const w of ['fin', 'inv']) { const b = localStorage.getItem(LS[w]); if (b) try { st.data[w] = await dec(key, JSON.parse(b)); } catch (e) { } }
      st.data.inv = st.data.fin; st.view = 'home'; render(); refresh('fin'); checkShared();
      return true;
    } catch (e) {
      f.n++; if (f.n >= 5) f.until = Date.now() + 30000 * Math.pow(2, f.n - 5);
      localStorage.setItem(LS.fail, JSON.stringify(f));
      return 'Napačen PIN.' + (f.n >= 3 ? ' (poskus ' + f.n + ')' : '');
    }
  } });
}
function newPinFlow(cfg, cancel) {
  pinScreen({ title: 'Nov PIN', sub: 'Izberi 4-mestni PIN', cancel, onDone: async p1 => {
    pinScreen({ title: 'Nov PIN', sub: 'Ponovi PIN', cancel, onDone: async p2 => {
      if (p1 !== p2) { setTimeout(() => newPinFlow(cfg, cancel), 900); return 'PIN-a se ne ujemata – začni znova.'; }
      await saveCfg(p2, cfg); toast('PIN je shranjen.'); st.view = 'home'; render(); refresh('fin'); refresh('inv');
      return true;
    } });
    return true;
  } });
}

// ---------------------------------------------------------------- nastavitev
function setupScreen(existing) {
  const c = existing || { fin: '', inv: '', k: '' };
  $app.innerHTML = `<div class="setup"><h1>⚙️ Nastavitev</h1>
    <p class="mut small">Povezave dobiš v vsaki tabeli: Extensions → Apps Script → Deploy → Manage deployments → Web app URL. Ključ je vrednost APP_TOKEN iz Script Properties (v obeh tabelah enak).</p>
    <label>Povezava (Web app URL)</label><input id="sf" value="${esc(c.fin || APP_URL)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
    <label>Skrivni ključ (APP_TOKEN)</label><input id="sk" value="${esc(c.k)}" type="password" autocomplete="off">
    <button class="btn full" id="go">Preveri povezavo in nadaljuj</button>
    ${existing ? '<button class="btn sec full" id="back">Nazaj</button>' : ''}
    <div class="err" id="err"></div></div>`;
  $app.querySelector('#go').onclick = async () => {
    const cfg = { fin: $app.querySelector('#sf').value.trim() || APP_URL, k: $app.querySelector('#sk').value.trim() }; cfg.inv = cfg.fin;
    const err = $app.querySelector('#err');
    if (!cfg.k || (!cfg.fin && !cfg.inv)) { err.textContent = 'Vpiši vsaj eno povezavo in ključ.'; return; }
    err.textContent = 'Preverjam …';
    const msgs = [];
    for (const w of ['fin']) {
      if (!cfg[w]) continue;
      try { const j = await apiGet(cfg[w], cfg.k, ''); if (j.error) msgs.push('Finance: ' + j.error); else { st.data.fin = j; st.data.inv = j; } }
      catch (e) { msgs.push('Finance: povezava ne deluje (' + e.message + ').'); }
    }
    if (msgs.length) { err.innerHTML = esc(msgs.join(' ')) + '<br><button class="btn sec" id="anyway" style="margin-top:10px">Vseeno shrani</button>'; $app.querySelector('#anyway').onclick = () => finishSetup(cfg); return; }
    finishSetup(cfg);
  };
  if (existing) $app.querySelector('#back').onclick = () => { st.view = 'settings'; render(); };
}
function finishSetup(cfg) {
  if (st.key) { // že odklenjeno – zamenjaj nastavitve z istim PIN-om: zahtevaj PIN še enkrat
    pinScreen({ title: 'Potrdi s PIN-om', sub: 'Vpiši svoj PIN', onDone: async pin => {
      const box = JSON.parse(localStorage.getItem(LS.cfg));
      try { await dec(await deriveKey(pin, unb64(box.salt)), box); } catch (e) { return 'Napačen PIN.'; }
      await saveCfg(pin, cfg); st.view = 'home'; render(); refresh('fin'); refresh('inv'); return true;
    } });
  } else newPinFlow(cfg);
}
function settingsView() {
  $app.innerHTML = `${topBar('Nastavitve', '', false)}<div class="page">
    <div class="card"><h3>Varnost</h3>
      <button class="row tap" id="chpin" style="width:100%"><span class="grow">🔢 Spremeni PIN</span><span class="gold">›</span></button>
      <button class="row tap" id="lock" style="width:100%"><span class="grow">🔒 Zakleni zdaj</span><span class="gold">›</span></button></div>
    <div class="card"><h3>Povezave</h3>
      <button class="row tap" id="edit" style="width:100%"><span class="grow">🔗 Uredi povezave in ključ</span><span class="gold">›</span></button></div>
    <div class="card"><h3>Podatki na telefonu</h3>
      <p class="small mut">Podatki so na telefonu shranjeni šifrirano (s tvojim PIN-om), da aplikacija deluje tudi brez povezave. PIN zaščiti pred priložnostnim vpogledom; glavna zaščita je zaklepanje telefona.</p>
      <button class="row tap" id="wipe" style="width:100%"><span class="grow neg">🗑️ Izbriši vse podatke in nastavitve</span></button></div>
    <p class="tiny mut c">Moje finance · različica ${BUILD}</p></div>`;
  bindTop();
  $app.querySelector('#chpin').onclick = () => newPinFlow(st.cfg, () => { st.view = 'settings'; render(); });
  $app.querySelector('#lock').onclick = unlockScreen;
  $app.querySelector('#edit').onclick = () => setupScreen(st.cfg);
  $app.querySelector('#wipe').onclick = () => { if (confirm('Res izbrišem vse nastavitve in shranjene podatke s tega telefona?')) { Object.values(LS).forEach(k => localStorage.removeItem(k)); location.reload(); } };
}

// ---------------------------------------------------------------- podatki
async function apiGet(url, k, h) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(k) + (h ? '&h=' + encodeURIComponent(h) : '') + '&t=' + Date.now(), { redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function refresh(w, force) {
  if (!st.cfg || !st.cfg.fin || st.busy.fin) return;
  st.busy.fin = st.busy.inv = true; paintBusy();
  try {
    const j = await apiGet(st.cfg.fin, st.cfg.k, force ? '' : (st.data.fin && st.data.fin.hash));
    if (j.error) toast('Finance: ' + j.error);
    else if (j.same) { if (force) toast('Ni sprememb.'); }
    else { st.data.fin = j; st.data.inv = j; st.model = {}; await saveData('fin'); if (st.view === 'home' || st.view === 'fin' || st.view === 'inv') render(); }
  } catch (e) { toast('Brez povezave – prikazujem shranjene podatke.'); }
  st.busy.fin = st.busy.inv = false; paintBusy();
}
function paintBusy() { const b = document.getElementById('rf'); if (b) b.classList.toggle('spin', !!st.busy[st.view]); }
// imena listov v tabeli FINANCE (po združitvi); stara imena iz aplikacije se preslikajo
const SHEET_NM = { 'Pregled': 'P · Pregled', 'Transakcije': 'B · Transakcije', 'Statistika': 'P · Statistika', 'Računi': 'B · Računi',
  'Kategorije': 'B · Kategorije', 'PORTFELJ': 'N · Portfelj', 'ZGODOVINA': 'N · Zgodovina', 'STATISTIKA': 'N · Statistika naložb',
  'TRANSAKCIJE': 'N · Naložbene transakcije', 'DENAR': 'N · Denar brokerjev', 'DAVKI': 'T · DAVKI', 'PRODAJE': 'N · Prodaje',
  'OPOZORILA': 'A · Opozorila', 'TRG': 'A · Trg', 'ANALIZA': 'A · Analiza', 'ARHIV ANALIZ': 'A · Arhiv analiz', 'SKENER': 'A · Skener' };
const SH = (w, n) => { const d = st.data.fin, k = SHEET_NM[n] || n; return (d && d.sheets && d.sheets[k]) || { v: [], d: [] }; };
const D = (s, r, c) => (s.d && s.d[r] && s.d[r][c] != null ? s.d[r][c] : (s.v[r] && s.v[r][c] != null ? String(s.v[r][c]) : ''));
function headerIdx(s, first) { for (let i = 0; i < s.v.length; i++) if (String(s.v[i][0]).trim() === first) return i; return -1; }
function colMap(row) { const m = {}; row.forEach((h, i) => { if (h !== '' && m[h] == null) m[String(h).trim()] = i; }); return m; }
function memo(name, fn) { st.model = st.model || {}; if (!(name in st.model)) st.model[name] = fn(); return st.model[name]; }

// ---------------------------------------------------------------- okvir
function topBar(title, sub, refreshBtn) {
  return `<div class="top"><button class="ib" id="back" aria-label="Nazaj">‹</button><div class="t">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    ${refreshBtn ? `<button class="ib ${st.busy[st.view] ? 'spin' : ''}" id="rf" aria-label="Osveži">⟳</button>` : ''}</div>`;
}
function bindTop() {
  const b = document.getElementById('back'); if (b) b.onclick = () => { st.view = 'home'; render(); window.scrollTo(0, 0); };
  const r = document.getElementById('rf'); if (r) r.onclick = () => refresh(st.view, true);
}
function navBar(w, tabs) {
  return `<div class="nav">${tabs.map(t => `<button data-t="${t[0]}" class="${st.tab[w] === t[0] ? 'on' : ''}"><span class="i">${t[1]}</span>${esc(t[2])}</button>`).join('')}</div>`;
}
function render() {
  if (!st.key) return unlockScreen();
  if (st.view === 'settings') return settingsView();
  if (st.view === 'home') return homeView();
  if (st.view === 'nw') { $app.innerHTML = nwView(); bindTop(); return; }
  const w = st.view, tabs = w === 'fin' ? FIN_TABS : INV_TABS;
  if (!st.tab[w]) st.tab[w] = tabs[0][0];
  const d = st.data[w];
  const body = !d ? `<div class="empty">${st.cfg[w] ? 'Nalagam podatke …' : 'Povezava za to tabelo ni nastavljena (⚙️ Nastavitve).'}</div>` : (w === 'fin' ? FIN : INV)[st.tab[w]]();
  $app.innerHTML = topBar(w === 'fin' ? 'FINANCE' : 'INVESTIRANJE', d ? 'Osveženo ' + d.time : '', true) + `<div class="page" id="pg">${body}</div>` + navBar(w, tabs);
  bindTop();
  $app.querySelector('.nav').onclick = e => { const b = e.target.closest('button'); if (!b) return; st.tab[w] = b.dataset.t; render(); window.scrollTo(0, 0); };
  const h = (w === 'fin' ? FIN_BIND : INV_BIND)[st.tab[w]]; if (d && h) h();
}

// ---------------------------------------------------------------- domov
// Aktivni računi iz B · Računi (brez zaprtih), z upoštevanim deležem
function accRows_() {
  const R = SH('fin', 'Računi'), h = headerIdx(R, 'Račun');
  if (h < 0) return [];
  const m = colMap(R.v[h] || []);
  const share = r => (num(r[m['Moj delež (%)']]) == null ? 100 : num(r[m['Moj delež (%)']])) / 100;
  return R.v.slice(h + 1).filter(r => r[0] && String(r[m['Status']] || '').toLowerCase() !== 'zaprt')
    .map(r => ({ name: r[0], denar: (num(r[m['Stanje (denar)']]) || 0) * share(r), inv: (num(r[m['Vrednost investicij (€)']]) || 0) * share(r) }));
}
// Neto premoženje: denar in naložbe iz računov, premičnine/nepremičnine/dolgovi iz P · Pregled.
// Skupni znesek je vsota komponent (ne ročno vpisana vrednost).
function nwBreak() {
  const p = SH('fin', 'Pregled'), acc = accRows_();
  if (!acc.length && (!p.v || !p.v.length)) return null;
  const out = { denar: 0, inv: 0, prem: 0, nepr: 0, dolg: 0, total: 0, acc };
  acc.forEach(a => { out.denar += a.denar; out.inv += a.inv; });
  (p.v || []).forEach((r, i) => { if (i < 9) return; const l = String(r[11] || ''); if (!l) return;
    const v = num(r[14]) || 0;
    if (l === 'Premičnine') out.prem = v;
    else if (l === 'Nepremičnine') out.nepr = v;
    else if (l.startsWith('Dolgovi')) out.dolg = v; });
  out.total = out.denar + out.inv + out.prem + out.nepr - out.dolg;
  return out;
}

function nwView() {
  const nb = nwBreak();
  const line = (k, v, cls) => `<div><span>${esc(k)}</span><span class="${cls || ''}">${esc(eur(v))}</span></div>`;
  let body = '<div class="empty">Ni podatkov (v FINANCE zaženi »Osveži pregled in statistiko«).</div>';
  if (nb) {
    const accDenar = nb.acc.map(a => line(a.name, a.denar)).join('');
    const accInv = nb.acc.filter(a => a.inv).map(a => line(a.name, a.inv)).join('');
    body = `<div class="card"><h3>Denar (po računih)</h3><div class="detail">${accDenar}${line('Skupaj denar', nb.denar)}</div></div>
      <div class="card"><h3>Naložbe</h3><div class="detail">${accInv}${line('Skupaj naložbe', nb.inv)}</div></div>
      <div class="card"><h3>Premoženje</h3><div class="detail">${line('Premičnine (moj del)', nb.prem)}${line('Nepremičnine (moj del)', nb.nepr)}</div></div>
      <div class="card"><h3>Dolgovi</h3><div class="detail">${line('Odbitek dolgov', -nb.dolg, 'neg')}</div></div>
      <div class="card"><div class="kpis"><div class="kpi wide"><span>Neto premoženje</span><b class="${sgn(nb.total)}">${esc(eur(nb.total))}</b></div></div></div>`;
  }
  return topBar('Neto premoženje', '', false) + `<div class="page">${body}</div>`;
}

function homeView() {
  const f = st.data.fin, i = st.data.inv;
  let fk = '<div><span class="mut small">ni podatkov</span></div>', ik = fk;
  if (f) { const m = finModel(), last = m.months[0], a = last ? m.agg(last) : null;
    const den = accRows_().reduce((t, x) => t + x.denar, 0);
    fk = `<div><span class="mut small">Denar</span><b>${esc(eur(den))}</b></div>` + (a ? `<div><span class="mut small">Neto ${esc(last)}</span><b class="${sgn(a.neto)}">${eur(a.neto)}</b></div>` : ''); }
  if (i) { const p = SH('inv', 'PORTFELJ');
    ik = `<div><span class="mut small">Vrednost naložb</span><b>${esc(D(p, 3, 0))}</b></div><div><span class="mut small">Skupni D/I</span><b class="${sgn(num(p.v[3] && p.v[3][10]))}">${esc(D(p, 3, 10))}</b></div>`; }
  const nb = nwBreak(); let nk = '<div><span class="mut small">ni podatkov</span></div>';
  if (nb) nk = `<div><span class="mut small">Neto premoženje</span><b class="${sgn(nb.total)}">${esc(eur(nb.total))}</b></div>`;
  $app.innerHTML = `<div class="home"><div class="hd"><h1>Moje <span>finance</span></h1><button class="ib" id="set" aria-label="Nastavitve">⚙️</button></div>
    <button class="bigcard" data-w="fin"><span class="upd">${f ? esc(f.time) : ''}</span><div class="ic">💶</div><h2>FINANCE</h2><div class="kv">${fk}</div></button>
    <button class="bigcard" data-w="inv"><span class="upd">${i ? esc(i.time) : ''}</span><div class="ic">📈</div><h2>INVESTIRANJE</h2><div class="kv">${ik}</div></button>
    <button class="bigcard" data-w="nw"><span class="upd"></span><div class="ic">🏠</div><h2>NETO PREMOŽENJE</h2><div class="kv">${nk}</div></button>
    <p class="tiny mut c">🔒 zaklene se po 5 min v ozadju · različica ${BUILD}</p></div>`;
  $app.querySelectorAll('.bigcard').forEach(b => b.onclick = () => { st.view = b.dataset.w; render(); window.scrollTo(0, 0); });
  $app.querySelector('#set').onclick = () => { st.view = 'settings'; render(); };
}

// ---------------------------------------------------------------- grafi (SVG)
function lineChart(series, o) {
  o = o || {}; const W = 640, H = o.h || 240, L = 54, R = 10, T = 12, B = 26;
  const pts = series.flatMap(s => s.pts.filter(p => p[1] != null));
  if (pts.length < 2) return '<div class="empty small">Premalo podatkov za graf.</div>';
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys, o.zero ? 0 : Infinity), y1 = Math.max(...ys);
  if (y1 === y0) { y1 += 1; y0 -= 1; } const pad = (y1 - y0) * 0.06; y0 -= pad; y1 += pad; if (x1 === x0) x1++;
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = y0 + (y1 - y0) * i / 4, y = Y(v);
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#24385a"/><text x="${L - 6}" y="${y + 4}" fill="#8a9bb5" font-size="11" text-anchor="end">${o.fmtY ? o.fmtY(v) : nf0.format(v)}</text>`; }
  if (o.zero && y0 < 0 && y1 > 0) g += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="#8a9bb5" stroke-dasharray="3 3"/>`;
  for (let i = 0; i <= 4; i++) { const x = x0 + (x1 - x0) * i / 4; g += `<text x="${X(x)}" y="${H - 6}" fill="#8a9bb5" font-size="11" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${o.fmtX ? o.fmtX(x) : x}</text>`; }
  const lines = series.map(s => { const p = s.pts.filter(q => q[1] != null).map(q => X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1)).join(' ');
    return `<polyline points="${p}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2.2}" ${s.dash ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round"/>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${g}${lines}</svg><div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}
function barChart(labels, series, o) {
  o = o || {}; const W = 640, H = o.h || 230, L = 50, R = 8, T = 10, B = 28, n = labels.length;
  const all = series.flatMap(s => s.vals.map(v => v || 0)); let y1 = Math.max(0, ...all), y0 = Math.min(0, ...all); if (y1 === y0) y1 = 1;
  const Y = y => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B), gw = (W - L - R) / n, bw = gw * 0.78 / series.length;
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = y0 + (y1 - y0) * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#24385a"/><text x="${L - 6}" y="${Y(v) + 4}" fill="#8a9bb5" font-size="11" text-anchor="end">${nf0.format(v)}</text>`; }
  labels.forEach((l, i) => {
    series.forEach((s, j) => { const v = s.vals[i] || 0, x = L + gw * i + gw * 0.11 + bw * j; g += `<rect x="${x}" y="${Math.min(Y(v), Y(0))}" width="${bw - 1}" height="${Math.abs(Y(v) - Y(0))}" rx="2" fill="${s.color}"/>`; });
    if (n <= 13 || i % 2 === 0) g += `<text x="${L + gw * i + gw / 2}" y="${H - 8}" fill="#8a9bb5" font-size="10.5" text-anchor="middle">${esc(l)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${g}</svg><div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}
const dnum = s => Date.parse(s) / 86400000;
const dlab = x => { const d = new Date(x * 86400000); return (d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2); };

// ================================================================ FINANCE
const FIN_TABS = [['pregled', '📊', 'Pregled'], ['gibanja', '🧾', 'Gibanja'], ['stat', '📈', 'Statistika'], ['racuni', '🏦', 'Računi']];
function finModel() {
  return memo('fin', () => {
    const t = SH('fin', 'Transakcije'), m = colMap(t.v[0] || []);
    const g = (r, h, i) => r[m[h] != null ? m[h] : i];
    const tx = t.v.slice(1).filter(r => r[1]).map((r, i) => ({ i, date: String(g(r, 'Datum', 1)).slice(0, 10), mon: (v => /^\d{4}-\d{2}/.test(v) ? v.slice(0, 7).replace('-', '/') : v)(String(g(r, 'Mesec', 2) || ym(String(r[1])))),
      acc: g(r, 'Račun', 3), opis: g(r, 'Opis', 4), podr: g(r, 'Podrobnosti', 5), zn: num(g(r, 'Znesek', 6)), val: g(r, 'Valuta', 7), eur: num(g(r, 'Znesek EUR', 8)) || 0,
      tip: g(r, 'Tip', 9), kat: g(r, 'Kategorija', 10) || 'Ostalo', pod: g(r, 'Podkategorija', 11), razv: g(r, 'Razvrstitev', 12), op: g(r, 'Opomba', 13) }))
      .sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.i - a.i);
    const months = [...new Set(tx.map(x => x.mon))].sort().reverse();
    const k = SH('fin', 'Kategorije'), budget = {};
    k.v.slice(1).forEach(r => { if (r[0] && num(r[2])) budget[r[0]] = num(r[2]); });
    const cache = {};
    const agg = mon => cache[mon] || (cache[mon] = (() => {
      const a = { pri: 0, odh: 0, inv: 0, kat: {}, pod: {}, n: 0 };
      tx.forEach(x => { if (x.mon !== mon) return; a.n++;
        if (x.tip === 'Priliv') a.pri += x.eur;
        else if (x.tip === 'Odhodek') { a.odh -= x.eur; a.kat[x.kat] = (a.kat[x.kat] || 0) - x.eur; const pk = x.kat + '|' + (x.pod || '—'); a.pod[pk] = (a.pod[pk] || 0) - x.eur; }
        else if (x.tip === 'Investicija') a.inv -= x.eur; });
      a.neto = a.pri - a.odh; a.rate = a.pri > 0 ? a.neto / a.pri : null; return a; })());
    const p = SH('fin', 'Pregled');
    // neto premoženje: celica pod napisom »Premoženje« v vrstici z glavami
    let netWorth = '—'; const hr = p.v.findIndex(r => r.includes('Premoženje') && r.includes('Prilivi'));
    if (hr >= 0) netWorth = D(p, hr + 1, p.v[hr].indexOf('Premoženje'));
    return { tx, months, budget, agg, netWorth, pregled: p };
  });
}
function monAdd(mon, k) { let [y, m] = mon.split('/').map(Number); m += k; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + '/' + String(m).padStart(2, '0'); }
const FIN = {
  pregled() {
    const M = finModel(); if (!M.months.length) return '<div class="empty">V Transakcijah ni podatkov.</div>';
    const mon = st.ui.finMon && M.months.includes(st.ui.finMon) ? st.ui.finMon : M.months[0]; st.ui.finMon = mon;
    const a = M.agg(mon), idx = M.months.indexOf(mon);
    const avg = (k, n) => { let s = 0; for (let j = 1; j <= n; j++) s += (M.agg(monAdd(mon, -j)).kat[k] || 0); return s / n; };
    const kats = Object.keys(a.kat).concat(Object.keys(M.budget)).filter((x, i, arr) => arr.indexOf(x) === i)
      .map(k => ({ k, v: a.kat[k] || 0, a3: avg(k, 3), a12: avg(k, 12), b: M.budget[k] })).filter(r => r.v || r.a3).sort((p, q) => q.v - p.v);
    const tot = a.odh || 1;
    // opozorila iz lista Pregled (stolpec »Opozorila in priporočila«)
    const P = M.pregled; let alerts = [], prem = [], selMon = '';
    const hr = P.v.findIndex(r => r.includes('Opozorila in priporočila'));
    if (hr >= 0) { const c = P.v[hr].indexOf('Opozorila in priporočila'); for (let r = hr + 1; r < P.v.length; r++) { const t = D(P, r, c); if (t) alerts.push(t); }
      const pc = P.v[hr].indexOf('Premoženje');
      if (pc >= 0) for (let r = hr + 1; r < P.v.length; r++) { const n = D(P, r, pc); if (!n) continue; prem.push([n, D(P, r, pc + 1), dfmt(P.v[r][pc + 2]), D(P, r, pc + 3)]); } }
    const mr = P.v.findIndex(r => String(r[1]).trim() === 'Mesec'); if (mr >= 0) selMon = D(P, mr, 2);
    return `<div class="monthsel"><button class="ib" data-m="-1" ${idx >= M.months.length - 1 ? 'disabled' : ''}>◀</button><b>${esc(mon)}</b><button class="ib" data-m="1" ${idx <= 0 ? 'disabled' : ''}>▶</button></div>
      <div class="card"><div class="kpis">
        <div class="kpi"><span>Prilivi</span><b class="pos">${eur(a.pri)}</b></div><div class="kpi"><span>Odhodki</span><b class="neg">${eur(a.odh)}</b></div>
        <div class="kpi"><span>Neto</span><b class="${sgn(a.neto)}">${eur(a.neto)}</b></div><div class="kpi"><span>Stopnja varčevanja</span><b class="${a.rate == null ? '' : a.rate >= 0.2 ? 'pos' : a.rate < 0 ? 'neg' : 'gold'}">${pct(a.rate, 0)}</b></div>
        <div class="kpi"><span>Investirano</span><b>${eur(a.inv)}</b></div><div class="kpi"><span>Transakcij</span><b>${a.n}</b></div></div></div>
      <div class="card"><h3>Odhodki po kategorijah</h3>${kats.length ? kats.map(r => {
        const over = r.b ? r.v > r.b : r.a3 > 20 && r.v > r.a3 * 1.3;
        return `<div class="row tap" data-k="${esc(r.k)}"><div class="grow"><div class="ttl b">${esc(r.k)}</div>
          <div class="tiny mut">3 mes. ${eur(r.a3, 0)} · 12 mes. ${eur(r.a12, 0)}${r.b ? ' · proračun ' + eur(r.b, 0) : ''}</div>
          <div class="bar"><i style="width:${Math.min(100, r.v / tot * 100)}%;background:${over ? 'var(--red)' : 'var(--gold)'}"></i></div></div>
          <div class="r"><b class="${over ? 'neg' : ''}">${eur(r.v)}</b><div class="tiny mut">${pct(r.v / tot, 0)}</div></div></div>`; }).join('') : '<div class="empty">Ni odhodkov.</div>'}</div>
      ${alerts.length ? `<div class="card"><h3>Opozorila in priporočila</h3>${selMon && selMon !== mon ? `<div class="tiny mut" style="margin-bottom:6px">Iz tabele (mesec ${esc(selMon)})</div>` : ''}${alerts.map(t => `<div class="alert">${esc(t)}</div>`).join('')}</div>` : ''}
      ${prem.length ? `<div class="card"><h3>Premoženje</h3>${prem.map(p => `<div class="row"><div class="grow"><div class="ttl ${/NETO/.test(p[0]) ? 'b gold' : ''}">${esc(p[0])}</div>${p[2] ? `<div class="tiny mut">na dan ${esc(p[2])}</div>` : ''}</div><b>${esc(p[3] || p[1])}</b></div>`).join('')}</div>` : ''}`;
  },
  gibanja() {
    const M = finModel(), f = st.ui.finF || (st.ui.finF = { q: '', acc: '', kat: '', mon: '', rev: false });
    const accs = [...new Set(M.tx.map(x => x.acc).filter(Boolean))], kats = [...new Set(M.tx.map(x => x.kat))].sort();
    return `<div class="filters"><input class="full" id="fq" placeholder="🔍 Išči v opisu …" value="${esc(f.q)}">
      <select id="facc"><option value="">Vsi računi</option>${accs.map(a => `<option ${f.acc === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      <select id="fkat"><option value="">Vse kategorije</option>${kats.map(a => `<option ${f.kat === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      <select id="fmon"><option value="">Vsi meseci</option>${M.months.map(a => `<option ${f.mon === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      <select id="frev"><option value="">Vse transakcije</option><option value="1" ${f.rev ? 'selected' : ''}>Samo »za pregled«</option></select></div>
      <div id="txl"></div>`;
  },
  stat() {
    const M = finModel(), last = M.months.slice(0, 12).reverse();
    const A = last.map(m => M.agg(m));
    const years = [...new Set(M.months.map(m => m.slice(0, 4)))];
    const yr = years.map(y => { const ms = M.months.filter(m => m.startsWith(y)), s = { y, pri: 0, odh: 0, inv: 0, n: ms.length };
      ms.forEach(m => { const a = M.agg(m); s.pri += a.pri; s.odh += a.odh; s.inv += a.inv; }); s.neto = s.pri - s.odh; s.rate = s.pri ? s.neto / s.pri : null; return s; });
    const m6 = M.months.slice(0, 6).reverse(), kat = {};
    m6.forEach(m => Object.entries(M.agg(m).kat).forEach(([k, v]) => { (kat[k] = kat[k] || {})[m] = v; }));
    const kr = Object.keys(kat).map(k => ({ k, s: m6.reduce((s, m) => s + (kat[k][m] || 0), 0) })).sort((a, b) => b.s - a.s);
    const sel = st.ui.finKat;
    let sub = '';
    if (sel) { const ms = M.months.slice(0, 12), s = {}; ms.forEach(m => Object.entries(M.agg(m).pod).forEach(([pk, v]) => { const [k, p] = pk.split('|'); if (k === sel) s[p] = (s[p] || 0) + v; }));
      sub = `<div class="card"><h3>${esc(sel)} – podkategorije (12 mes.)</h3>${Object.entries(s).sort((a, b) => b[1] - a[1]).map(([p, v]) => `<div class="row"><span class="grow">${esc(p)}</span><b>${eur(v)}</b><span class="tiny mut" style="width:70px;text-align:right">${eur(v / 12, 0)}/mes</span></div>`).join('')}</div>`; }
    return `<div class="card"><h3>Prilivi in odhodki – zadnjih 12 mesecev</h3>${barChart(last.map(m => m.slice(5) + '/' + m.slice(2, 4)), [{ name: 'Prilivi', color: '#2ecc71', vals: A.map(a => a.pri) }, { name: 'Odhodki', color: '#ff6b6b', vals: A.map(a => a.odh) }])}</div>
      <div class="card"><h3>Neto po mesecih</h3>${barChart(last.map(m => m.slice(5) + '/' + m.slice(2, 4)), [{ name: 'Neto (prilivi − odhodki)', color: '#d4af37', vals: A.map(a => a.neto) }], { h: 180 })}</div>
      <div class="card"><h3>Letni povzetek</h3><div class="tbl-wrap"><table><tr><th>Leto</th><th>Prilivi</th><th>Odhodki</th><th>Neto</th><th>Varč.</th><th>Odh./mes</th></tr>
        ${yr.map(s => `<tr><td class="b">${s.y}</td><td class="pos">${eur(s.pri, 0)}</td><td class="neg">${eur(s.odh, 0)}</td><td class="${sgn(s.neto)}">${eur(s.neto, 0)}</td><td>${pct(s.rate, 0)}</td><td>${eur(s.odh / (s.n || 1), 0)}</td></tr>`).join('')}</table></div></div>
      <div class="card"><h3>Odhodki po kategorijah – zadnjih 6 mesecev</h3><div class="tiny mut" style="margin-bottom:6px">Klikni kategorijo za podkategorije.</div><div class="tbl-wrap"><table>
        <tr><th>Kategorija</th>${m6.map(m => `<th>${m.slice(5)}/${m.slice(2, 4)}</th>`).join('')}<th>Povpr.</th></tr>
        ${kr.map(r => `<tr data-k="${esc(r.k)}" class="tap"><td class="b ${sel === r.k ? 'gold' : ''}">${esc(r.k)}</td>${m6.map(m => { const v = kat[r.k][m] || 0, a = r.s / m6.length;
          return `<td style="${v > a * 1.3 && v - a > 20 ? 'color:var(--red)' : v === 0 ? 'color:var(--muted)' : ''}">${nf0.format(v)}</td>`; }).join('')}<td class="b">${nf0.format(r.s / m6.length)}</td></tr>`).join('')}
      </table></div></div>${sub}`;
  },
  racuni() {
    const R = SH('fin', 'Računi'), h = headerIdx(R, 'Račun'), m = colMap(R.v[h < 0 ? 0 : h] || []);
    const all = h < 0 ? [] : R.v.slice(h + 1).filter(r => r[0]);
    const closed = r => String(r[m['Status']] || '').toLowerCase() === 'zaprt';
    const rows = all.filter(r => !closed(r));
    const mask = s => { s = String(s || '').replace(/\s/g, ''); return s.length > 8 ? s.slice(0, 4) + ' •••• ' + s.slice(-4) : s; };
    const share = r => (num(r[m['Moj delež (%)']]) == null ? 100 : num(r[m['Moj delež (%)']])) / 100;
    const denar = rows.reduce((s, r) => s + (num(r[m['Stanje (denar)']]) || 0) * share(r), 0);
    const inv = rows.reduce((s, r) => s + (num(r[m['Vrednost investicij (€)']]) || 0) * share(r), 0);
    const stale = d => { const s = String(d || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) && (Date.now() - new Date(s.slice(0, 10)).getTime()) / 86400000 > 45; };
    const card = r => `<div class="card"><div class="row" style="border:0;padding-top:0"><div class="grow"><div class="b" style="font-size:16px">${esc(r[0])}</div>
        <div class="small mut">${esc([r[m['Banka / broker']], r[m['Vrsta računa']], r[m['Valuta']]].filter(Boolean).join(' · '))}</div></div><b style="font-size:19px">${eur(r[m['Stanje (denar)']])}</b></div>
        <div class="detail"><div><span>IBAN</span><span>${esc(mask(r[m['IBAN']]))}</span></div><div><span>Stanje na dan</span><span>${esc(dfmt(r[m['Stanje na dan']]))}${stale(r[m['Stanje na dan']]) ? ' ⚠ staro več kot 45 dni' : ''}</span></div>
        <div><span>Zadnji uvoz</span><span>${esc(dfmt(r[m['Zadnji uvoz']]))}</span></div>${num(r[m['Moj delež (%)']]) != null && num(r[m['Moj delež (%)']]) !== 100 ? `<div><span>Moj delež</span><span>${r[m['Moj delež (%)']]} %</span></div>` : ''}
        ${num(r[m['Vrednost investicij (€)']]) ? `<div><span>Investicije</span><span>${eur(r[m['Vrednost investicij (€)']])}</span></div><div><span>Denar + investicije</span><span>${eur((num(r[m['Stanje (denar)']]) || 0) + num(r[m['Vrednost investicij (€)']]))}</span></div>` : ''}
        ${r[m['Opomba (identiteta)']] ? `<div><span>Opomba</span><span>${esc(r[m['Opomba (identiteta)']])}</span></div>` : ''}</div></div>`;
    const closedHtml = all.filter(closed).map(r => `<div class="row"><div class="grow"><div class="b">${esc(r[0])}</div><div class="small mut">zaprt${r[m['Razlog zaprtja / kam je šel preostanek']] ? ' · ' + esc(r[m['Razlog zaprtja / kam je šel preostanek']]) : ''}</div></div></div>`).join('');
    return `<div class="card"><div class="kpis"><div class="kpi"><span>Denar skupaj (moj del)</span><b>${eur(denar)}</b></div><div class="kpi"><span>Investicije</span><b>${eur(inv)}</b></div><div class="kpi wide"><span>Skupaj na računih</span><b>${eur(denar + inv)}</b></div></div></div>
      ${rows.map(card).join('')}${closedHtml ? `<div class="card"><h3>Zaprti računi</h3>${closedHtml}</div>` : ''}${importCard()}`;
  }
};
const FIN_BIND = {
  pregled() {
    $app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const M = finModel(), i = M.months.indexOf(st.ui.finMon) - (+b.dataset.m); if (M.months[i]) { st.ui.finMon = M.months[i]; render(); } });
    $app.querySelectorAll('[data-k]').forEach(r => r.onclick = () => { st.ui.finF = { q: '', acc: '', kat: r.dataset.k, mon: st.ui.finMon, rev: false }; st.tab.fin = 'gibanja'; render(); });
  },
  gibanja() {
    const f = st.ui.finF; let lim = 150;
    const draw = () => {
      const M = finModel(), q = f.q.toLowerCase();
      const L = M.tx.filter(x => (!f.acc || x.acc === f.acc) && (!f.kat || x.kat === f.kat) && (!f.mon || x.mon === f.mon) && (!f.rev || x.razv === 'Za pregled') &&
        (!q || (String(x.opis) + ' ' + String(x.podr) + ' ' + String(x.op) + ' ' + x.pod).toLowerCase().includes(q)));
      const sum = L.reduce((s, x) => s + x.eur, 0);
      let html = `<div class="small mut" style="margin:0 2px 8px">${L.length} transakcij · skupaj <b class="${sgn(sum)}">${eur(sum)}</b></div><div class="card" style="padding:4px 12px">`, lastD = '';
      L.slice(0, lim).forEach(x => {
        if (x.date !== lastD) { html += `<div class="tiny gold" style="padding:8px 0 2px">${dfmt(x.date)}</div>`; lastD = x.date; }
        html += `<div class="row tap" data-i="${x.i}"><div class="grow"><div class="ttl">${esc(x.opis)}</div><div class="tiny mut">${esc(x.kat)}${x.pod ? ' · ' + esc(x.pod) : ''} · ${esc(x.acc)} ${x.razv === 'Za pregled' ? chip('za pregled', 'y') : ''}</div></div>
          <b class="${x.tip === 'Prenos' ? 'mut' : sgn(x.eur)} nowrap">${eur(x.eur)}</b></div><div class="det" id="d${x.i}"></div>`;
      });
      html += '</div>' + (L.length > lim ? '<button class="more" id="more">Pokaži več</button>' : '') + (!L.length ? '<div class="empty">Ni zadetkov.</div>' : '');
      const box = document.getElementById('txl'); box.innerHTML = html;
      box.querySelectorAll('.row[data-i]').forEach(r => r.onclick = () => {
        const d = document.getElementById('d' + r.dataset.i); if (d.innerHTML) { d.innerHTML = ''; return; }
        const x = M.tx.find(t => t.i === +r.dataset.i);
        d.innerHTML = `<div class="detail">${[['Datum', dfmt(x.date)], ['Račun', x.acc], ['Opis', x.opis], ['Podrobnosti', x.podr], ['Znesek', (x.zn != null ? nf2.format(x.zn) : '') + ' ' + (x.val || '')], ['Znesek EUR', eur(x.eur)],
          ['Tip', x.tip], ['Kategorija', x.kat], ['Podkategorija', x.pod], ['Razvrstitev', x.razv], ['Opomba', x.op]].filter(p => p[1]).map(p => `<div><span>${p[0]}</span><span>${esc(p[1])}</span></div>`).join('')}</div>`;
      });
      const mb = document.getElementById('more'); if (mb) mb.onclick = () => { lim += 300; draw(); };
    };
    const on = (id, k, ev, fn) => { const el = document.getElementById(id); el.addEventListener(ev, () => { f[k] = fn ? fn(el.value) : el.value; lim = 150; draw(); }); };
    on('fq', 'q', 'input'); on('facc', 'acc', 'change'); on('fkat', 'kat', 'change'); on('fmon', 'mon', 'change'); on('frev', 'rev', 'change', v => !!v);
    draw();
  },
  racuni() { bindImport(); },
  stat() { $app.querySelectorAll('tr[data-k]').forEach(r => r.onclick = () => { st.ui.finKat = st.ui.finKat === r.dataset.k ? null : r.dataset.k; render(); setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 50); }); }
};


// ================================================================ UVOZ PDF IZPISKOV (Finance)
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
st.imp = null;   // {lines:[{name,html,cls}], running}
const INV_BANKS = ['Interactive Brokers', 'Trade Republic'];
function pagesToText(pages) {
  return pages.map(pg => {
    const its = pg.items.slice().sort((a, b) => a.y - b.y || a.x - b.x), out = [];
    its.forEach(it => { const L = out.length ? out[out.length - 1] : null; if (L && Math.abs(L.y - it.y) <= 2) L.items.push(it); else out.push({ y: it.y, items: [it] }); });
    return out.map(L => L.items.sort((a, b) => a.x - b.x).map(i => i.s).join(' ')).join('\n');
  }).join('\n');
}
async function invPost(body) {
  if (!st.cfg || !st.cfg.fin) throw new Error('v aplikaciji manjka URL tabele');
  const r = await fetch(st.cfg.fin, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ k: st.cfg.k }, body)), redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
function importCard() {
  const I = st.imp;
  return `<div class="card" style="padding:10px 12px"><div class="row" style="border:0;padding:0">
      <div class="grow"><div class="b">📥 Uvoz izpiska</div><div class="tiny mut">Vsi izpiski (DBS, Revolut, IBKR, Trade Republic) gredo v eno tabelo FINANCE. Več datotek hkrati je v redu.</div></div>
      <button class="btn" id="impbtn" ${I && I.running ? 'disabled style="opacity:.5"' : ''}>Izberi datoteke</button></div>
      <input type="file" id="impfile" accept="application/pdf,.pdf,text/csv,.csv" multiple style="display:none">
      <div id="implog">${I ? impLines() : ''}</div></div>`;
}
function impLines() { return st.imp.lines.map(l => `<div class="alert ${l.cls || ''}" style="margin:8px 0 0">${l.html}</div>`).join(''); }
function paintImp() { const el = document.getElementById('implog'); if (el) el.innerHTML = impLines(); const b = document.getElementById('impbtn'); if (b) { b.disabled = !!st.imp.running; b.style.opacity = st.imp.running ? .5 : 1; } }
function bindImport() {
  const b = document.getElementById('impbtn'), f = document.getElementById('impfile'); if (!b) return;
  b.onclick = () => f.click();
  f.onchange = () => { const L = Array.from(f.files).map(x => ({ name: x.name, blob: x })); f.value = ''; runImport(L); };
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('ni povezave do ' + new URL(src).host)); document.head.appendChild(s); }); }
async function getParser() {
  if (window.FinParser) return window.FinParser;
  let code = null;
  try { const j = await apiGet(st.cfg.fin + (st.cfg.fin.includes('?') ? '&' : '?') + 'parser=1', st.cfg.k, ''); if (j.parser) { code = j.parser; localStorage.setItem(LS.parser, code); } else if (j.error) throw new Error(j.error); }
  catch (e) { code = localStorage.getItem(LS.parser); if (!code) throw new Error('razčlenjevalnika ni bilo mogoče naložiti (' + e.message + ')'); }
  window.FinParser = new Function(code + '\n;return FinParser;')();
  return window.FinParser;
}
async function pdfPages(buf) {
  await loadScript(PDFJS + 'pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise, pages = [];
  for (let p = 1; p <= doc.numPages; p++) {   // enako kot Uvoz.html v tabeli
    const pg = await doc.getPage(p), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    pages.push({ items: tc.items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str.trim(), x: i.transform[4], y: vp.height - i.transform[5], w: i.width })) });
  }
  return pages;
}
function bufB64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
async function apiPost(body) {
  const r = await fetch(st.cfg.fin, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ k: st.cfg.k }, body)), redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function runImport(files) {
  files = files.filter(f => /\.(pdf|csv)$/i.test(f.name) || /pdf|csv/.test(f.blob.type || ''));
  if (!files.length) { toast('Izberi PDF ali CSV datoteko.'); return; }
  if (!st.cfg.fin) { toast('Povezava za Finance ni nastavljena.'); return; }
  st.imp = { lines: [], running: true };
  if (st.view !== 'fin' || st.tab.fin !== 'racuni') { st.view = 'fin'; st.tab.fin = 'racuni'; render(); } else paintImp();
  setTimeout(() => { const c = document.getElementById('implog'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 100);
  let ok = 0;
  for (const f of files) {
    const L = { name: f.name, html: '⏳ ' + esc(f.name) + ' – berem datoteko …' }; st.imp.lines.push(L); paintImp();
    try {
      const isCsv = /\.csv$/i.test(f.name), P = await getParser(), buf = await f.blob.arrayBuffer(), b64 = bufB64(buf);
      let parsed, pages = null, text = null;
      if (isCsv) { text = new TextDecoder('utf-8').decode(buf); parsed = P.parseText(text, f.name); }
      else { pages = await pdfPages(buf.slice(0)); parsed = P.parse(pages); }
      const info = `${esc(parsed.bank)} ${esc(dfmt(parsed.from || ''))} – ${esc(dfmt(parsed.to || ''))}, ${parsed.tx.length} transakcij${parsed.ok ? ' · kontrola ✓' : ' · kontrola ✗'}`;
      if (INV_BANKS.indexOf(parsed.bank) >= 0) {   // IBKR in Trade Republic → INVESTICIJE
        if (!text) text = pagesToText(pages);
        L.html = '⏳ ' + esc(f.name) + `<div class="tiny mut">${info} · pošiljam v INVESTICIJE …</div>`; paintImp();
        const r = await invPost({ action: 'import_inv', fileName: f.name, bank: parsed.bank, text: text, file: b64, mime: isCsv ? 'text/csv' : 'application/pdf' });
        L.html = (r.ok ? '✅ ' : '❌ ') + esc(f.name) + `<div class="tiny mut">${info} → Investicije</div><div class="small ${r.ok ? 'pos' : 'neg'}">${esc(r.msg || '')}</div>` +
          (r.saved ? `<div class="tiny mut">📁 ${esc(r.saved)}</div>` : '');
        if (r.ok) ok++;
      } else {                                      // DBS / Revolut → Finance
        L.html = '⏳ ' + esc(f.name) + `<div class="tiny mut">${info} · zapisujem …</div>`; paintImp();
        const r = await apiPost({ action: 'import', fileName: f.name, data: parsed, pdf: b64, mime: 'application/pdf' });
        L.html = (r.ok ? '✅ ' : '❌ ') + esc(f.name) + `<div class="tiny mut">${info}</div><div class="small ${r.ok ? 'pos' : 'neg'}">${esc(r.msg || '')}</div>` +
          (r.saved ? `<div class="tiny mut">📁 ${esc(r.saved)}</div>` : '');
        if (r.ok) ok++;
      }
    } catch (e) { L.html = '❌ ' + esc(f.name) + `<div class="small neg">${esc(e && e.message ? e.message : e)}</div>`; }
    paintImp();
  }
  const fin = { html: '⏳ Osvežujem pregled in statistiko v tabeli …' }; st.imp.lines.push(fin); paintImp();
  try { const r = await apiPost({ action: 'refresh' }); if (!r.ok) throw new Error(r.msg); await refresh('fin', true);
    fin.html = ok ? '✅ Končano. Rumene vrstice (»za pregled«) popraviš v tabeli.' : 'Končano – nič ni bilo uvoženo.'; }
  catch (e) { fin.html = '❌ Osvežitev: ' + esc(e.message); }
  st.imp.running = false;
  if (st.view === 'fin' && st.tab.fin === 'racuni') { render(); const c = document.getElementById('implog'); if (c) c.scrollIntoView({ block: 'center' }); }
}
/** PDF-ji, poslani prek »Deli → Moje finance« (shrani jih sw.js). */
async function checkShared() {
  if (!('caches' in window)) return;
  try {
    const c = await caches.open('fa-share'), keys = await c.keys(); if (!keys.length) return;
    const files = [];
    for (const k of keys) { const r = await c.match(k); files.push({ name: decodeURIComponent(r.headers.get('x-name') || 'izpisek.pdf'), blob: await r.blob() }); await c.delete(k); }
    if (location.search) history.replaceState(null, '', location.pathname);
    runImport(files);
  } catch (e) { }
}

// ================================================================ INVESTICIJE
const INV_TABS = [['pregled', '📊', 'Pregled'], ['poz', '💼', 'Pozicije'], ['gib', '🧾', 'Gibanja'], ['davki', '🧮', 'Davki'], ['trg', '🌍', 'Trg'], ['ana', '🔬', 'Analiza']];
function tableOf(name, first) {
  const s = SH('inv', name), h = headerIdx(s, first); if (h < 0) return { s, h: -1, m: {}, rows: [] };
  const rows = []; for (let r = h + 1; r < s.v.length; r++) { if (String(s.v[r][0]).indexOf('🔔') === 0) break; if (s.v[r][0] !== '' && s.v[r][0] != null) rows.push(r); }
  return { s, h, m: colMap(s.v[h]), rows };
}
const cv = (T, r, name) => T.m[name] == null ? '' : T.s.v[r][T.m[name]];
const cd = (T, r, name) => T.m[name] == null ? '' : D(T.s, r, T.m[name]);
function invPositions() {
  return memo('pos', () => { const T = tableOf('PORTFELJ', 'Ticker'); return { T, rows: T.rows.filter(r => num(cv(T, r, 'Količina')) > 0) }; });
}
const INV = {
  pregled() {
    const p = SH('inv', 'PORTFELJ'), s = SH('inv', 'STATISTIKA');
    const k = [0, 2, 4, 6, 8, 10].map(c => [D(p, 2, c), D(p, 3, c), num(p.v[3] && p.v[3][c])]).filter(x => x[0]);
    const z = tableOf('ZGODOVINA', 'Datum'), Z = z.rows.map(r => ({ d: String(z.s.v[r][0]), val: num(z.s.v[r][3]) != null ? num(z.s.v[r][3]) : num(z.s.v[r][1]), vl: num(z.s.v[r][2]), b: num(z.s.v[r][4]), di: num(z.s.v[r][5]), bdi: num(z.s.v[r][6]) }))
      .filter(x => /^\d{4}-/.test(x.d));
    const mode = st.ui.invChart || 'val';
    const chart = Z.length > 1 ? (mode === 'val'
      ? lineChart([{ name: 'Vrednost (+ gotovina)', color: '#d4af37', pts: Z.map(x => [dnum(x.d), x.val]) }, { name: 'Neto vložek', color: '#8a9bb5', dash: 1, pts: Z.map(x => [dnum(x.d), x.vl]) }, { name: 'Enako v primerjalnem ETF', color: '#5aa9ff', w: 1.6, pts: Z.map(x => [dnum(x.d), x.b]) }], { fmtX: dlab })
      : lineChart([{ name: 'D/I portfelja', color: '#2ecc71', pts: Z.map(x => [dnum(x.d), x.di]) }, { name: 'D/I primerjave', color: '#5aa9ff', w: 1.6, pts: Z.map(x => [dnum(x.d), x.bdi]) }], { fmtX: dlab, zero: 1 }))
      : '<div class="empty small">Graf se pojavi po »Osveži vse« v tabeli.</div>';
    const blocks = [[0, 1], [3, 4], [6, 7]].map(([a, b]) => { const out = []; let title = D(s, 2, a); for (let r = 3; r < 12 && r < s.v.length; r++) { const l = D(s, r, a); if (l) out.push([l, D(s, r, b), num(s.v[r][b])]); } return { title, out }; });
    const O = SH('inv', 'OPOZORILA'), al = O.v.slice(3).filter(r => r[3]).slice(0, 8);
    const warn = String(D(p, 4, 0)).startsWith('⚠') ? `<div class="alert" style="color:var(--orange)">${esc(D(p, 4, 0))}</div>` : '';
    return `${warn}<div class="card"><div class="kpis">${k.map((x, i) => `<div class="kpi ${i === 0 ? 'wide' : ''}"><span>${esc(x[0])}</span><b class="${i >= 2 && i !== 4 ? sgn(x[2]) : ''}">${esc(x[1])}</b></div>`).join('')}</div></div>
      <div class="card"><h3>Rast portfelja</h3><div class="seg"><button data-c="val" class="${mode === 'val' ? 'on' : ''}">Vrednost in vložki</button><button data-c="di" class="${mode === 'di' ? 'on' : ''}">Samo donos (brez vložkov)</button></div>${chart}</div>
      ${blocks.filter(b => b.out.length).map(b => `<div class="card kvlist"><h3>${esc(b.title || '')}</h3>${b.out.map(x => `<div class="row"><span>${esc(x[0])}</span><b class="${/D\/I|Donos|Razlika|donos/.test(x[0]) ? sgn(x[2]) : ''}">${esc(x[1])}</b></div>`).join('')}</div>`).join('')}
      <div class="card"><h3>Opozorila</h3>${al.length ? al.map(r => `<div class="alert">${r[2] === 'visoka' ? '🔴' : r[2] === 'srednja' ? '🟠' : '⚪'} <span class="tiny mut">${esc(dfmt(r[0]))} · ${esc(r[1])}</span><br>${esc(r[3])}</div>`).join('') : '<div class="empty small">Ni opozoril. ✅</div>'}</div>`;
  },
  poz() {
    const { T, rows } = invPositions(), sel = st.ui.invPos;
    if (sel) return posDetail(sel);
    const tot = rows.reduce((s, r) => s + (num(cv(T, r, 'Tržna vrednost')) || 0), 0);
    return `<div class="card" style="padding:4px 12px">${rows.length ? rows.map(r => { const v = num(cv(T, r, 'Tržna vrednost')), p = num(cv(T, r, 'Nerealiziran %')), dl = num(cv(T, r, 'Delež portfelja'));
      return `<div class="row tap" data-t="${esc(cv(T, r, 'Ticker'))}"><div class="grow"><div class="ttl"><b>${esc(cv(T, r, 'Ticker'))}</b> <span class="small mut">${esc(cv(T, r, 'Ime'))}</span></div>
        <div class="tiny mut">${esc(cv(T, r, 'Vrsta'))} · ${esc(cv(T, r, 'Broker'))} · ${esc(cd(T, r, 'Količina'))} kos</div><div class="bar"><i style="width:${(dl || (v && tot ? v / tot : 0)) * 100}%"></i></div></div>
        <div class="r"><b>${eur(v)}</b><div class="small ${sgn(p)}">${esc(cd(T, r, 'Nerealiziran D/I'))} · ${pct(p)}</div><div class="tiny mut">${pct(dl, 0)} · 7 dni ${esc(cd(T, r, 'Sprememba 7 dni')) || '—'}</div></div></div>`; }).join('') : '<div class="empty">Ni odprtih pozicij.</div>'}</div>`;
  },
  gib() {
    const seg = st.ui.invGib || 'tr', q = st.ui.invQ || '';
    return `<div class="seg"><button data-s="tr" class="${seg === 'tr' ? 'on' : ''}">Nakupi in prodaje</button><button data-s="de" class="${seg === 'de' ? 'on' : ''}">Denar</button></div>
      <input id="iq" placeholder="🔍 Išči (ticker, broker, vrsta) …" value="${esc(q)}" style="margin-bottom:10px"><div id="gl"></div>`;
  },
  davki() {
    const T = tableOf('DAVKI', 'Ticker'), P = tableOf('PRODAJE', 'Leto');
    const lots = T.rows.map(r => ({ r, tk: cv(T, r, 'Ticker'), d: cv(T, r, 'Datum nakupa'), q: cd(T, r, 'Preostala količina'), y: num(cv(T, r, 'Imetništvo (let)')), rate: num(cv(T, r, 'Trenutna stopnja')),
      next: cv(T, r, 'Naslednji nižji razred'), dn: num(cv(T, r, 'Dni do nižjega razreda')), tax: num(cv(T, r, 'Davek, če prodam danes')), di: num(cv(T, r, 'Nerealiziran D/I (dejanski)')) }))
      .sort((a, b) => (a.dn == null ? 1e9 : a.dn) - (b.dn == null ? 1e9 : b.dn));
    const taxSum = lots.reduce((s, l) => s + (l.tax || 0), 0);
    // povzetek po letih (desno na PRODAJE, stolpec »Leto« od X naprej)
    const ps = P.s, h = P.h, sc = h >= 0 ? ps.v[h].indexOf('Leto', 5) : -1, sum = [];
    if (sc > 0) for (let r = h + 1; r < ps.v.length; r++) if (ps.v[r][sc] !== '' && ps.v[r][sc] != null) sum.push([ps.v[r][sc], D(ps, r, sc + 1), D(ps, r, sc + 2), D(ps, r, sc + 4), D(ps, r, sc + 5), num(ps.v[r][sc + 5])]);
    const dl = deadlines();
    return `<div class="card"><h3>Roki</h3>${dl.map(x => `<div class="row"><div class="grow"><div class="b">${esc(x[0])}</div><div class="tiny mut">${esc(x[2])}</div></div><div class="r"><b>${esc(x[1])}</b><div class="tiny ${x[3] < 30 ? 'neg' : 'mut'}">čez ${x[3]} dni</div></div></div>`).join('')}</div>
      <div class="card"><div class="kpis"><div class="kpi"><span>Odprtih lotov</span><b>${lots.length}</b></div><div class="kpi"><span>Davek, če prodam vse danes</span><b>${eur(taxSum)}</b></div></div></div>
      <div class="card"><h3>Loti in nižja davčna stopnja</h3>${lots.map(l => `<div class="row"><div class="grow"><div class="ttl"><b>${esc(l.tk)}</b> <span class="tiny mut">kupljeno ${esc(dfmt(l.d))} · ${esc(l.q)} kos</span></div>
        <div class="tiny mut">imetništvo ${l.y != null ? l.y.toFixed(1).replace('.', ',') + ' let' : '—'} · D/I <span class="${sgn(l.di)}">${eur(l.di)}</span> · davek danes ${eur(l.tax)}</div>
        <div class="bar"><i style="width:${Math.min(100, (l.y || 0) / 15 * 100)}%;background:var(--green)"></i></div></div>
        <div class="r">${chip(pct(l.rate, 0), l.rate === 0 ? 'g' : l.rate >= 0.25 ? 'r' : 'o')}<div class="tiny mut" style="margin-top:3px">${l.next ? esc(dfmt(l.next)) : ''}</div><div class="tiny gold">${l.dn != null ? 'še ' + nf0.format(l.dn) + ' dni' : ''}</div></div></div>`).join('') || '<div class="empty">Ni odprtih lotov.</div>'}</div>
      ${sum.length ? `<div class="card"><h3>Prodaje po letih</h3><div class="tbl-wrap"><table><tr><th>Leto</th><th>Dobički (osnova)</th><th>Izgube</th><th>Ocena davka</th><th>Dejanski D/I</th></tr>
        ${sum.map(x => `<tr><td class="b">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td class="${sgn(x[5])}">${esc(x[4])}</td></tr>`).join('')}</table></div></div>` : ''}
      <p class="tiny mut c">Popisne liste in XML za eDavke izvoziš v tabeli (meni 📊 Investicije).</p>`;
  },
  trg() {
    const view = st.ui.trgView || 'trg';
    const top = `<div class="seg"><button data-v="trg" class="${view === 'trg' ? 'on' : ''}">🌍 Trg in seznam želja</button><button data-v="skn" class="${view === 'skn' ? 'on' : ''}">📡 Skener</button></div>`;
    if (view === 'skn') return top + sknView();
    return top + INV.trg0();
  },
  trg0() {
    const s = SH('inv', 'TRG'), seg = st.ui.trgSeg || 'all';
    const ind = []; for (let r = 4; r < 19 && r < s.v.length; r++) if (s.v[r][0]) ind.push(r);
    const T = tableOf('TRG', 'Na grafu'), rows = T.rows.filter(r => cv(T, r, 'Ticker') && (seg === 'all' || (seg === 'p' ? cv(T, r, 'Vrsta vrstice') === 'Portfelj' : cv(T, r, 'Vrsta vrstice') !== 'Portfelj') || (seg === 'sig' && /🟢|🟡/.test(cv(T, r, 'Signal')))));
    const filtered = seg === 'sig' ? rows.filter(r => /🟢|🟡/.test(cv(T, r, 'Signal'))) : rows;
    // opozorila in novice
    let ar = s.v.findIndex(r => String(r[0]).indexOf('🔔') === 0), al = [], news = [], nr = s.v.findIndex(r => String(r[0]).indexOf('📰') === 0);
    if (ar >= 0) for (let r = ar + 1; r < s.v.length && s.v[r][0]; r++) al.push([s.v[r][0], s.v[r][1]]);
    if (nr >= 0) for (let r = nr + 2; r < s.v.length; r++) if (s.v[r][2]) news.push({ sek: s.v[r][0], d: s.v[r][1], t: D(s, r, 2), src: s.v[r][3], url: s.links && s.links[r + ',2'] });
    const bgc = c => ({ '#d9ead3': 'g', '#fff2cc': 'y', '#fce5cd': 'o', '#f4cccc': 'r' }[String(c).toLowerCase()] || '');
    return `<div class="card"><h3>Stanje trga</h3>${ind.map(r => `<div class="row tap" data-x="${r}"><div class="grow"><div class="ttl b">${esc(s.v[r][0])}</div><div class="tiny mut">1 dan ${esc(D(s, r, 2))} · 1 mesec ${esc(D(s, r, 3))}</div></div>
        <div class="r"><b>${esc(D(s, r, 1))}</b><div>${chip(D(s, r, 4), bgc(s.bg && s.bg[r] && s.bg[r][4]))}</div></div></div><div class="det" id="x${r}"></div>`).join('')}</div>
      ${al.length ? `<div class="card"><h3>Aktivna opozorila</h3>${al.map(a => `<div class="alert">${esc(a[0])} ${esc(a[1])}</div>`).join('')}</div>` : ''}
      <div class="seg"><button data-g="all" class="${seg === 'all' ? 'on' : ''}">Vse</button><button data-g="p" class="${seg === 'p' ? 'on' : ''}">Moje</button><button data-g="w" class="${seg === 'w' ? 'on' : ''}">Želje</button><button data-g="sig" class="${seg === 'sig' ? 'on' : ''}">Signali</button></div>
      <div class="card" style="padding:4px 12px">${filtered.map(r => { const d1 = num(cv(T, r, '1 dan')), y1 = num(cv(T, r, '1 leto')), fh = num(cv(T, r, 'Od 52-ted. vrha')), sig = cd(T, r, 'Signal');
        return `<div class="row tap" data-w="${r}"><div class="grow"><div class="ttl"><b>${esc(cv(T, r, 'Ticker'))}</b> <span class="small mut">${esc(cv(T, r, 'Ime'))}</span></div>
          <div class="tiny mut">${esc(cv(T, r, 'Kategorija'))} · od vrha <span class="${sgn(fh)}">${pct(fh, 0)}</span> · 1 leto <span class="${sgn(y1)}">${pct(y1, 0)}</span></div>${sig ? `<div class="tiny">${esc(sig)}</div>` : ''}</div>
          <div class="r"><b>${esc(cd(T, r, 'Cena'))}</b> <span class="tiny mut">${esc(cv(T, r, 'Valuta'))}</span><div class="small ${sgn(d1)}">${pct(d1)}</div></div></div><div class="det" id="w${r}"></div>`; }).join('') || '<div class="empty">Ni papirjev v tem pogledu.</div>'}</div>
      ${news.length ? `<div class="card"><h3>Novice</h3>${news.map(n => `<div class="row"><div class="grow"><div class="small">${n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.t)}</a>` : esc(n.t)}</div><div class="tiny mut">${esc(n.sek)} · ${esc(n.src)} · ${esc(n.d)}</div></div></div>`).join('')}</div>` : ''}`;
  },
  ana() {
    const s = SH('inv', 'ANALIZA'), seg = st.ui.anaSeg || 'last';
    const head = `<div class="seg"><button data-a="last" class="${seg === 'last' ? 'on' : ''}">Zadnja analiza</button><button data-a="arh" class="${seg === 'arh' ? 'on' : ''}">Arhiv</button></div>`;
    if (seg === 'arh') {
      const A = SH('inv', 'ARHIV ANALIZ'), h = headerIdx(A, 'Datum'); if (h < 0) return head + '<div class="empty">Arhiv je prazen.</div>';
      const m = colMap(A.v[h]), rows = A.v.map((r, i) => i).filter(i => i > h && A.v[i][1]).reverse();
      return head + rows.map(r => `<div class="card"><div class="row" style="border:0;padding-top:0"><div class="grow"><div class="b">${esc(A.v[r][2])} <span class="mut small">${esc(A.v[r][1])}</span></div>
        <div class="tiny mut">${esc(dfmt(A.v[r][0]))} · ${esc(A.v[r][3])}</div></div><div class="r"><b>${esc(D(A, r, m['Skupna ocena']))}</b><div class="tiny mut">skupna ocena</div></div></div>
        <div class="detail">${ARHF.map(f => m[f] != null && D(A, r, m[f]) ? `<div><span>${esc(f)}</span><span>${esc(D(A, r, m[f]))}</span></div>` : '').join('')}</div>
        ${D(A, r, m['Moja odločitev / opomba']) ? `<div class="para">📝 ${esc(D(A, r, m['Moja odločitev / opomba']))}</div>` : ''}</div>`).join('');
    }
    if (!s.v.length || !String(D(s, 3, 1))) return head + '<div class="empty">Na listu ANALIZA še ni analize. Vpiši ticker v tabeli (B4).</div>';
    let html = head + `<div class="card"><div class="b" style="font-size:18px">${esc(D(s, 3, 1))}</div><div class="tiny mut">${esc(D(s, 6, 1))}</div></div>`;
    // ostale vrstice (od 10 naprej) – razdeljene na razdelke
    let tbl = null; const flush = () => { if (tbl) { html += `<div class="card" style="padding:8px"><div class="tbl-wrap"><table>${tbl}</table></div></div>`; tbl = null; } };
    const bgcls = c => { c = String(c || '').toLowerCase(); return { '#d9ead3': 'rgba(46,204,113,.18)', '#fff2cc': 'rgba(241,196,15,.14)', '#fce5cd': 'rgba(245,166,35,.18)', '#f4cccc': 'rgba(255,107,107,.18)', '#eef3fb': 'rgba(90,169,255,.10)' }[c] || ''; };
    for (let r = 9; r < s.v.length; r++) {
      const row = s.d[r] || [], bg = (s.bg && s.bg[r]) || [], b = (s.b && s.b[r]) || [];
      let lastC = row.length - 1; while (lastC >= 0 && !row[lastC]) lastC--;
      if (lastC < 0) { flush(); continue; }
      if (String(bg[0]).toLowerCase() === '#1f3864') { flush(); html += `<div class="sec-title">${esc(row[0])}</div>`; continue; }
      if (lastC === 0 || (lastC === 1 && String(row[1]).length > 80) || (lastC <= 1 && !row[1] && String(row[0]).length > 60)) {
        flush(); html += lastC === 0 ? `<div class="para mut">${esc(row[0])}</div>` : `<div class="card"><div class="b small gold">${esc(row[0])}</div><div class="para">${esc(row[1])}</div></div>`; continue; }
      const isHead = String(bg[0]).toLowerCase() === '#d9e2f3';
      if (!tbl) tbl = '';
      const n = Math.max(lastC + 1, 2);
      tbl += '<tr>' + row.slice(0, n).map((x, c) => { const col = bgcls(bg[c]); const tag = isHead ? 'th' : 'td';
        return `<${tag} style="${col ? 'background:' + col + ';' : ''}${b[c] ? 'font-weight:650;' : ''}${String(x).length > 40 ? 'white-space:normal;min-width:200px;text-align:left' : ''}">${esc(x)}</${tag}>`; }).join('') + '</tr>';
    }
    flush();
    return html;
  }
};
const ARHF = ['Cena', 'DCF osnovni (valuta cene)', 'Cena glede na DCF', 'P/E', 'EV/EBITDA', 'FCF donos', 'ROIC', 'Neto dolg/EBITDA', 'TER (ETF)', 'Vrednotenje', 'Kakovost', 'Rast', 'Finančna trdnost', 'Trend'];
function posDetail(tk) {
  const { T, rows } = invPositions(), r = rows.find(x => cv(T, x, 'Ticker') === tk);
  if (r == null) { st.ui.invPos = null; return INV.poz(); }
  const F = ['Ime', 'Opis / sektor', 'Vrsta', 'Broker', 'Država', 'Količina', 'Povpr. nabavna cena (s prov.)', 'Vložek (s prov.)', 'Trenutna cena EUR', 'Tržna vrednost', 'Nerealiziran D/I', 'Nerealiziran %',
    'Realiziran D/I', 'Dividende', 'Provizije', 'Skupni D/I', 'Delež portfelja', 'TER', 'Letni strošek TER (ocena)', 'Davek, če prodam danes', 'Neto D/I po davku', 'Sprememba 7 dni', 'Skupaj vloženo (vsi nakupi)', 'Donos glede na vložek'];
  const D2 = tableOf('DAVKI', 'Ticker'), lots = D2.rows.filter(x => cv(D2, x, 'Ticker') === tk);
  const TR = tableOf('TRANSAKCIJE', 'Datum'), tr = TR.rows.filter(x => cv(TR, x, 'Ticker') === tk).reverse();
  return `<button class="btn sec" id="pback" style="margin-bottom:10px">‹ Vse pozicije</button>
    <div class="card"><div class="b" style="font-size:20px">${esc(tk)}</div><div class="small mut">${esc(cv(T, r, 'Ime'))}</div>
    <div class="kpis" style="margin-top:10px"><div class="kpi"><span>Tržna vrednost</span><b>${esc(cd(T, r, 'Tržna vrednost'))}</b></div><div class="kpi"><span>Nerealiziran D/I</span><b class="${sgn(num(cv(T, r, 'Nerealiziran D/I')))}">${esc(cd(T, r, 'Nerealiziran D/I'))}</b></div></div></div>
    <div class="card kvlist"><h3>Podrobnosti</h3>${F.filter(f => cd(T, r, f)).map(f => `<div class="row"><span>${esc(f)}</span><b>${esc(cd(T, r, f))}</b></div>`).join('')}</div>
    <div class="card"><h3>Loti (davki)</h3>${lots.map(x => `<div class="detail"><div><span>Nakup</span><span>${esc(dfmt(cv(D2, x, 'Datum nakupa')))} · ${esc(cd(D2, x, 'Preostala količina'))} kos</span></div>
      <div><span>Imetništvo</span><span>${esc(cd(D2, x, 'Imetništvo (let)'))} let</span></div><div><span>Trenutna stopnja</span><span>${esc(cd(D2, x, 'Trenutna stopnja'))}</span></div>
      <div><span>Naslednji nižji razred</span><span>${esc(dfmt(cv(D2, x, 'Naslednji nižji razred')))} (${esc(cd(D2, x, 'Dni do nižjega razreda'))} dni)</span></div><div><span>Davek, če prodam danes</span><span>${esc(cd(D2, x, 'Davek, če prodam danes'))}</span></div></div>`).join('') || '<div class="empty small">Ni lotov.</div>'}</div>
    <div class="card"><h3>Transakcije</h3>${tr.map(x => `<div class="row"><div class="grow"><div class="b small">${esc(cv(TR, x, 'Tip'))} · ${esc(cd(TR, x, 'Količina'))} kos</div><div class="tiny mut">${esc(dfmt(cv(TR, x, 'Datum')))} · ${esc(cv(TR, x, 'Broker / platforma'))}</div></div><b>${esc(cd(TR, x, 'Skupaj EUR (s provizijo)'))}</b></div>`).join('') || '<div class="empty small">Ni transakcij.</div>'}</div>`;
}

function sknView() {
  const s = SH('inv', 'SKENER'); if (!s.v.length) return '<div class="empty">List SKENER še ne obstaja – v tabeli zaženi »⚙️ Namesti / posodobi« in »📡 Zaženi skener«.</div>';
  const h = headerIdx(s, 'Analiziraj'), status = D(s, 3, 3), topN = num(s.v[8] && s.v[8][1]) || 10;
  const rows = []; if (h >= 0) for (let r = h + 1; r < s.v.length; r++) if (s.v[r][2]) rows.push(r);
  const fc = f => /padec|dno|pod/i.test(f) ? (/kljub/i.test(f) ? 'o' : 'r') : /skok|vrh|nad/i.test(f) ? 'g' : 'y';
  const chips = r => String(s.v[r][5] || '').split(' · ').filter(Boolean).map(f => chip(f, fc(f))).join(' ');
  const card = r => { const c = num(s.v[r][8]), L = [14, 15].map(k => s.links && s.links[r + ',' + k] ? `<div class="small" style="margin-top:4px">📰 <a href="${esc(s.links[r + ',' + k])}" target="_blank" rel="noopener">${esc(D(s, r, k))}</a></div>` : '').join('');
    return `<div class="card"><div class="row" style="border:0;padding:0"><div class="grow"><div class="ttl"><span class="tiny mut">${esc(s.v[r][1])}.</span> <b>${esc(s.v[r][2])}</b> <span class="small mut">${esc(s.v[r][3])}</span></div>
      <div class="tiny mut">${esc(s.v[r][4])}</div></div><div class="r"><b>${esc(D(s, r, 6))}</b> <span class="tiny mut">${esc(s.v[r][7])}</span><div class="small ${sgn(c)}">${esc(D(s, r, 8))}</div></div></div>
      <div style="margin:8px 0 4px">${chips(r)}</div><div class="tiny mut">promet ${esc(D(s, r, 9)) || '—'} · od vrha ${esc(D(s, r, 10)) || '—'} · nad 200 dni: ${esc(s.v[r][11]) || '—'}</div>
      ${s.v[r][13] ? `<div class="para">${esc(s.v[r][13])}</div>` : ''}${L}</div>`; };
  const rest = rows.slice(topN), lim = st.ui.sknAll ? rest.length : 30;
  return `<div class="alert">${esc(status)}</div>${rows.slice(0, topN).map(card).join('') || '<div class="empty">Danes ni nenavadnosti.</div>'}
    ${rest.length ? `<div class="card" style="padding:4px 12px"><h3 style="margin-top:10px">Ostale zastavice (${rest.length})</h3>${rest.slice(0, lim).map(r => { const c = num(s.v[r][8]);
      return `<div class="row"><div class="grow"><div class="ttl"><b>${esc(s.v[r][2])}</b> <span class="small mut">${esc(s.v[r][3])}</span></div><div style="margin-top:3px">${chips(r)}</div></div>
        <div class="r"><div class="small ${sgn(c)}">${esc(D(s, r, 8))}</div><div class="tiny mut">${esc(D(s, r, 9))}</div></div></div>`; }).join('')}
      ${rest.length > lim ? '<button class="more" id="sknmore">Pokaži vse</button>' : ''}</div>` : ''}
    <p class="tiny mut c">Zastavice kažejo nenavadnosti – niso priporočilo za nakup. Analizo papirja sprožiš s kljukico na listu SKENER.</p>`;
}
function deadlines() {
  const t = new Date(), y = t.getFullYear(), wd = d => { while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return d; };
  let dl = wd(new Date(y, 1, 28)); if (dl < new Date(y, t.getMonth(), t.getDate())) dl = wd(new Date(y + 1, 1, 28));
  const f = d => d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
  const days = d => Math.ceil((d - new Date(y, t.getMonth(), t.getDate())) / 86400000), ly = dl.getFullYear() - 1;
  return [['Doh-KDVP (prodaje ' + ly + ')', f(dl), 'Napoved dobička iz kapitala – eDavki', days(dl)], ['Doh-Div (dividende ' + ly + ')', f(dl), 'Če si prejel dividende pri tujem brokerju', days(dl)],
    ['Doh-Obr (obresti ' + ly + ')', f(dl), 'Obresti pri tujih ponudnikih', days(dl)]];
}
const INV_BIND = {
  pregled() { $app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { st.ui.invChart = b.dataset.c; render(); }); },
  poz() {
    $app.querySelectorAll('[data-t]').forEach(b => { if (b.closest('.nav')) return; b.onclick = () => { st.ui.invPos = b.dataset.t; render(); window.scrollTo(0, 0); }; });
    const pb = document.getElementById('pback'); if (pb) pb.onclick = () => { st.ui.invPos = null; render(); };
  },
  gib() {
    $app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { st.ui.invGib = b.dataset.s; render(); });
    const draw = () => {
      const seg = st.ui.invGib || 'tr', q = (st.ui.invQ || '').toLowerCase();
      const T = seg === 'tr' ? tableOf('TRANSAKCIJE', 'Datum') : tableOf('DENAR', 'Datum');
      const L = T.rows.filter(r => !q || T.s.v[r].join(' ').toLowerCase().includes(q)).reverse();
      document.getElementById('gl').innerHTML = `<div class="card" style="padding:4px 12px">${L.map(r => seg === 'tr'
        ? `<div class="row"><div class="grow"><div class="ttl"><b>${esc(cv(T, r, 'Ticker'))}</b> ${chip(cv(T, r, 'Tip'), cv(T, r, 'Tip') === 'NAKUP' ? 'g' : cv(T, r, 'Tip') === 'PRODAJA' ? 'r' : '')} <span class="small mut">${esc(cv(T, r, 'Ime'))}</span></div>
            <div class="tiny mut">${esc(dfmt(cv(T, r, 'Datum')))} · ${esc(cv(T, r, 'Broker / platforma'))} · ${esc(cd(T, r, 'Količina'))} × ${esc(cd(T, r, 'Cena / enoto (v valuti)'))} ${esc(cv(T, r, 'Valuta'))}${num(cv(T, r, 'Provizija (EUR)')) ? ' · prov. ' + esc(cd(T, r, 'Provizija (EUR)')) : ''}</div></div><b class="nowrap">${esc(cd(T, r, 'Skupaj EUR (s provizijo)'))}</b></div>`
        : `<div class="row"><div class="grow"><div class="ttl">${chip(cv(T, r, 'Vrsta'), /POLOG|DIVIDENDA|OBRESTI/.test(cv(T, r, 'Vrsta')) ? 'g' : /STROŠEK|IZPLA/.test(cv(T, r, 'Vrsta')) ? 'r' : '')} ${esc(cv(T, r, 'Broker / platforma'))} ${cv(T, r, 'Ticker (dividenda)') ? '<b>' + esc(cv(T, r, 'Ticker (dividenda)')) + '</b>' : ''}</div>
            <div class="tiny mut">${esc(dfmt(cv(T, r, 'Datum')))}${cv(T, r, 'Opis') ? ' · ' + esc(cv(T, r, 'Opis')) : ''}</div></div><b class="nowrap">${esc(cd(T, r, 'Znesek EUR'))}</b></div>`).join('') || '<div class="empty">Ni zapisov.</div>'}</div>`;
    };
    const iq = document.getElementById('iq'); iq.oninput = () => { st.ui.invQ = iq.value; draw(); };
    draw();
  },
  davki() { },
  trg() {
    $app.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { st.ui.trgView = b.dataset.v; render(); });
    const sm = document.getElementById('sknmore'); if (sm) sm.onclick = () => { st.ui.sknAll = true; render(); };
    $app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { st.ui.trgSeg = b.dataset.g; render(); });
    const s = SH('inv', 'TRG');
    $app.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { const d = document.getElementById('x' + b.dataset.x); d.innerHTML = d.innerHTML ? '' : `<div class="detail" style="display:block">${esc(D(s, +b.dataset.x, 5))}</div>`; });
    const T = tableOf('TRG', 'Na grafu');
    $app.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { const r = +b.dataset.w, d = document.getElementById('w' + r); if (d.innerHTML) { d.innerHTML = ''; return; }
      d.innerHTML = `<div class="detail">${['1 teden', '1 mesec', '3 mesece', 'Od začetka leta', '52-ted. vrh', '52-ted. dno', 'Trend (200 dni)', 'RSI 14', 'Ciljna cena', 'Padec za nakup (% od vrha)', 'ISIN']
        .filter(f => cd(T, r, f)).map(f => `<div><span>${esc(f)}</span><span>${esc(cd(T, r, f))}</span></div>`).join('')}${cd(T, r, 'Opomba / razlog za spremljanje') ? `<div style="display:block;color:#cfd8e6;padding-top:6px">${esc(cd(T, r, 'Opomba / razlog za spremljanje'))}</div>` : ''}</div>`; });
  },
  ana() { $app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { st.ui.anaSeg = b.dataset.a; render(); }); }
};

// ---------------------------------------------------------------- zaklepanje in zagon
document.addEventListener('visibilitychange', () => {
  if (document.hidden) st.hiddenAt = Date.now();
  else if (st.key && st.hiddenAt && Date.now() - st.hiddenAt > LOCK_MS) unlockScreen();
  else if (st.key && (st.view === 'fin' || st.view === 'inv')) refresh(st.view);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
if (!window.crypto || !crypto.subtle) $app.innerHTML = '<div class="setup"><h1>Ni podprto</h1><p>Aplikacijo odpri prek povezave https (GitHub Pages).</p></div>';
else if (localStorage.getItem(LS.cfg)) unlockScreen(); else setupScreen();
