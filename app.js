'use strict';
// Norske min – version iPhone (web app). Les listes viennent du Mac ; la progression va dans les deux sens.

const CFG = window.NORSKE_CONFIG;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NO = 'no', FR = 'fr';

// ───────── Clé de synchro (dans le lien #k=… ; on la garde dans l'adresse pour l'écran d'accueil)
function readKey() {
  const m = location.hash.match(/k=([A-Za-z0-9]+)/);
  if (m) { localStorage.setItem('nm.key', m[1]); return m[1]; }
  return localStorage.getItem('nm.key') || '';
}
let KEY = readKey();

// ───────── État local
const empty = () => ({ decks: [], prog: {}, meta: {}, events: [], voices: [], learn: {}, grammar: {}, synced: null });
let S = Object.assign(empty(), JSON.parse(localStorage.getItem('nm.state') || '{}'));
let OUT = JSON.parse(localStorage.getItem('nm.outbox') || '[]');
let PREFS = Object.assign({ dir: 'toTarget' }, JSON.parse(localStorage.getItem('nm.prefs') || '{}'));
let voiceSet = new Set(S.voices);
const saveState = () => localStorage.setItem('nm.state', JSON.stringify(S));
const saveOut = () => localStorage.setItem('nm.outbox', JSON.stringify(OUT));
const savePrefs = () => localStorage.setItem('nm.prefs', JSON.stringify(PREFS));

// ───────── Serveur
const H = () => ({ apikey: CFG.key, 'x-norske': KEY, 'Content-Type': 'application/json' });
async function api(q, o = {}) {
  const r = await fetch(CFG.url + '/rest/v1/norske' + q, { ...o, headers: { ...H(), ...(o.headers || {}) } });
  if (!r.ok) throw new Error('erreur ' + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
// Le serveur limite chaque réponse à 1000 lignes : on lit page par page jusqu'à la fin.
async function apiAll(q) {
  const out = [];
  for (;;) {
    const rows = await api(q + '&order=kind,id&limit=1000&offset=' + out.length);
    if (!rows || !rows.length) return out;
    out.push(...rows);
  }
}
let syncing = false, syncMsg = '';
async function flush() {
  if (!OUT.length) return;
  const batch = OUT.slice();
  const now = new Date().toISOString();
  const ups = batch.filter(x => !x.del), dels = batch.filter(x => x.del);
  if (ups.length) await api('?on_conflict=owner,kind,id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(ups.map(x => ({ owner: KEY, kind: x.kind, id: x.id, data: x.data, updated_at: now })))
  });
  for (const x of dels) await api(`?kind=eq.${x.kind}&id=eq.${encodeURIComponent(x.id)}`, { method: 'DELETE' });
  OUT = OUT.filter(x => !batch.includes(x));
  saveOut();
}
async function sync(quiet) {
  if (!KEY || syncing) return;
  syncing = true;
  try {
    await flush();
    const rows = await apiAll('?select=kind,id,data&kind=neq.voice');
    const voices = await apiAll('?select=id&kind=eq.voice');
    const n = empty();
    for (const r of rows) {
      if (r.kind === 'deck') n.decks.push({ id: r.id, ...r.data });
      else if (r.kind === 'card') n.prog[r.id] = r.data;
      else if (r.kind === 'meta') n.meta = r.data;
      else if (r.kind === 'event') n.events.push(r.data);
      else if (r.kind === 'learn') n.learn[r.id] = r.data;
      else if (r.kind === 'grammar') n.grammar[r.id] = r.data;
    }
    n.decks.sort((a, b) => a.order - b.order);
    // Réponses pas encore envoyées : elles restent prioritaires.
    for (const x of OUT) {
      if (x.kind === 'card') n.prog[x.id] = x.data;
      if (x.kind === 'grammar') n.grammar[x.id] = x.data;
      if (x.kind === 'learn') { if (x.del) delete n.learn[x.id]; else n.learn[x.id] = x.data; }
    }
    n.voices = voices.map(v => v.id);
    n.synced = new Date().toISOString();
    S = n; voiceSet = new Set(S.voices); saveState();
    syncMsg = '';
  } catch (e) {
    syncMsg = navigator.onLine ? 'Synchro impossible (' + e.message + ')' : 'Hors ligne – les réponses seront envoyées plus tard';
  }
  syncing = false;
  if (!quiet || (!session && !learn && !game && !gram)) render();
}
let flushTimer;
function flushSoon() { clearTimeout(flushTimer); flushTimer = setTimeout(() => flush().catch(() => {}), 2500); }

// ───────── Répétition espacée (comme sur le Mac)
const INTERVALS = [0, 1, 2, 4, 7, 15, 30, 60], MAXBOX = 7, DAY = 86400000;
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sameDay = (a, b) => dayKey(a) === dayKey(b);
const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const prog = id => S.prog[id] || { box: 0, due: null, reviews: 0, correct: 0, lapses: 0, last: null };
const isDue = (p, now = Date.now()) => !p.due || new Date(p.due).getTime() <= now;

function applyGrade(g, p0, force) {
  const p = { ...p0 }, now = new Date();
  const canRaise = !p.last || !sameDay(new Date(p.last), now) || isDue(p0);
  const raise = force || canRaise;
  p.last = now.toISOString();
  if ((g === 3 || g === 4) && !raise) return p;
  let due;
  if (g === 1) { p.box = 0; p.lapses++; due = new Date(+now + 60000); }
  else if (g === 2) { p.box = Math.max(1, p.box); due = new Date(+now + INTERVALS[p.box] * DAY * 0.6); }
  else if (g === 3) { p.box = Math.min(MAXBOX, p.box + 1); due = new Date(+now + INTERVALS[p.box] * DAY); }
  else { p.box = Math.min(MAXBOX, p.box + 2); due = new Date(+now + INTERVALS[p.box] * DAY * 1.3); }
  if (g !== 1 && due - now >= DAY * 0.5) due = startOfDay(due);
  p.due = due.toISOString();
  return p;
}
function record(card, deckId, g, amend) {
  let p = applyGrade(g, prog(card.id), amend);
  if (!amend) p.reviews++; else p.lapses = Math.max(0, p.lapses - 1);
  if (g > 1) p.correct++;
  p.deck = deckId;
  S.prog[card.id] = p; saveState();
  OUT = OUT.filter(x => !(x.kind === 'card' && x.id === card.id));
  OUT.push({ kind: 'card', id: card.id, data: p });
  const ev = { deck: deckId, day: dayKey(), reviewed: amend ? 0 : 1, correct: g > 1 ? 1 : 0 };
  OUT.push({ kind: 'event', id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(), data: ev });
  saveOut(); flushSoon();
}
function todayDone() {
  const t = dayKey();
  const base = S.meta.day === t ? (S.meta.done || 0) : 0;
  const ev = [...S.events, ...OUT.filter(x => x.kind === 'event').map(x => x.data)];
  return base + ev.filter(e => e.day === t).reduce((a, e) => a + e.reviewed, 0);
}

// ───────── Vérification des réponses (comme sur le Mac)
function variants(exp) {
  const parts = []; let cur = '', depth = 0;
  for (const ch of exp) {
    if ('[({'.includes(ch)) depth++;
    if ('])}'.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && ',/;'.includes(ch)) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const p = parts.map(s => s.trim()).filter(Boolean);
  const out = p.length <= 1 ? [exp] : [...p, exp];
  for (const v of [...out]) if (v.includes('(')) { const s = v.replace(/\s*\([^)]*\)/g, '').trim(); if (s) out.push(s); }
  return out;
}
const clean = s => s.replace(/’/g, "'").replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean).join(' ');
const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/aa/g, 'a').replace(/oe/g, 'o');
const ARTICLES = ['en ', 'ei ', 'et ', 'å ', 'le ', 'la ', 'les ', "l'", 'un ', 'une ', 'des '];
const stripArticle = s => { for (const a of ARTICLES) if (s.toLowerCase().startsWith(a)) return s.slice(a.length); return s; };
function lev(a, b) {
  a = [...a]; b = [...b];
  if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const RANK = { exact: 4, accents: 3, article: 2, typo: 1, wrong: 0 };
function check(input, expected, whole) {
  const given = clean(input);
  if (!given) return 'wrong';
  let best = 'wrong';
  for (const v of (whole ? [expected] : variants(expected))) {
    const e = clean(v); let r;
    // Dictée d'une phrase : les majuscules ne s'entendent pas, elles ne comptent pas.
    if (given === e || (whole && given.toLowerCase() === e.toLowerCase())) r = 'exact';
    else if (fold(given) === fold(e)) r = 'accents';
    else if (fold(given) === fold(stripArticle(e)) || fold(stripArticle(given)) === fold(stripArticle(e))) r = 'article';
    else if ([...e].length >= 5 && lev(fold(given), fold(e)) <= (whole && [...e].length >= 25 ? 2 : 1)) r = 'typo';
    else r = 'wrong';
    if (RANK[r] > RANK[best]) best = r;
  }
  return best;
}
const GRADE_OF = { exact: 3, accents: 2, article: 2, typo: 2, wrong: 1 };
const NOTE = { accents: 'Nesten! Pass på æ, ø, å og store bokstaver.', article: 'Nesten! Husk artikkelen.', typo: 'Nesten! Bare en liten skrivefeil.' };

// ───────── Compagnon
const LINES = {
  happy: ['Ja! Bra jobba!', 'Perfekt, kriger!', 'Odin er stolt av deg!', 'Skål! Det er riktig!', 'Supert! Du seiler som en ekte viking!', 'Helt riktig!', 'Knallbra!'],
  oops: ['Uff da!', 'Oi oi oi…', 'Ved øksa mi… nesten!', 'Nesten! Ikke langt unna.', 'Til og med Tor tar feil av og til!', 'Hopp! Vi prøver igjen?'],
};
const EXPR = { happy: ['rire', 'amoureux', 'gourmand', 'cool'], oops: ['surpris', 'choque'], tip: ['neutre', 'coquin'], cool: ['cool'], sleepy: ['dort'], sad: ['pleure'], love: ['amoureux'], thinking: ['reflechit'], neutral: ['neutre'] };
const pick = a => a[Math.floor(Math.random() * a.length)];
// Un compagnon différent chaque jour, chacun son tour.
const CREW = ['leif', 'astrid', 'bjorn', 'sigrid'];
function prefix() { const d = new Date(); return CREW[Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY) % CREW.length]; }
const face = mood => `img/${prefix()}-${pick(EXPR[mood] || EXPR.neutral)}.png`;

