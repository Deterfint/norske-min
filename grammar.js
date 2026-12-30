'use strict';
// Grammaire : les chapitres du Mac (grammar-data.js) et leurs exercices à trois niveaux.

const mixc = (a, b, t = .5) => `color-mix(in srgb, var(--c${a}) ${Math.round(100 * (1 - t))}%, var(--c${b}))`;
const GRAM_LOOK = {   // icône, couleur, seconde couleur (comme sur le Mac)
  'verb-place': ['🔀', 'var(--c2)', mixc(2, 0, .35)], prepositions: ['📍', 'var(--c0)', mixc(0, 1, .4)],
  pronouns: ['👥', mixc(2, 0), mixc(0, 1, .6)], 'place-adverbs': ['🏠', mixc(0, 2, .3), mixc(0, 1, .25)],
  tenses: ['⏳', mixc(1, 2), mixc(1, 0, .6)], confusables: ['🎭', mixc(2, 1, .25), mixc(2, 0, .6)], idioms: ['🦉', 'var(--c1)', mixc(1, 0, .4)],
};
const gramLook = l => GRAM_LOOK[l.id] || ['📖', 'var(--c2)', mixc(2, 0, .35)];
const ruleColor = i => ['var(--c2)', 'var(--c0)', 'var(--c1)', mixc(2, 1), mixc(0, 2), mixc(0, 1)][i % 6];
const GRAM_LEVELS = [
  { id: 'easy', title: 'Facile', sub: 'Choisis', color: 'var(--c0)' },
  { id: 'medium', title: 'Moyen', sub: 'Complète', color: 'var(--c1)' },
  { id: 'hard', title: 'Difficile', sub: 'Traduis', color: 'var(--c2)' },
];
const gramLevel = () => GRAM_LEVELS.find(l => l.id === PREFS.gramLevel) || GRAM_LEVELS[1];
// Même clé que sur le Mac : le niveau moyen garde l'identifiant seul.
const gramKey = (id, level) => level === 'medium' ? id : `${id}@${level}`;
const lessonOf = id => GRAMMAR.find(l => l.id === id);
const bare = s => s.replace(/\*\*/g, '');
const md = s => esc(s).replace(/« /g, '«\u00a0').replace(/ ([»:;?!])/g, '\u00a0$1').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
const ruleTitle = t => { const m = t.match(/^(\d+)\.\s*(.*)$/); return m ? [m[1], m[2]] : ['•', t]; };

function gramDone(l, rule = null, level = null) {
  return l.items.filter(e => (rule == null || e.r === rule) && (!level || e.v === level) && gramOK(e)).length;
}
// Chaque phrase appartient à un niveau (v) et à une des trois séries (n) de sa règle.
const SERIES = 3;
const gramOK = e => !!S.grammar[gramKey(e.id, e.v)]?.lastOK;
function gramSeries(l, rule, level, n) {
  const pool = l.items.filter(e => e.v === level && e.n === n);
  if (rule != null) return pool.filter(e => e.r === rule);
  const each = l.parts.length < 5 ? 3 : 2;   // tout le chapitre : quelques phrases par règle
  return l.parts.flatMap((_, i) => pool.filter(e => e.r === i).slice(0, each));
}
// La première série pas encore réussie ; si elles le sont toutes, la plus ancienne.
function nextSeries(l, rule, level) {
  const all = [...Array(SERIES).keys()].map(n => gramSeries(l, rule, level, n));
  const open = all.findIndex(q => !q.every(gramOK));
  if (open >= 0) return open;
  const last = all.map(q => Math.max(...q.map(e => Date.parse(S.grammar[gramKey(e.id, e.v)].last) || 0)));
  return last.indexOf(Math.min(...last));
}
// Le chapitre vu comme une liste, pour les sons hors ligne (mêmes sons que sur le Mac).
function gramVoices(l) {
  const texts = new Set([...l.parts.flatMap(p => p.ex.map(e => bare(e[0]))), ...l.items.map(e => e.s)]);
  return { id: l.id, items: [...texts].map(t => [t, false]) };
}

// ───────── Résultats (partagés avec le Mac : la réponse la plus récente l'emporte)
function recordGram(key, ok, amend) {
  const s = { seen: 0, correct: 0, ...S.grammar[key] };
  if (!amend) s.seen++;
  if (ok) s.correct++;
  s.lastOK = ok; s.last = new Date().toISOString();
  S.grammar[key] = s; saveState();
  OUT = OUT.filter(x => !(x.kind === 'grammar' && x.id === key));
  OUT.push({ kind: 'grammar', id: key, data: s });
  saveOut(); flushSoon();
}

// ───────── Pages
function grammarTile() {
  const done = GRAMMAR.reduce((a, l) => a + gramDone(l), 0), total = GRAMMAR.reduce((a, l) => a + l.items.length, 0);
  return `<button class="mode learn grammar" onclick="go({name:'grammar'})"><i>📖</i><div><b>Grammaire</b><br><span>${GRAMMAR.length} chapitres · ${done}/${total} phrases réussies</span></div></button>`;
}
function grammarView() {
  return `
    <div class="topbar"><button class="back" onclick="go({name:'home'})">‹ Accueil</button></div>
    <h1>Grammaire</h1>
    <div class="gr-list">${GRAMMAR.map(l => {
      const [icon, c] = gramLook(l), done = gramDone(l), n = l.items.length;
      return `<button class="card gr-item" style="--k:${c}" onclick="go({name:'lesson',id:'${l.id}'})">
        <span class="gr-icon">${icon}</span><span class="grow"><div class="name">${esc(l.title)} ${voiceItemsReady(gramVoices(l)) ? '<span class="seal" title="Sons Google disponibles">✓</span>' : ''}</div>
        <div class="muted small">${esc(l.sub)}</div>
        <div class="row"><div class="track grow"><i style="width:${100 * done / n}%"></i></div><span class="muted small">${done}/${n}</span></div></span></button>`;
    }).join('')}</div>`;
}
function lessonView(l) {
  const [icon, c, c2] = gramLook(l), done = gramDone(l), n = l.items.length, lv = gramLevel();
  const rules = l.parts.map((p, i) => {
    const [num, title] = ruleTitle(p.title), all = l.items.filter(e => e.r === i && e.v === lv.id).length, ok = gramDone(l, i, lv.id);
    return `<section class="card gr-rule" style="--k:${ruleColor(i)}">
      <div class="row gr-title"><span class="gr-num">${num}</span><h3 class="grow">${esc(title)}</h3><span class="muted small">${ok === all ? '⭐️' : ''} ${ok}/${all}</span></div>
      ${p.text.split(/\n\s*\n/).map(t => `<p>${md(t).replace(/\n/g, '<br>')}</p>`).join('')}
      ${p.pattern.length ? `<div class="gr-pattern">${p.pattern.map(b => `<span class="${/verbe/i.test(b) ? 'v' : ''}">${esc(b)}</span>`).join('<em>→</em>')}</div>` : ''}
      <div class="gr-ex">${p.ex.map(([no, fr]) => `<div class="row">${speakBtn(bare(no))}<div class="grow"><div class="no">${md(no)}</div><div class="muted small">${esc(fr)}</div></div></div>`).join('')}</div>
      <div class="gr-series"><span class="muted small">Séries</span>${[...Array(SERIES).keys()].map(n => { const ok = gramSeries(l, i, lv.id, n).every(gramOK);
        return `<button class="${ok ? 'on' : ''}" onclick="startGram('${l.id}',${i},${n})" aria-label="Série ${n + 1}${ok ? ', réussie' : ''}">${ok ? '✓' : n + 1}</button>`; }).join('')}
      <button class="gr-go" onclick="startGram('${l.id}',${i})">S'entraîner</button></div></section>`;
  }).join('');
  return `
    <div class="topbar"><button class="back" onclick="go({name:'grammar'})">‹ Grammaire</button></div>
    <div class="hero gr-hero" style="background:linear-gradient(135deg, ${c}, ${c2})"><div class="gr-big">${icon}</div>
      <div class="grow"><h1>${esc(l.title)}</h1><p>${esc(l.sub)}</p>
      <div class="row"><div class="track grow"><i style="width:${100 * done / n}%"></i></div><span class="small">${done}/${n}</span></div></div></div>
    <div class="gr-levels">${GRAM_LEVELS.map(v => `<button class="${v === lv ? 'on' : ''}" style="--k:${v.color}" onclick="PREFS.gramLevel='${v.id}';savePrefs();render()">
      <b>${v.title}</b><span>${v.sub}</span><small>${gramDone(l, null, v.id)}/${n / 3}</small></button>`).join('')}</div>
    <button class="big-btn" onclick="startGram('${l.id}',null)">S'entraîner sur tout le chapitre</button>
    ${rules}
    <h2>Sons hors ligne</h2>
    <div class="card row"><div class="grow small" id="vstat">…</div><button class="ghost" id="vbtn" onclick="getVoices('${l.id}')">Télécharger</button></div>`;
}