// ───────── Couleurs (palette choisie sur le Mac)
const THEMES = {
  lofoten: ['#B3261E', '#D99A2B', '#2B5D8A'], eighties: ['#FF2E97', '#00D4FF', '#8B3DFF'], arcade: ['#FFC400', '#E6007E', '#00C853'],
  memphis: ['#00A6A6', '#FFB703', '#FF5D8F'], vapor: ['#FF71CE', '#2DE2A6', '#A66CFF'], hygge: ['#C8553D', '#E0A526', '#6B7F3A'],
};
function applyTheme() {
  const t = THEMES[S.meta.theme] || THEMES.lofoten;
  t.forEach((c, i) => document.documentElement.style.setProperty('--c' + i, c));
}

// ───────── Voix : sons Google préparés sur le Mac, sinon voix norvégienne de l'iPhone
// Un vrai lecteur <audio> : contrairement à Web Audio, il s'entend même en mode silence.
if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch (e) {}
const player = new Audio();
player.setAttribute('playsinline', '');
const SILENCE = (() => {   // 50 ms de silence (WAV 8 bits, 8 kHz)
  const n = 400, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), w = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...b));
})();
async function vkey(text, slow) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode((slow ? 1 : 0) + '|' + text));
  return [...new Uint8Array(d).slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const b64ToBytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
async function voiceBytes(k) {
  const cache = await caches.open('nm-voices');
  const hit = await cache.match('voix/' + k);
  if (hit) return hit.arrayBuffer();
  const rows = await api('?select=data&kind=eq.voice&id=eq.' + k);
  if (!rows || !rows.length) return null;
  const bytes = b64ToBytes(rows[0].data.a);
  await cache.put('voix/' + k, new Response(bytes, { headers: { 'Content-Type': 'audio/mpeg' } }));
  return bytes.buffer;
}
let current, soundURL;
// Le son ne part que d'un toucher sur le haut-parleur, jamais tout seul.
// Plusieurs textes (le mot puis sa phrase d'exemple) sont lus à la suite.
async function say(text, slow = false) {
  const list = [].concat(text).filter(t => t && t.trim());
  if (!list.length) return;
  stopVoice();
  const token = current = {};
  // Lancé pendant le toucher : iOS autorise ensuite ce lecteur à jouer le son, une fois chargé.
  player.src = SILENCE; player.play().catch(() => {});
  const sounds = list.map(t => voiceSound(t, slow));   // tous chargés d'avance : pas d'attente entre les deux
  for (let i = 0; i < list.length; i++) {
    const { buf, rate } = await sounds[i];
    if (i) await new Promise(r => setTimeout(r, 450));
    if (token !== current) return;
    if (!buf) { player.pause(); await appleSay(list[i], slow); }
    else {
      if (soundURL) URL.revokeObjectURL(soundURL);
      player.src = soundURL = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
      player.playbackRate = rate;
      const end = new Promise(r => { player.onended = player.onerror = r; });
      try { await player.play(); }
      catch (e) { if (token === current) toast('Son bloqué : touche encore le haut-parleur'); return; }
      await end;
    }
    if (token !== current) return;
  }
}
// Une goutte qui tombe (WAV 16 bits, 22 kHz) : le « plouf » à la place du mot manquant, comme sur le Mac.
const SPLASH = (() => {
  const hz = 22050, n = Math.round(hz * .55), b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer), w = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, hz, true); v.setUint32(28, hz * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  let phase = 0, foam = 0;
  for (let i = 0; i < n; i++) {
    const t = i / hz;
    phase += 2 * Math.PI * (260 + 620 * Math.min(1, t / .16)) / hz;
    foam += .22 * (Math.random() * 2 - 1 - foam);
    v.setInt16(44 + i * 2, 32767 * Math.min(1, t / .008) * (.45 * Math.sin(phase) * Math.exp(-t * 13) + .5 * foam * Math.exp(-t * 8)), true);
  }
  let s = ''; b.forEach(x => { s += String.fromCharCode(x); });
  return 'data:audio/wav;base64,' + btoa(s);
})();
// Fossen : le début de la phrase, le plouf, la fin. Voix de l'iPhone : le son Google donnerait la réponse.
async function sayGap(before, after, slow) {
  stopVoice();
  const token = current = {};
  player.src = SILENCE; player.play().catch(() => {});
  if (before) await appleSay(before, slow);
  if (token !== current) return;
  player.src = SPLASH; player.playbackRate = 1;
  const end = new Promise(r => { player.onended = player.onerror = r; });
  try { await player.play(); await end; } catch (e) { /* la phrase continue sans le plouf */ }
  if (token === current && after) await appleSay(after, slow);
}
// Le son Google d'un texte ; sans lui (pas préparé, ou hors ligne et pas téléchargé), voix de l'iPhone.
async function voiceSound(text, slow) {
  let rate = 1;
  try {
    let k = await vkey(text, slow);
    if (!voiceSet.has(k) && slow) { k = await vkey(text, false); rate = 0.8; }
    if (voiceSet.has(k)) return { buf: await voiceBytes(k), rate };
  } catch (e) { /* voix de l'iPhone */ }
  return { buf: null, rate };
}
function appleSay(text, slow) {
  return new Promise(res => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'nb-NO'; u.rate = slow ? 0.6 : 0.9;
    const v = speechSynthesis.getVoices().find(v => /^(nb|no|nn)/i.test(v.lang));
    if (v) u.voice = v;
    u.onend = res; u.onerror = res;
    speechSynthesis.speak(u);
  });
}
function stopVoice() { current = null; player.pause(); speechSynthesis.cancel(); }
// extras : la phrase d'exemple lente (dictée), téléchargée mais pas exigée pour le badge ✓.
const voiceItems = (deck, extras = true) => {
  if (deck.items) return deck.items;   // chapitre de grammaire
  const out = [];
  for (const c of deck.cards) { out.push([c.no, false], [c.no, true]); if (c.ex) out.push([c.ex, false]); if (c.ex && extras) out.push([c.ex, true]); }
  return out;
};
async function cachedCount(deck) {
  const cache = await caches.open('nm-voices');
  const keys = new Set((await cache.keys()).map(r => r.url.split('/').pop()));
  let have = 0, avail = 0;
  for (const [t, s] of voiceItems(deck)) { const k = await vkey(t, s); if (voiceSet.has(k)) { avail++; if (keys.has(k)) have++; } }
  return { have, avail };
}
async function downloadVoices(deck, onStep) {
  const cache = await caches.open('nm-voices');
  const keys = new Set((await cache.keys()).map(r => r.url.split('/').pop()));
  const todo = [];
  for (const [t, s] of voiceItems(deck)) { const k = await vkey(t, s); if (voiceSet.has(k) && !keys.has(k) && !todo.includes(k)) todo.push(k); }
  let done = 0;
  for (let i = 0; i < todo.length; i += 30) {
    const ids = todo.slice(i, i + 30);
    const rows = await api('?select=id,data&kind=eq.voice&id=in.(' + ids.join(',') + ')');
    for (const r of rows) await cache.put('voix/' + r.id, new Response(b64ToBytes(r.data.a), { headers: { 'Content-Type': 'audio/mpeg' } }));
    done += ids.length; onStep(done, todo.length);
  }
  return todo.length;
}