// ───────── Exercices
let gram = null;
const sentenceWith = (e, words) => [e.b, words.join(' '), e.a].filter(Boolean).join(' ').replace(/ ([,?.!])/g, '$1');
const up = s => s.charAt(0).toUpperCase() + s.slice(1);

const permutations = a => a.length < 2 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
// Phrases fausses du niveau facile : mauvais ordre, mauvais mot ou verbe déplacé.
function wrongSentences(e) {
  const out = new Set(), keep = s => { if (s.toLowerCase() !== e.s.toLowerCase()) out.add(s); };
  const add = words => {
    let s = sentenceWith(e, words);
    // Majuscule en début de phrase seulement, sinon l'ordre se devine.
    if (!e.b && words[0] !== e.w[0]) s = up(s).replace(' ' + e.w[0], () => ' ' + e.w[0].toLowerCase());
    keep(s);
  };
  // Avec des mots pièges, chacun remplace tout le trou ; sinon, on mélange l'ordre.
  if (e.d.length) e.d.forEach(d => add([d])); else permutations(e.w).forEach(add);
  if (out.size < 2 && !e.d.length) {
    const punct = /[.!?]$/.test(e.a) ? e.a.slice(-1) : '', core = punct ? e.a.slice(0, -1) : e.a;
    const gap = e.w.join(' '), moved = (...p) => keep(up(p.filter(Boolean).join(' ') + punct));
    if (!e.b) moved(core, gap[0].toLowerCase() + gap.slice(1));
    else if (core) moved(e.b, core, gap);
    else { const b = e.b.split(' '), x = b.pop(); moved(b.join(' '), gap, b.length ? x : x.toLowerCase()); }   // le trou passe devant le dernier mot
  }
  return [...out];
}

function startGram(id, rule, series, lv) {
  const l = lessonOf(id), level = GRAM_LEVELS.find(v => v.id === lv) || gramLevel(), n = series ?? nextSeries(l, rule, level.id);
  gram = { l, rule, level, series: n, queue: shuffle(gramSeries(l, rule, level.id, n)), i: 0, results: [], retried: new Set() };
  gram.first = gram.queue.length;   // réponses données du premier coup
  view = { name: 'gram' }; prepareGram(); render(); window.scrollTo(0, 0);
}
const gramItem = () => gram.queue[gram.i];
function prepareGram() {
  const g = gram, e = gramItem();
  Object.assign(g, { checked: null, picked: null, chosen: [], typed: '', result: null, giveUp: false });
  if (!e) return;
  if (g.level.id === 'easy') g.options = shuffle([e.s, ...shuffle(wrongSentences(e)).slice(0, 2)]);
  if (g.level.id === 'medium') do { g.tiles = shuffle([...e.w, ...e.d]); } while (g.tiles.length > 1 && g.tiles.slice(0, e.w.length).join('|') === e.w.join('|'));
}
function closeGram() {
  if (gram.prog) { if (!gram.errors) return leaveProgram(); errorSteps = []; stopVoice(); gram = null; go({ name: 'program' }); return sync(true); }
  const id = gram.l.id; stopVoice(); gram = null; go({ name: 'lesson', id }); sync(true); }