// ───────── Interface
let view = { name: 'home' }, session = null;
function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600);
}
function go(v) { stopVoice(); view = v; render(); window.scrollTo(0, 0); }
function render() {
  applyTheme();
  const app = $('#app');
  if (!KEY) return app.innerHTML = setupView();
  if (view.name === 'session' && session) return renderSession();
  if (view.name === 'learn' && learn) return renderLearn();
  if (view.name === 'game' && game) return renderGame();
  if (view.name === 'gram' && gram) return renderGram();
  if (view.name === 'grammar') return app.innerHTML = grammarView();
  if (view.name === 'lesson') { const l = lessonOf(view.id); if (l) return app.innerHTML = lessonView(l), afterDeck(gramVoices(l)); }
  if (view.name === 'vocab') return app.innerHTML = vocabView();
  if (view.name === 'games') return app.innerHTML = gamesView();
  if (view.name === 'deck') { const d = S.decks.find(d => d.id === view.id); if (d) return app.innerHTML = deckView(d), afterDeck(d); }
  app.innerHTML = homeView();
}

function setupView() {
  return `<div class="setup">
    <img src="img/leif-neutre.png" alt="">
    <h1>Norske min</h1>
    <p class="muted">Pour relier cet iPhone à ton Mac : dans l'app Mac, ouvre <b>Réglages › Sur iPhone › Relier un iPhone</b> et scanne le code avec l'appareil photo.</p>
    <p class="muted small">Ou colle ici le lien copié depuis le Mac :</p>
    <input id="link" placeholder="https://…#k=…" autocapitalize="off" autocorrect="off">
    <button class="big-btn" onclick="useLink()">Relier</button>
  </div>`;
}
function useLink() {
  const v = $('#link').value.trim(), m = v.match(/k=([A-Za-z0-9]+)/) || v.match(/^([A-Za-z0-9]{20,})$/);
  if (!m) return toast('Lien non reconnu');
  KEY = m[1]; localStorage.setItem('nm.key', KEY);
  history.replaceState(null, '', location.pathname + '#k=' + KEY);
  render(); sync();
}