function finishGram(ok) {
  const g = gram, e = gramItem(), again = g.retried.has(e.id);
  g.checked = ok; g.results.push(ok);
  g.face = face(g.giveUp ? 'thinking' : ok ? 'happy' : again ? 'sad' : 'oops');
  g.excl = g.giveUp ? 'Hmm… la oss tenke sammen.' : pick(ok ? LINES.happy : LINES.oops);
  countActivity(g, '');
  recordGram(gramKey(e.id, g.level.id), ok);
  g.willRetry = !ok && !again;
  if (g.willRetry) { g.retried.add(e.id); g.queue.push(e); }
  renderGram();
  $('.gr-next').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function pickGram(i) { if (gram.checked == null) { gram.picked = gram.options[i]; finishGram(gram.picked === gramItem().s); } }
function tapTile(i) {
  const g = gram; if (g.checked != null) return;
  const at = g.chosen.indexOf(i);
  if (at >= 0) g.chosen.splice(at, 1); else if (g.chosen.length < gramItem().w.length) g.chosen.push(i);
  renderGram();
}
function checkTiles() {
  const g = gram, e = gramItem(); if (g.checked != null || g.chosen.length < e.w.length) return;
  finishGram(g.chosen.map(i => g.tiles[i].toLowerCase()).join('|') === e.w.map(w => w.toLowerCase()).join('|'));
}
function checkTyped(giveUp) {
  const g = gram; if (g.checked != null) return;
  g.typed = $('#answer').value;
  if (!giveUp && !g.typed.trim()) return;
  g.giveUp = !!giveUp; g.result = giveUp ? 'wrong' : check(g.typed, gramItem().s, true);
  finishGram(g.result !== 'wrong');
}
// « J'avais juste » : une autre traduction correcte.
function amendGram() {
  const g = gram, e = gramItem();
  g.results[g.results.length - 1] = true;
  recordGram(gramKey(e.id, g.level.id), true, true);
  if (g.willRetry) { g.queue.splice(g.queue.lastIndexOf(e), 1); g.retried.delete(e.id); }
  nextGram();
}
function nextGram() { stopVoice(); gram.i++; prepareGram(); renderGram(); window.scrollTo(0, 0); }
function typeChar(c) {
  const f = $('#answer'), a = f.selectionStart, b = f.selectionEnd;
  f.setRangeText(c, a, b, 'end'); f.focus();
}

function renderGram() {
  const g = gram, e = gramItem(), n = Math.max(g.queue.length, 1);
  if (g.prog && !e) progSeries(g);
  const bar = Array.from({ length: n }, (_, i) => `<i style="${i < g.results.length ? `background:var(--${g.results[i] ? 'green' : 'red'})` : ''}"></i>`).join('');
  $('#app').innerHTML = `<div class="session gr-session" style="--k:${g.level.color}">
    ${g.prog ? progHead('closeGram()', e ? g.i / n : 0, g.errors) : `<div class="row"><button class="close" onclick="closeGram()" aria-label="Fermer">✕</button><div class="bar">${bar}</div><span class="muted small">${Math.min(g.i + 1, n)}/${n}</span></div>`}
    ${g.series == null || g.prog && !e ? '' : `<div class="muted small gr-where">${g.prog ? esc(g.l.title) + ' · ' : ''}${g.level.title} · série ${g.series + 1}/${SERIES}</div>`}
    ${e ? gramQuestion(g, e) : g.errors ? errorDone() : g.prog ? stepDone(`${g.results.filter(Boolean).length} av ${g.results.length} riktige.`) : gramSummary(g)}</div>`;
  if (e && g.level.id === 'hard' && g.checked == null) setTimeout(() => { const f = $('#answer'); if (f) f.focus(); }, 50);
}
function gramQuestion(g, e) {
  const lv = g.level.id, done = g.checked != null;
  const ask = lv === 'easy' ? 'Quelle phrase est correcte ?' : lv === 'hard' ? 'Traduis la phrase en norvégien.' : e.d.length ? 'Choisis le bon mot pour compléter.' : 'Remets les mots dans le bon ordre.';
  let h = `<div class="gr-ask">${ask}</div>`;
  if (lv === 'medium') {
    const words = s => s.split(' ').filter(Boolean).map(w => `<span>${esc(w)}</span>`).join('');
    const slots = e.w.map((w, k) => {
      const t = g.tiles[g.chosen[k]], bad = done && !g.checked && (t || '').toLowerCase() !== w.toLowerCase();
      return `<button class="gr-slot ${done ? (bad ? 'near' : 'good') : ''}" ${done || !t ? 'disabled' : `onclick="tapTile(${g.chosen[k]})"`}>${esc(done && !g.checked ? w : t || '')}</button>`;
    }).join('');
    h += `<div class="card gr-gap"><div class="gr-flow">${words(e.b)}${slots}${words(e.a)}</div>${done ? '' : `<div class="muted">${esc(e.fr)}</div>`}</div>`;
    if (!done) h += `<div class="gr-tiles">${g.tiles.map((t, i) => `<button ${g.chosen.includes(i) ? 'class="used"' : ''} onclick="tapTile(${i})">${esc(t)}</button>`).join('')}</div>
      <div class="actions"><button class="primary" ${g.chosen.length < e.w.length ? 'disabled' : ''} onclick="checkTiles()">Vérifier</button></div>`;
  } else {
    h += `<div class="card prompt gr-fr"><div class="lang">Français</div><div>${esc(e.fr)}</div></div>`;
    if (lv === 'easy') h += `<div class="options">${g.options.map((o, i) => `<button class="opt ${!done ? '' : o === e.s ? 'good' : o === g.picked ? 'bad' : ''}" ${done ? 'disabled' : ''} onclick="pickGram(${i})">${esc(o)}</button>`).join('')}</div>`;
    else {
      const cls = !done ? '' : g.checked ? (g.result === 'exact' ? 'good' : 'near') : 'bad';
      h += `<input id="answer" class="field gr-field ${cls}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Ta traduction…" value="${esc(g.typed)}" ${done ? 'disabled' : ''}
        onkeydown="if(event.key==='Enter'){event.preventDefault();checkTyped()}">`;
      if (!done) h += `<div class="gr-chars">${['æ', 'ø', 'å'].map(c => `<button onpointerdown="event.preventDefault()" onclick="typeChar('${c}')">${c}</button>`).join('')}</div>
        <div class="actions"><button class="secondary" onclick="checkTyped(true)">Je ne sais pas</button><button class="primary" onclick="checkTyped()">Vérifier</button></div>`;
    }
  }
  return done ? h + gramFeedback(g, e) : h;
}
function gramFeedback(g, e) {
  const lv = g.level.id, said = lv === 'medium' ? g.chosen.map(i => g.tiles[i]).join(' ') : '';
  const line = g.checked ? (lv === 'hard' && NOTE[g.result] ? `<span class="note">${NOTE[g.result]}</span><br>` : '')
    : said ? `<span class="muted small">Du skrev: « ${esc(said)} »</span><br>` : '';
  return `<div class="bubble"><img src="${g.face}" alt=""><div class="txt"><b>${esc(g.excl)}</b>${line}<strong>${esc(e.s)}</strong> ${speakBtn(e.s)}
      ${g.willRetry ? '<br><span class="muted small">Denne setningen kommer igjen på slutten.</span>' : ''}</div></div>
    <div class="card gr-why" style="--k:${ruleColor(e.r)}">${lv === 'medium' ? `<div class="muted small">${esc(e.fr)}</div>` : ''}<div>${md(e.why)}</div><div class="muted small">${esc(g.l.parts[e.r].title)}</div></div>
    <div class="actions gr-next">${lv === 'hard' && !g.checked && !g.giveUp ? '<button class="secondary" onclick="amendGram()">J\'avais juste</button>' : ''}<button class="primary" onclick="nextGram()">Continuer</button></div>`;
}
function gramSummary(g) {
  const n = g.results.length, ok = g.results.filter(Boolean).length, rate = n ? Math.round(100 * ok / n) : 0;
  const next = ((g.series ?? -1) + 1) % SERIES;
  const [mood, title] = rate >= 80 ? ['cool', 'Fantastisk! En ekte vikinghøvding!'] : rate >= 50 ? ['happy', 'Bra jobba!'] : ['sad', 'Skal vi øve litt til?'];
  return `<div class="summary"><img src="${face(mood)}" alt=""><h1>${title}</h1>
    <p>${ok} av ${n} riktige (${rate} %).${rate >= 80 && g.level.id !== 'hard' && !next ? '<br><b>Klar for neste nivå? 💪</b>' : ''}</p>
    <p class="muted small">${gramDone(g.l, null, g.level.id)}/${g.l.items.length / 3} phrases réussies au niveau ${g.level.title.toLowerCase()}.</p>
    <div class="actions"><button class="secondary" onclick="closeGram()">Terminer</button><button class="primary" onclick="startGram('${g.l.id}',${g.rule},${next},'${g.level.id}')">${next ? `Nouvelle série (${next + 1}/${SERIES})` : 'Revoir la série 1'}</button></div></div>`;
}