function ringSVG(done, goal) {
  const r = 29, c = 2 * Math.PI * r, f = Math.min(1, goal ? done / goal : 0), size = done > 999 ? 19 : done > 99 ? 24 : 30;
  return `<svg class="ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="5"/>
    ${f > 0 ? `<circle cx="32" cy="32" r="${r}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 32 32)"/>` : ''}
    <text x="32" y="${32 + size * .36}" text-anchor="middle" fill="#fff" font-size="${size}" font-weight="800">${done}</text></svg>`;
}
const dueCount = d => d.cards.filter(c => isDue(prog(c.id))).length;
const greeting = () => { const h = new Date().getHours(); return h < 10 ? 'God morgen!' : h < 18 ? 'Hei!' : 'God kveld!'; };
/** La série vient d'augmenter : le reflet passe une seule fois. S'il est coupé par un nouvel affichage, il reprend où il en était. */
let streakAt = 0;
function streakShine() {
  const n = S.meta.streak || 0, seen = localStorage.getItem('nm.streakSeen');
  if (!document.hidden && String(n) !== seen) {
    if (seen !== null && n > +seen) streakAt = Date.now();
    localStorage.setItem('nm.streakSeen', n);
  }
  const t = Date.now() - streakAt;
  return t < 3600 ? ` up" style="--t:-${t}ms` : '';
}
function homeView() {
  const done = todayDone(), goal = S.meta.goal || 20, due = S.decks.reduce((a, d) => a + dueCount(d), 0);
  const mood = done >= goal ? 'cool' : done > 0 ? 'happy' : 'tip';
  const msg = !S.decks.length ? 'Ingen lister ennå. Slå på synkronisering på Macen.'
    : done >= goal ? 'Dagens mål er nådd. Hjelmen av!'
    : due ? `${due} ord venter på deg.` : 'Alt er repetert. Bra jobba!';
  const deckBtn = d => {
    const n = dueCount(d);
    return `<button class="card deck" onclick="go({name:'deck',id:'${d.id}'})">
      <span class="emoji">${esc(d.emoji) || '📘'}</span>
      <span class="grow"><div class="name">${esc(d.name)} ${seal(d)}</div>
      <div class="muted small">${d.cards.length} mots</div></span>
      ${n ? `<span class="badge">${n}</span>` : ''}<span class="chev">›</span></button>`;
  };
  // Une liste avec ses chiffres : les 3 dernières travaillées, puis les 3 au taux de réussite le plus bas.
  const recentBtn = ({ d, st }) => {
    const n = dueCount(d);
    return `<button class="card recent" onclick="go({name:'deck',id:'${d.id}'})">
      <div class="deck-top"><span class="emoji">${esc(d.emoji) || '📘'}</span><span class="grow name">${esc(d.name)} ${seal(d)}</span>
        ${n ? `<span class="badge">${n}</span>` : ''}<span class="chev">›</span></div>
      ${deckGauges(st, d.cards.length)}</button>`;
  };
  const worked = S.decks.map(d => ({ d, st: deckStats(d) })).filter(x => x.st.last);
  const recent = [...worked].sort((a, b) => b.st.last - a.st.last).slice(0, 3);
  // Avec moins de 10 réponses, un taux ne veut pas dire grand-chose : la liste n'est pas classée.
  const weak = worked.map(x => ({ ...x, a: x.d.cards.reduce(([ok, n], c) => { const p = prog(c.id); return [ok + (p.correct || 0), n + (p.reviews || 0)]; }, [0, 0]) }))
    .filter(x => x.a[1] >= 10 && x.a[0] < x.a[1]).sort((x, y) => x.a[0] / x.a[1] - y.a[0] / y.a[1]).slice(0, 3);
  const shown = new Set([...recent, ...weak].map(x => x.d.id)), rest = S.decks.filter(d => !shown.has(d.id));
  const all = showAll || !recent.length;
  // Les autres, rangées dans leurs dossiers (comme sur le Mac) : un dossier repliable par nom.
  const folders = [...new Set(rest.map(d => d.folder || '').filter(Boolean))];
  const open = JSON.parse(localStorage.getItem('nm.openFolders') || '[]');
  const decks = !all ? '' : rest.filter(d => !d.folder).map(deckBtn).join('') + folders.map(f => {
    const list = rest.filter(d => d.folder === f), n = list.reduce((a, d) => a + dueCount(d), 0);
    return `<details class="folder" ${open.includes(f) ? 'open' : ''} ontoggle="toggleFolder(${esc(JSON.stringify(f))}, this.open)">
      <summary class="card deck"><span class="emoji">📁</span><span class="grow"><div class="name">${esc(f)}</div>
      <div class="muted small">${list.length} liste${list.length > 1 ? 's' : ''}</div></span>${n ? `<span class="badge">${n}</span>` : ''}<span class="chev">›</span></summary>
      <div class="folder-body">${list.map(deckBtn).join('')}</div></details>`;
  }).join('');
  const waiting = OUT.filter(x => x.kind === 'event' && x.data.reviewed).length, acts = todayActs(), rate = rateOf(S.decks.flatMap(d => d.cards));
  return `
    <div class="hero">
      <img src="${face(mood)}" alt="">
      <div class="grow"><h1>${greeting()}</h1><p>${esc(msg)}</p></div>
      ${ringSVG(done, goal)}
    </div>
    <div class="stats">
      <div class="card stat${streakShine()}"><b>${S.meta.streak || 0}<small>J</small></b><span>série</span></div>
      <div class="card stat gauge"><i style="--f:${rate}%"></i><div><b>${rate}<small>%</small></b><span>réussite</span></div></div>
      <div class="card stat"><b>${acts}</b><span>activité${acts > 1 ? 's' : ''}</span></div>
      ${trendTile()}
    </div>
    ${resumeTile()}
    <div class="home-games">${S.decks.length ? vocabTile(due) + gamesTile('') : ''}${grammarTile()}</div>
    ${recent.length ? `<h2>Dernières listes travaillées</h2>${recent.map(recentBtn).join('')}` : ''}
    ${weak.length ? `<h2>Listes à renforcer</h2>${weak.map(recentBtn).join('')}` : ''}
    ${recent.length && rest.length ? `<button class="ghost see-all" onclick="showAll=!showAll;render()">${all ? 'Voir moins' : `Voir tout (${rest.length} autres listes)`}</button>` : ''}
    ${all ? `<h2>${recent.length ? 'Autres listes' : 'Mes listes'}</h2>${decks || '<p class="muted">Aucune liste pour l\'instant.</p>'}` : ''}
    <div class="foot">${syncing ? 'Synchronisation…' : esc(syncMsg) || (S.synced ? 'Synchronisé ' + new Date(S.synced).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' }) : '')}
      ${waiting ? `<br>${waiting} réponse(s) en attente d'envoi` : ''}
      <br><button onclick="sync()">Synchroniser</button></div>`;
}
let showAll = false;
// Tendance (même calcul que sur le Mac) : les 7 derniers jours comparés aux 7 précédents, sur les mots, les listes et la réussite.
function dayFigures() {      // jour → { words, correct, decks } ; l'historique vient du Mac, plus les réponses qu'il n'a pas encore lues
  const out = {};
  for (const [k, [words, correct, decks]] of Object.entries(S.meta.days || {})) out[k] = { words, correct, decks: new Set(decks) };
  for (const e of [...S.events, ...OUT.filter(x => x.kind === 'event').map(x => x.data)]) {
    const d = out[e.day] = out[e.day] || { words: 0, correct: 0, decks: new Set() };
    d.words += e.reviewed; d.correct += e.correct; if (e.deck && e.reviewed) d.decks.add(e.deck);
  }
  return out;
}
function trend() {
  const all = dayFigures(), week = from => {
    const t = { words: 0, correct: 0, decks: new Set() };
    for (let i = from; i < from + 7; i++) {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i);
      const x = all[dayKey(d)]; if (x) { t.words += x.words; t.correct += x.correct; x.decks.forEach(k => t.decks.add(k)); }
    }
    return t;
  };
  const a = week(7), b = week(0); if (!a.words) return null;
  const sense = (d, limit) => d >= limit ? 1 : d <= -limit ? -1 : 0, pct = t => Math.round(100 * Math.min(1, t.correct / t.words));
  return Math.sign(sense((b.words - a.words) / a.words * 100, 5) + sense(b.decks.size - a.decks.size, 1) + (b.words && !isNaN(a.correct + b.correct) ? sense(pct(b) - pct(a), 2) : 0));
}
function trendTile() {
  const t = trend(), look = t == null ? ['var(--muted)', 'Encore trop tôt pour comparer', 0] : t > 0 ? ['var(--c2)', 'En hausse', -45] : t < 0 ? ['var(--c0)', 'En baisse', 45] : ['var(--c1)', 'Stable', 0];
  return `<div class="card stat trend" role="img" aria-label="Tendance : ${look[1]}"><svg viewBox="0 0 32 32" style="color:${look[0]}"><circle cx="16" cy="16" r="16" fill="currentColor"/>
    <path transform="rotate(${look[2]} 16 16)" d="${t == null ? 'M10 16h.01M16 16h.01M22 16h.01' : 'M8.5 16h15M17.5 10l6 6-6 6'}"/></svg><span>tendance</span></div>`;
}
// Jauges d'une liste : 5 fois dans la journée = pleine ; tous les mots vus dans la journée = pleine ; 100 % de réussite = pleine.
const FULL_TIMES = 5;
const rateColor = r => r >= 80 ? 'var(--green)' : r >= 60 ? 'var(--yellow)' : 'var(--orange)';
function deckGauges(st, total) {
  const g = [
    { f: Math.min(1, st.times / FULL_TIMES), v: `${st.times}×`, l: 'aujourd\'hui', c: 'var(--c1)' },
    { f: total ? st.words / total : 0, v: `${st.words}/${total}`, l: 'mots du jour', c: 'var(--c2)' },
    { f: st.rate / 100, v: `${st.rate} %`, l: 'réussite', c: rateColor(st.rate) }];
  const C = 2 * Math.PI * 27;
  return `<div class="g-rings">${g.map(x => `<span><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" class="bg"/>${x.f ? `<circle cx="32" cy="32" r="27" stroke="${x.c}" stroke-dasharray="${C * x.f} ${C}" transform="rotate(-90 32 32)"/>` : ''}<text x="32" y="${x.v.length > 3 ? 36.5 : 37.5}" font-size="${x.v.length > 5 ? 12 : x.v.length > 3 ? 13.5 : 16}">${x.v}</text></svg>${x.l}</span>`).join('')}</div>`;
}
const seal = d => d.cards.length && voiceItemsReady(d) ? '<span class="seal" title="Sons Google disponibles">✓</span>' : '';
const rateOf = cards => { const [ok, n] = cards.reduce(([a, b], c) => { const p = prog(c.id); return [a + p.correct, b + p.reviews]; }, [0, 0]); return n ? Math.round(100 * Math.min(ok, n) / n) : 0; };
// Activités (séance, jeu, exercice de grammaire) : le total vient du Mac, plus celles qu'il n'a pas encore lues.
const newActs = () => [...S.events, ...OUT.filter(x => x.kind === 'event').map(x => x.data)].filter(e => e.act);
const todayActs = () => (S.meta.day === dayKey() ? S.meta.acts || 0 : 0) + newActs().filter(e => e.day === dayKey()).length;
function deckStats(d) {
  // Mots et séances : ceux d'aujourd'hui seulement ; la réussite compte depuis le début.
  const t = dayKey(), seen = d.cards.map(c => prog(c.id)).filter(p => p.reviews);
  const words = seen.filter(p => p.last && dayKey(new Date(p.last)) === t).length;
  const mac = S.meta.day === t ? (S.meta.timesToday || {})[d.id] || 0 : 0;
  return { last: Math.max(0, ...seen.map(p => +new Date(p.last || 0))), words, rate: rateOf(d.cards),
    times: Math.max(words ? 1 : 0, mac + newActs().filter(e => e.deck === d.id && e.day === t).length) };
}
// Compte l'activité en cours, à la première réponse seulement.
function countActivity(a, deckId) {
  if (a.counted) return;
  a.counted = true;
  OUT.push({ kind: 'event', id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(), data: { deck: deckId || '', day: dayKey(), reviewed: 0, correct: 0, act: 1 } });
  saveOut(); flushSoon();
}

// ───────── Vocabulaire : les mots à réviser, toutes listes confondues
function vocabTile(due) {
  return `<button class="mode learn" onclick="go({name:'vocab'})"><i>📚</i>
    <div><b>Vocabulaire</b><br><span>${due ? `${due} mots à réviser` : 'Tout est révisé'}</span></div></button>`;
}
const DIRS = [['toTarget', 'FR → NO'], ['toNative', 'NO → FR'], ['mixed', 'Mélangé']];
const modeTiles = id => MODES.map(m => `<button class="mode" style="background:${m.color}" onclick="start(${id ? `'${id}'` : 'null'},'${m.id}')">
      <i>${m.icon}</i><div><b>${m.title}</b><br><span>${m.sub}</span></div></button>`).join('');
const dirSeg = () => `<div class="seg">${DIRS.map(([k, l]) => `<button class="${PREFS.dir === k ? 'on' : ''}" onclick="PREFS.dir='${k}';savePrefs();render()">${l}</button>`).join('')}</div>`;
function vocabView() {
  const due = S.decks.reduce((a, d) => a + dueCount(d), 0);
  return `
    <div class="topbar"><button class="back" onclick="go({name:'home'})">‹ Accueil</button></div>
    <h1>Vocabulaire</h1>
    <p class="muted small">Toutes les listes · ${due} mots à réviser · séries de 20 mots</p>
    <div class="modes">${learnTile('all')}${modeTiles('')}</div>
    ${dirSeg()}`;
}
function toggleFolder(f, isOpen) {
  const open = new Set(JSON.parse(localStorage.getItem('nm.openFolders') || '[]'));
  isOpen ? open.add(f) : open.delete(f);
  localStorage.setItem('nm.openFolders', JSON.stringify([...open]));
}
const readyCache = {};
function voiceItemsReady(d) {
  if (!voiceSet.size) return false;
  const k = d.id + ':' + voiceSet.size;
  if (k in readyCache) return readyCache[k];
  readyCache[k] = false;
  Promise.all(voiceItems(d, false).map(([t, s]) => vkey(t, s))).then(keys => {
    readyCache[k] = keys.every(x => voiceSet.has(x));
    if (readyCache[k] && (view.name === 'home' || view.name === 'grammar')) render();
  });
  return false;
}

const MODES = [
  { id: 'choice', title: 'QCM', sub: '4 propositions', icon: '☑️', color: 'color-mix(in srgb, var(--c2) 60%, var(--c0))' },
  { id: 'cards', title: 'Cartes', sub: 'Retourne et évalue-toi', icon: '🃏', color: 'var(--c2)' },
  { id: 'typing', title: 'Écrire', sub: 'Tape la traduction', icon: '⌨️', color: 'var(--c1)' },
  { id: 'listening', title: 'Dictée', sub: 'Écoute et écris', icon: '👂', color: 'color-mix(in srgb, var(--c0) 50%, var(--c1))' },
];
function deckView(d) {
  const due = dueCount(d), mastered = d.cards.filter(c => prog(c.id).box >= 5).length;
  const words = d.cards.map(c => {
    const p = prog(c.id), filled = p.reviews ? Math.max(0, Math.min(4, p.box >= 5 ? 4 : p.box)) : 0;
    return `<div class="w">${speakBtn(c.no)}
      <div class="grow"><div class="no">${esc(c.no)}</div><div class="muted small">${esc(c.fr)}</div></div>
      <div class="dots ${p.box >= 5 ? 'm' : ''}">${[0, 1, 2, 3].map(i => `<i class="${i < filled ? 'on' : ''}"></i>`).join('')}</div></div>`;
  }).join('');
  return `
    <div class="topbar"><button class="back" onclick="go({name:'home'})">‹ Listes</button></div>
    <h1>${esc(d.emoji)} ${esc(d.name)}</h1>
    <p class="muted small">${d.cards.length} mots · ${mastered} maîtrisés · ${due} à réviser</p>
    <div class="modes">${learnTile(d.id)}${modeTiles(d.id)}${gamesTile(d.id)}</div>
    ${dirSeg()}
    <h2>Sons hors ligne</h2>
    <div class="card row"><div class="grow small" id="vstat">…</div><button class="ghost" id="vbtn" onclick="getVoices('${d.id}')">Télécharger</button></div>
    <h2>Mots</h2>
    <div class="card words">${words}</div>`;
}
async function afterDeck(d) {
  const el = $('#vstat'); if (!el) return;
  if (!voiceSet.size) { el.textContent = 'Aucun son Google sur le serveur. Sur le Mac : « Préparer les voix ».'; $('#vbtn').style.display = 'none'; return; }
  const { have, avail } = await cachedCount(d), total = voiceItems(d).length;
  el.innerHTML = `${have} / ${avail} sons sur cet iPhone` + (avail < total ? `<br><span class="muted">${total - avail} pas encore préparé${total - avail > 1 ? 's' : ''} sur le Mac (voix de l'iPhone à la place)</span>` : '');
  if (have >= avail) $('#vbtn').style.display = 'none';
}
async function getVoices(id) {
  const d = S.decks.find(d => d.id === id) || gramVoices(lessonOf(id)), btn = $('#vbtn');
  btn.disabled = true;
  try {
    const n = await downloadVoices(d, (a, b) => { btn.textContent = `${a}/${b}`; });
    toast(n ? `${n} sons gardés sur l'iPhone` : 'Tous les sons sont déjà là');
  } catch (e) { toast('Téléchargement interrompu'); }
  render();
}

// ───────── Séance
function start(deckId, mode) {
  const decks = deckId ? S.decks.filter(d => d.id === deckId) : S.decks;
  let picked = decks.flatMap(d => d.cards.filter(c => isDue(prog(c.id))).map(c => ({ d, c })))
    .sort((a, b) => new Date(prog(a.c.id).due || 0) - new Date(prog(b.c.id).due || 0));
  if (!picked.length) picked = decks.flatMap(d => d.cards.map(c => ({ d, c })))
    .sort((a, b) => (prog(a.c.id).box - prog(b.c.id).box) || (new Date(prog(a.c.id).due || 0) - new Date(prog(b.c.id).due || 0)));
  picked = picked.slice(0, 20).sort(() => Math.random() - .5);
  if (!picked.length) return toast('Aucun mot dans cette liste');
  const items = picked.map(({ d, c }) => ({ deck: d.id, card: c,
    rev: mode === 'listening' ? true : PREFS.dir === 'toNative' ? true : PREFS.dir === 'mixed' ? Math.random() < .5 : false }));
  const pool = { [NO]: S.decks.flatMap(d => d.cards.map(c => c.no)), [FR]: S.decks.flatMap(d => d.cards.map(c => c.fr)) };
  session = { deckId, mode, queue: items, i: 0, grades: [], retried: new Set(), correct: 0, inARow: 0, mood: null, excl: '', state: {} };
  view = { name: 'session' };
  prepare();
  render();
}
const item = () => session.queue[session.i];
const promptOf = it => it.rev ? it.card.no : it.card.fr;
const answerOf = it => it.rev ? it.card.fr : it.card.no;
const promptLang = it => it.rev ? NO : FR;
const answerLang = it => it.rev ? FR : NO;
// Dictée : la phrase d'exemple quand il y en a une, sinon le mot.
const dictation = it => (it.card.ex || '').trim() || it.card.no;
const dictSentence = it => session.mode === 'listening' && !!(it.card.ex || '').trim();
function prepare() {
  session.state = {};
  const it = item(); if (!it) return;
  if (session.mode === 'choice') {
    const ans = answerOf(it), pool = [...new Set(session.pool || [])];
    const all = [...new Set((answerLang(it) === NO ? S.decks.flatMap(d => d.cards.map(c => c.no)) : S.decks.flatMap(d => d.cards.map(c => c.fr))))].filter(x => x !== ans);
    session.state.options = [...all.sort(() => Math.random() - .5).slice(0, 3), ans].sort(() => Math.random() - .5);
  }
}
function grade(g) {
  const it = item();
  const second = g === 1 && session.retried.has(it.card.id);
  session.grades.push(g);
  if (g > 1) { session.correct++; session.inARow++; } else session.inARow = 0;
  react(g, second);
  countActivity(session, session.deckId);
  record(it.card, it.deck, g, false);
  if (g === 1 && !session.retried.has(it.card.id)) { session.retried.add(it.card.id); session.queue.push({ ...it }); }
}
function react(g, second) {
  if (g === 1) { session.mood = second ? 'sad' : 'oops'; session.excl = second ? 'Oi oi oi… dette ordet igjen!' : pick(LINES.oops); }
  else if (g === 2) { session.mood = 'thinking'; session.excl = 'Ikke så lett, hva?'; }
  else if (session.inARow > 0 && session.inARow % 5 === 0) { session.mood = 'cool'; session.excl = `${session.inARow} på rad! Imponerende!`; }
  else { session.mood = g === 4 ? 'love' : 'happy'; session.excl = pick(LINES.happy); }
  session.face = face(session.mood);
}
function next() { stopVoice(); session.i++; prepare(); renderSession(); window.scrollTo(0, 0); }
function closeSession() { const id = session.deckId; stopVoice(); session = null; go(id ? { name: 'deck', id } : { name: 'vocab' }); sync(true); }
const GCOL = { 1: 'var(--red)', 2: 'var(--orange)', 3: 'var(--yellow)', 4: 'var(--green)' };
// Cartes : on se note sur 4 niveaux. Ailleurs, une réponse juste est verte.
const barColor = g => GCOL[g === 3 && session.mode !== 'cards' ? 4 : g];
function renderSession() {
  const s = session, it = item(), n = Math.max(s.queue.length, s.grades.length, 1);
  keepSession();
  const bar = Array.from({ length: n }, (_, i) => `<i style="${i < s.grades.length ? 'background:' + barColor(s.grades[i]) : ''}"></i>`).join('');
  const head = `<div class="row"><button class="close" onclick="closeSession()">✕</button><div class="bar">${bar}</div>
    <span class="muted small">${Math.min(s.i + 1, s.queue.length)}/${s.queue.length}</span></div>`;
  const reaction = s.mood && s.mode === 'cards' ? `<div class="reaction"><img src="${s.face}" alt=""><b>${esc(s.excl)}</b></div>` : '<div class="reaction"></div>';
  $('#app').innerHTML = `<div class="session">${head}${it ? reaction + body(it) : summary()}</div>`;
  const f = $('#answer'); if (f && !s.state.result) setTimeout(() => f.focus(), 50);
}
const SPK = '<svg class="spk-ic" viewBox="0 0 24 24" aria-hidden="true"><path class="b" d="M4 9.5v5h3.4L12 18.5v-13L7.4 9.5z"/><path class="o" d="M15.3 9.2a4 4 0 0 1 0 5.6M17.9 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>';
// Tortue plate : écouter lentement (même dessin que TurtleShape sur le Mac).
const TURTLE = '<svg class="spk-ic" viewBox="0 0 24 24" aria-hidden="true"><mask id="ecailles"><path fill="#fff" stroke="none" d="M0 0h24v24H0z"/><path stroke="#000" stroke-width=".9" stroke-linecap="butt" d="M8.2 11.4h4.2M8.2 11.4 6 7.6M12.4 11.4l2.2-3.8M8.2 11.4 7 16M12.4 11.4l1.2 4.6"/></mask><g fill="currentColor" stroke="none"><path mask="url(#ecailles)" d="M2.8 15.2C2.8 9.8 6 6 10.3 6s7.5 3.8 7.5 9.2z"/><ellipse cx="20.7" cy="11.2" rx="2.5" ry="2.2"/></g><path stroke-width="2" d="M4 17.1H16.6C19.4 17.1 20.2 15.4 20.2 12.4"/><path stroke-width="3" d="M6.4 17.8 5.8 18.8M14 17.8l.6 1"/></svg>';
// text : un texte, ou plusieurs lus à la suite (le mot et sa phrase d'exemple).
function speakBtn(text) { return `<button class="spk" aria-label="Écouter" onclick="event.stopPropagation();say(${esc(JSON.stringify(text))})">${SPK}</button>`; }
// Un seul haut-parleur par carte : il lit le mot, puis la phrase d'exemple une fois qu'elle est affichée.
function promptCard(it, withAnswer) {
  const p = promptOf(it), pl = promptLang(it), ex = withAnswer ? it.card.ex : '';
  let h = `<div class="card prompt"><div class="lang">${pl === NO ? 'Norvégien' : 'Français'}</div>
    <div class="word">${esc(p)} ${pl === NO ? speakBtn([p, ex]) : ''}</div>`;
  if (withAnswer) {
    h += `<div class="answer">${esc(answerOf(it))} ${answerLang(it) === NO ? speakBtn([answerOf(it), ex]) : ''}</div>`;
    if (it.card.ex) h += `<div class="ex">${esc(it.card.ex)}</div>${it.card.exFr ? `<div class="exfr">${esc(it.card.exFr)}</div>` : ''}`;
  }
  return h + '</div>';
}
function body(it) {
  const s = session, st = s.state;
  if (s.mode === 'cards') {
    if (!st.revealed) return promptCard(it, false) + `<div class="actions"><button class="primary" onclick="reveal()">Voir la réponse</button></div>`;
    return promptCard(it, true) + `<div class="grades">
      <button style="background:var(--red)" onclick="gradeCard(1)">À revoir</button>
      <button style="background:var(--orange)" onclick="gradeCard(2)">Difficile</button>
      <button style="background:var(--yellow)" onclick="gradeCard(3)">Bien</button>
      <button style="background:var(--green)" onclick="gradeCard(4)">Facile</button></div>`;
  }
  if (s.mode === 'choice') {
    const ans = answerOf(it);
    const opts = st.options.map((o, i) => {
      const cls = st.chosen == null ? '' : o === ans ? 'good' : o === st.chosen ? 'bad' : '';
      return `<button class="opt ${cls}" ${st.chosen != null ? 'disabled' : ''} onclick="choose(${i})">${esc(o)}</button>`;
    }).join('');
    return promptCard(it, false) + `<div class="options">${opts}</div>` + (st.chosen != null ? feedback(it, st.chosen === ans, ans) + cont() : '');
  }
  // Écrire / dictée
  const listening = s.mode === 'listening', expected = listening ? dictation(it) : answerOf(it), sentence = dictSentence(it);
  const top = listening
    ? `<div class="card prompt"><div class="listen"><button aria-label="Écouter" onclick="say(${esc(JSON.stringify(expected))})">${SPK}</button><button class="slow" aria-label="Écouter lentement" onclick="say(${esc(JSON.stringify(expected))}, true)">${TURTLE}</button></div>
       <div class="muted">${sentence ? 'Écris la phrase que tu entends' : 'Écris ce que tu entends'}</div>${st.result ? `<div class="answer${sentence ? ' sentence' : ''}">${esc(expected)}</div>${sentence ? `${it.card.exFr ? `<div class="exfr">${esc(it.card.exFr)}</div>` : ''}<div class="exfr"><b>${esc(it.card.no)}</b> · ${esc(it.card.fr)}</div>` : `<div class="exfr">${esc(it.card.fr)}</div>`}` : ''}</div>`
    : promptCard(it, false);
  const cls = !st.result ? '' : st.result === 'exact' ? 'good' : st.result === 'wrong' ? 'bad' : 'near';
  let h = top + `<input id="answer" class="field ${cls}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      placeholder="${listening ? 'Ce que tu entends…' : 'Ta réponse…'}" value="${esc(st.typed || '')}" ${st.result ? 'disabled' : ''}
      onkeydown="if(event.key==='Enter'){event.preventDefault();submitTyped()}">`;
  if (!st.result) return h + `<div class="actions"><button class="secondary" onclick="submitTyped(true)">Je ne sais pas</button><button class="primary" onclick="submitTyped()">Vérifier</button></div>`;
  const ok = st.result !== 'wrong';
  h += feedback(it, ok, expected, NOTE[st.result]);
  if (!ok && !st.giveUp) h += `<div class="actions"><button class="secondary" onclick="amend()">J'avais juste</button><button class="primary" onclick="next()">Continuer</button></div>`;
  else h += cont();
  return h;
}
const cont = () => `<div class="actions"><button class="primary" onclick="next()">Continuer</button></div>`;
function feedback(it, ok, expected, note) {
  const s = session;
  const spk = s.mode !== 'listening' && answerLang(it) === NO ? ' ' + speakBtn(expected) : '';
  const lines = ok ? `« ${esc(expected)} »${spk} – det er riktig.`
    : `Husk: « ${esc(promptOf(it))} » → « ${esc(expected)} »${spk}.<br><span class="muted small">${s.retried.has(it.card.id) && s.queue.slice(s.i + 1).some(x => x.card.id === it.card.id) ? 'Dette ordet kommer igjen på slutten.' : 'Vi ser det igjen snart.'}</span>`;
  return `<div class="bubble"><img src="${s.face}" alt=""><div class="txt"><b>${esc(s.excl)}</b>${note ? `<span class="note">${esc(note)}</span><br>` : ''}${lines}</div></div>`;
}
function reveal() {
  session.state.revealed = true; renderSession();
}
function gradeCard(g) { grade(g); next(); }
function choose(i) {
  const it = item(), st = session.state, o = st.options[i], ok = o === answerOf(it);
  st.chosen = o; grade(ok ? 3 : 1); renderSession();
}
function submitTyped(giveUp) {
  const it = item(), st = session.state, f = $('#answer');
  st.typed = f ? f.value : '';
  if (!giveUp && !st.typed.trim()) return;
  const expected = session.mode === 'listening' ? dictation(it) : answerOf(it);
  st.giveUp = !!giveUp;
  st.result = giveUp ? 'wrong' : check(st.typed, expected, dictSentence(it));
  grade(GRADE_OF[st.result]);
  renderSession();
}
function amend() {
  const it = item(), s = session;
  s.correct++; s.grades[s.grades.length - 1] = 3;
  record(it.card, it.deck, 3, true);
  const last = s.queue.map(x => x.card.id).lastIndexOf(it.card.id);
  if (last > s.i) { s.queue.splice(last, 1); s.retried.delete(it.card.id); }
  next();
}
function summary() {
  const s = session, n = s.grades.length, rate = n ? Math.round(100 * s.correct / n) : 0;
  const [mood, title] = n === 0 ? ['sleepy', 'Zzz… ingenting å repetere!'] : rate >= 90 ? ['cool', 'Fantastisk! En ekte vikinghøvding!'] : rate >= 60 ? ['happy', 'Bra jobba!'] : ['sad', 'Skal vi øve litt til?'];
  sync(true);
  return `<div class="summary"><img src="${face(mood)}" alt=""><h1>${title}</h1>
    <p class="muted">${s.correct} av ${n} riktige (${rate} %).</p>
    <div class="actions"><button class="secondary" onclick="closeSession()">Terminer</button><button class="primary" onclick="start(session.deckId, session.mode)">Encore une série</button></div></div>`;
}

// ───────── Démarrage
render();
sync();
setInterval(() => { if (!session && !learn && !game && !gram) sync(); }, 120000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !session && !learn && !game && !gram) sync(); });
window.addEventListener('online', () => sync(true));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
