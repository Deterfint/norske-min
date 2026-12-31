'use strict';
// Les quatre jeux de l'app Mac, en plus simple : Langhuset (mots croisés), Langskipet (phrase en désordre),
// Runesteinen (mot ou phrase mystère), Fossen (mot manquant). Mêmes règles, mêmes niveaux, et les réponses comptent dans la progression.

let game = null;                 // { kind, ... } pendant une partie
const GKINDS = {
  crossword: { place: 'Langhuset', title: 'Mots croisés', color: 'var(--c1)', wish: ['Kom inn i varmen!', 'Her løser vi ord.'] },
  sentence: { place: 'Langskipet', title: 'Phrase en désordre', color: 'var(--c2)', wish: ['Skipet er klart!', 'Sett ordene i riktig rekkefølge.'] },
  mystery: { place: 'Runesteinen', title: 'Mot mystère', color: 'var(--c0)', wish: ['Runene skjuler et ord.', 'Trykk på meg for et hint.'] },
  gap: { place: 'Fossen', title: 'Mot manquant', color: 'color-mix(in srgb, var(--c2) 55%, #1d8f86)' },
};
const GLEVELS = {
  easy: { title: 'Facile', next: 'medium', lives: 7, first: true, cross: [8, 8, 8], words: [4, 4] },
  medium: { title: 'Moyen', next: 'hard', lives: 7, first: false, cross: [12, 11, 9], words: [5, 6] },
  hard: { title: 'Difficile', next: null, lives: 5, first: false, cross: [15, 12, 10], words: [7, 12] },   // [mots, lignes, colonnes]
};
// Fossen n'a pas de niveau facile.
const gLevels = kind => Object.keys(GLEVELS).filter(l => kind !== 'gap' || l !== 'easy');
const gLevel = kind => gLevels(kind).includes(PREFS.gLevel) ? PREFS.gLevel : 'medium';
const gDecks = () => { const d = S.decks.filter(d => d.id === PREFS.gDeck); return d.length ? d : S.decks; };
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

// ───────── Choix des mots et des phrases (comme sur le Mac)
const GALPHA = [...'abcdefghijklmnopqrstuvwxyzæøå'];
const gFold = c => { c = c.toLowerCase(); return 'æøå'.includes(c) ? c : c.normalize('NFD')[0]; };
const isRune = c => GALPHA.includes(gFold(c));
function gHash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return ((b & 0x1FFFFF) * 4294967296 + (a >>> 0)).toString(36);
}
/** Le mot norvégien seul, ou null pour une expression : « å si [sier, sa] » → « si ». */
function gWord(back) {
  let s = back.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').split(/[,/;]/).filter(Boolean)[0] || '';
  const trim = x => x.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '');
  s = trim(s.toLowerCase());
  for (const a of ['en ', 'ei ', 'et ', 'å ']) if (s.startsWith(a)) { s = s.slice(a.length).trim(); break; }
  return s && [...s].every(isRune) ? s : null;
}
function gRanked(decks) {
  const all = shuffle(decks.flatMap(d => d.cards.map(c => ({ d, c, p: prog(c.id) }))));
  const rank = x => !x.p.reviews ? 2 : isDue(x.p) ? 0 : 1;
  const g = [0, 1, 2].map(r => all.filter(x => rank(x) === r));
  g[1].sort((a, b) => a.p.box - b.p.box);
  return g.flat();
}
function gWords(decks, min, max) {
  const seen = new Set();
  return gRanked(decks).flatMap(({ d, c }) => {
    const w = gWord(c.no), n = w ? [...w].length : 0, fr = (c.fr || '').trim();
    if (!w || n < min || n > max || !fr || seen.has(w) || fr.toLowerCase().split(/[^\p{L}]+/u).includes(w)) return [];
    seen.add(w);
    const chap = d.folder ? parseInt(d.name.split(' ').pop(), 10) || 8 : 8;
    return [{ deck: d.id, card: c, word: w, clue: fr, hard: n + 1.5 * [...w].filter(x => 'æøå'.includes(x)).length + chap / 7 }];
  });
}
/** Le tiers facile, moyen ou difficile de la liste, dans l'ordre des révisions. */
function gPart(items, level, min) {
  const size = Math.max(min, Math.floor(items.length / 3));
  if (items.length <= size) return items;
  const order = items.map((x, i) => [i, x.hard]).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(x => x[0]);
  const from = level === 'easy' ? 0 : level === 'hard' ? items.length - size : Math.floor((items.length - size) / 2);
  const keep = new Set(order.slice(from, from + size));
  return items.filter((_, i) => keep.has(i));
}
function gAllSentences(decks) {
  const seen = new Set();
  return gRanked(decks).flatMap(({ d, c }) => {
    const s = (c.ex || '').trim(), end = s.match(/[.!?…]*$/)[0], core = s.slice(0, s.length - end.length);
    const words = core.split(/\s+/).filter(Boolean);
    if (!(c.exFr || '').trim() || /[.!?…«»"–:;]/.test(core) || words.length < 4 || words.length > 12 || seen.has(c.ex)) return [];
    seen.add(c.ex);
    return [{ deck: d.id, card: c, words, end, hard: words.length + words.join('').length / 100 }];
  });
}
function gSentences(decks, count, level) {
  const all = gAllSentences(decks);
  const [a, b] = GLEVELS[level].words, exact = all.filter(s => s.words.length >= a && s.words.length <= b);
  return (exact.length >= count * 2 ? exact : gPart(all, level, count * 2)).slice(0, count);
}
function gDefinition(card, word) {
  const fr = (card.fr || '').toLowerCase(), l = Object.hasOwn(GAME_DEFS, word) ? GAME_DEFS[word] : [];
  return (l.find(x => fr.includes(x[0])) || [])[1] || null;
}
/** La phrase d'exemple avec le mot remplacé par un trait, si on l'y reconnaît. */
function gMasked(sentence, word) {
  const w = [...word].map(gFold), need = Math.min(w.length, Math.max(3, w.length - 2));
  let found = false;
  const out = (sentence || '').split(' ').map(tok => {
    const t = [...tok].filter(c => /\p{L}/u.test(c)).map(gFold);
    let n = 0; while (n < t.length && n < w.length && t[n] === w[n]) n++;
    if (n < need || t.length > w.length + 4) return tok;
    found = true;
    return '______' + tok.match(/[^\p{L}]*$/u)[0];
  }).join(' ');
  return found ? out : null;
}

// ───────── Dessins de l'app Mac, sans le fjord
const GART = Object.fromEntries([['crossword', 'maison'], ['sentence', 'bateau'], ['mystery', 'pierre'], ['gap', 'foss']].map(([k, f]) => [k, `<img src="img/jeu-${f}.png" alt="">`]));

// ───────── Entrée des jeux
function openGames(deckId) { PREFS.gDeck = deckId || ''; savePrefs(); go({ name: 'games', deck: deckId || '' }); }
function gamesTile(deckId) {
  return `<button class="mode learn games" onclick="openGames('${deckId}')"><i>🎲</i>
    <div><b>Jeux</b><br><span>${deckId ? 'Joue avec les mots de cette liste' : 'Joue avec tes mots à réviser'}</span></div></button>`;
}
function gamesView() {
  const d = S.decks.find(d => d.id === PREFS.gDeck), back = view.deck && S.decks.some(d => d.id === view.deck);
  return `
    <div class="topbar"><button class="back" onclick="go(${back ? `{name:'deck',id:'${view.deck}'}` : `{name:'home'}`})">‹ ${back ? 'Liste' : 'Accueil'}</button></div>
    <h1>Jeux</h1>
    <p class="muted small">${d ? `Avec la liste « ${esc(d.name)} »` : 'Avec mes mots à réviser'}</p>
    <div class="bubble"><img src="${face('happy')}" alt=""><div class="txt"><b>Velkommen!</b>Hva vil du spille i dag?</div></div>
    <div class="g-hub">${Object.keys(GKINDS).map(k => `<button class="card g-place" style="--k:${GKINDS[k].color}" onclick="startGame('${k}')">
      <span class="g-art">${GART[k]}</span><span class="grow"><div class="name">${GKINDS[k].place}</div><div class="muted small">${k === 'mystery' ? 'Mot ou phrase mystère' : GKINDS[k].title}</div></span><span class="chev">›</span></button>`).join('')}</div>`;
}
function closeGame() { stopVoice(); game = null; go({ name: 'games', deck: view.deck }); sync(true); }

function startGame(kind) {
  const level = gLevel(kind), decks = gDecks(), L = GLEVELS[level], from = view.deck || '';
  stopVoice();
  const g = game = { kind, level, found: 0, panel: false, say: null };
  if (kind === 'crossword') {
    let words = gWords(decks, 2, 10);
    if (PREFS.gNorsk) { const d = words.filter(w => gDefinition(w.card, w.word)); if (d.length >= L.cross[0] * 2) words = d; }
    const a = crossArrange(gPart(words, level, L.cross[0] * 2), PREFS.gGrids || []);
    g.x = crossBuild(a.words, L.cross, a.age);
    if (g.x) { crossInit(g); PREFS.gGrids = [g.x.entries.map(e => e.w.word), ...(PREFS.gGrids || [])].slice(0, GRIDS); savePrefs(); } else g.empty = true;
  } else if (kind === 'sentence') {
    g.items = gSentences(decks, 6, level); g.i = 0; g.empty = !g.items.length;
    if (!g.empty) sentDeal(g);
  } else if (kind === 'gap') {
    gapStart(g, decks);
  } else {
    g.items = PREFS.gPhrase ? gSentences(decks, 6, level).map(mystFromSentence) : [];
    g.phrase = g.items.length > 0;
    if (!g.phrase) g.items = gPart(gWords(decks, 3, 12), level, 12).slice(0, 8).map(w => ({ deck: w.deck, card: w.card, text: w.word, clue: w.clue }));
    g.i = 0; g.empty = !g.items.length;
    if (!g.empty) mystDeal(g);
  }
  greet();
  view = { name: 'game', deck: from };
  render(); window.scrollTo(0, 0);
}
function gSay(mood, title, text = '') { game.say = { face: face(mood), title, text }; }
function greet() {
  if (game.kind === 'gap') gapGreet();
  else if (game.kind === 'mystery' && game.phrase) gSay('tip', 'Runene skjuler en setning.', 'Trenger du hjelp? Trykk på meg!');
  else gSay('happy', ...GKINDS[game.kind].wish);
}
const gOops = () => pick(['Uff da!', 'Oi oi oi…', 'Nesten!']);

// ───────── Cadre commun : en-tête, réglages, compagnon
function renderGame() {
  const g = game, K = GKINDS[g.kind];
  if (!g.empty && (g.kind === 'crossword' ? crossDone() : g.i >= g.items.length)) badgeGame(g);
  const n = g.empty ? '' : g.kind === 'crossword' ? `${g.done.size}/${g.x.entries.length}` : g.i < g.items.length ? `${g.i + 1}/${g.items.length}` : '';
  const main = g.empty ? gEmpty() : g.kind !== 'crossword' && g.i >= g.items.length ? gEnd() : { crossword: crossView, sentence: sentView, mystery: mystView, gap: gapView }[g.kind]();
  $('#app').innerHTML = `<div class="game" style="--k:${K.color}">
    <div class="row g-head"><button class="close" onclick="closeGame()" aria-label="Fermer le jeu">✕</button>${game.kind === 'sentence' ? '' : `<span class="g-mini">${GART[game.kind]}</span>`}
      <b class="grow">${K.place}</b><span class="muted small">${n}</span>
      <button class="close" onclick="game.panel=!game.panel;renderGame()" aria-label="Réglages du jeu" aria-expanded="${g.panel}">⚙︎</button></div>
    ${g.panel ? gPanel() : ''}${main}</div>`;
  gFit();
  const f = $('#g-answer'); if (f) f.focus();
}
function gSeg(items, value, fn) {
  return `<div class="seg">${items.map(([v, l]) => `<button class="${v === value ? 'on' : ''}" onclick="${fn}(${esc(JSON.stringify(v))})">${l}</button>`).join('')}</div>`;
}
function gPanel() {
  const g = game, opt = d => `<option value="${d.id}" ${d.id === PREFS.gDeck ? 'selected' : ''}>${esc(d.name)}</option>`;
  const folders = [...new Set(S.decks.map(d => d.folder || '').filter(Boolean))];
  return `<div class="card g-panel">
    <select aria-label="Mots de la partie" onchange="gSet('gDeck', this.value)"><option value="">Mes mots à réviser</option>
      ${S.decks.filter(d => !d.folder).map(opt).join('')}${folders.map(f => `<optgroup label="${esc(f)}">${S.decks.filter(d => d.folder === f).map(opt).join('')}</optgroup>`).join('')}</select>
    ${gSeg(gLevels(g.kind).map(k => [k, GLEVELS[k].title]), gLevel(g.kind), 'gSetLevel')}
    ${g.kind === 'gap' ? gSeg([[false, 'Écrite'], [true, 'Lue']], !!PREFS.gHeard, 'gSetHeard') : ''}
    ${g.kind === 'mystery' ? gSeg([[false, 'Mot'], [true, 'Phrase']], !!PREFS.gPhrase, 'gSetPhrase') : ''}
    ${g.kind === 'crossword' ? gSeg([[false, 'Traduction'], [true, 'Définition']], !!PREFS.gNorsk, 'gSetNorsk') : ''}
    ${g.kind === 'crossword' ? `<div class="actions"><button class="secondary" onclick="startGame('crossword')">Nouvelle grille</button></div>` : ''}
    <div class="muted small">${g.kind === 'crossword' ? 'Changer de mots ou de niveau' : 'Changer un réglage'} commence une nouvelle partie.</div></div>`;
}
function gSet(k, v) { PREFS[k] = v; savePrefs(); startGame(game.kind); }
const gSetLevel = v => gSet('gLevel', v), gSetPhrase = v => gSet('gPhrase', v), gSetHeard = v => gSet('gHeard', v);
function gSetNorsk(v) { PREFS.gNorsk = v; savePrefs(); game.panel = false; if (v) gSay('tip', 'Bare norsk nå!', 'Modig!'); renderGame(); }
function gBuddy(text) {
  const s = game.say;
  return `<div class="g-buddy"><button class="g-face" onclick="gHint()" aria-label="Demander un indice"><img src="${s.face}" alt=""><span>💡</span></button>
    <div class="g-say"><b>${esc(s.title)}</b>${text ?? (s.text ? `<span>${esc(s.text)}</span>` : '')}</div></div>`;
}
const gEmpty = () => `<div class="summary"><img src="${face('thinking')}" alt=""><h1>Pas assez de mots</h1><p class="muted">Choisis une autre liste avec ⚙︎.</p></div>`;
function gEnd() {
  const g = game, n = g.items.length, up = g.found * 5 >= n * 4 ? GLEVELS[g.level].next : null;
  const what = g.kind === 'mystery' && !g.phrase ? plural(g.found, 'mot trouvé', 'mots trouvés') : g.kind === 'gap' ? plural(g.found, 'phrase complétée', 'phrases complétées') : plural(g.found, 'phrase juste', 'phrases justes');
  return `<div class="summary"><img src="${face(g.found * 5 >= n * 4 ? 'cool' : 'happy')}" alt=""><h1>${what} sur ${n}</h1>
    <p class="muted">Tes réponses comptent dans ta progression.</p>${gAgain(up)}</div>`;
}
const gAgain = up => `<div class="actions"><button class="${up ? 'secondary' : 'primary'}" onclick="startGame(game.kind)">${game.kind === 'crossword' ? 'Nouvelle grille' : 'Rejouer'}</button>${up ? `<button class="primary" onclick="gSetLevel('${up}')">Niveau ${GLEVELS[up].title.toLowerCase()}</button>` : ''}</div>`;
function gHint() { ({ crossword: crossHint, sentence: sentHint, mystery: mystHint, gap: gapHint })[game.kind](); renderGame(); }

const GROWS = ['qwertyuiopå', 'asdfghjkløæ', 'zxcvbnm'];
function gKeys(fn, state, erase) {
  return `<div class="g-keys">${GROWS.map((r, i) => `<div>${[...r].map(c => { const s = state ? state(c) : ''; return `<button class="${s}" ${s ? 'disabled' : ''} onclick="${fn}('${c}')">${c.toUpperCase()}</button>`; }).join('')}${i === 2 && erase ? `<button class="wide" onclick="${erase}()" aria-label="Effacer">⌫</button>` : ''}</div>`).join('')}</div>`;
}
/** Agrandit les cases autant que l'écran le permet. */
function gFit() {
  const b = $('.g-fit'); if (!b || !game) return;
  const w = b.clientWidth, h = b.clientHeight;
  if (game.kind === 'crossword') return b.style.setProperty('--cell', Math.max(20, Math.min(44, Math.floor((w - 4) / game.x.cols), Math.floor((h - 4) / game.x.rows))) + 'px');
  const words = game.items[game.i].text.split(' ').map(x => [...x].length);
  let t = 34;
  for (; t > 13; t--) {
    let rows = 1, x = 0, ok = true;
    for (const n of words) { const l = n * (t + 3) - 3; if (l > w) { ok = false; break; } if (x && x + t * .5 + l > w) { rows++; x = l; } else x += (x ? t * .5 : 0) + l; }
    if (ok && rows * (t * 1.3 + 7) <= h) break;
  }
  b.style.setProperty('--cell', t + 'px');
}
window.addEventListener('resize', () => { if (game) gFit(); });
document.addEventListener('keydown', e => {   // clavier d'ordinateur ou d'iPad
  if (!game || game.empty || e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT/.test(e.target.tagName)) return;
  const c = e.key.toLowerCase();
  if (game.kind === 'crossword' && e.key === 'Backspace') { e.preventDefault(); crossErase(); }
  else if (e.key.length === 1 && GALPHA.includes(c) && (game.kind === 'crossword' || game.kind === 'mystery')) { if (game.kind === 'crossword') crossType(c); else mystPlay(c); }
});

// ───────── Runesteinen
function mystFromSentence(s) {
  const text = s.words.join(' ') + s.end, head = (s.card.no.split(/[[,?!]/).filter(Boolean)[0] || s.card.no).trim();
  const word = `Tenk på « ${head} ».`, w = gWord(s.card.no), def = w && gDefinition(s.card, w), tip = GAME_HINTS[gHash(text)];
  return { deck: s.deck, card: s.card, text, clue: s.card.exFr, tip: tip || def || word, about: !tip,
    more: tip ? [...(def ? [`Et ord i setningen: « ${def} »`] : []), word] : def ? [word] : [] };
}
const mystRunes = () => [...game.items[game.i].text].filter(isRune).map(gFold);
function mystDeal(g) {
  g.used = []; g.left = GLEVELS[g.level].lives; g.hints = 0; g.result = null; g.solving = false;
  if (GLEVELS[g.level].first) g.used.push(mystRunes()[0]);
}
function mystPlay(c) {
  const g = game;
  if (g.result || g.solving || g.i >= g.items.length || g.used.includes(c)) return;
  g.used.push(c);
  const n = mystRunes().filter(x => x === c).length;
  if (!n) mystMiss();
  else if (mystRunes().every(x => g.used.includes(x))) mystFinish('exact');
  else gSay('happy', 'Ja!', n > 1 ? `${n} runer er på plass.` : 'Runen er på plass.');
  renderGame();
}
function mystMiss() {
  const g = game; g.left--;
  if (!g.left) return mystFinish('lost');
  gSay('oops', gOops(), g.left > 1 ? `${g.left} flammer igjen.` : '1 flamme igjen.');
}
function mystFinish(r) {
  const g = game, it = g.items[g.i];
  g.result = r; g.solving = false;
  if (r !== 'lost') g.found++;
  countActivity(g, PREFS.gDeck);
  record(it.card, it.deck, r === 'lost' ? 1 : g.hints || r !== 'exact' ? 2 : 3, false);
  if (r === 'lost') gSay('thinking', 'Nå er det mørkt…', `Husk: « ${it.text} »`);
  else gSay('love', r === 'exact' ? pick(LINES.happy) : NOTE[r], `« ${it.text} »`);
}
function mystSolve() {
  const g = game, v = $('#g-answer').value;
  if (!v.trim()) return;
  const r = check(v, g.items[g.i].text, true);
  g.typed = v;
  if (r === 'wrong') mystMiss(); else mystFinish(r);
  renderGame();
}
function mystHint() {
  const g = game, it = g.items && g.items[g.i];
  if (!it || g.result) return;
  g.hints++;
  if (g.phrase && g.hints <= it.more.length) return gSay('thinking', 'Et lite hint…', it.more[g.hints - 1]);
  const m = !g.phrase && g.hints === 1 && gMasked(it.card.ex, it.text);
  if (m) return gSay('thinking', 'Et lite hint…', m);
  const c = pick(mystRunes().filter(x => !g.used.includes(x)));
  g.used.push(c);
  if (mystRunes().every(x => g.used.includes(x))) mystFinish('exact'); else gSay('tip', 'Psst…', `En « ${c.toUpperCase()} » her.`);
}
function mystNext() { stopVoice(); game.i++; if (game.i < game.items.length) { mystDeal(game); greet(); } renderGame(); }
function mystView() {
  const g = game, it = g.items[g.i], over = g.result, french = !g.phrase || over, lives = GLEVELS[g.level].lives;
  const cells = it.text.split(' ').map(w => `<span class="g-word">${[...w].map(c => !isRune(c) ? `<em>${esc(c)}</em>` : over || g.used.includes(gFold(c)) ? `<i class="${over === 'lost' && !g.used.includes(gFold(c)) ? 'late' : 'on'}">${esc(c)}</i>` : '<i></i>').join('')}</span>`).join('');
  const spoken = g.phrase ? it.card.ex : it.card.no;
  // Le champ est en haut : le clavier de l'iPhone cache le bas de l'écran.
  const solver = !g.solving ? '' : `<div class="g-solve"><input id="g-answer" class="field" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Toute la phrase…" value="${esc(g.typed || '')}" onkeydown="if(event.key==='Enter'){event.preventDefault();mystSolve()}">
        <div class="actions"><button class="secondary" onclick="game.solving=false;renderGame()">Lettres</button><button class="primary" onclick="mystSolve()">Valider</button></div><div class="muted small">Une phrase fausse coûte une flamme.</div></div>`;
  const bottom = over ? `<div class="g-after"><div>${esc(spoken)} ${speakBtn(spoken)}</div><div class="actions"><button class="primary" onclick="mystNext()">${g.i + 1 < g.items.length ? 'Continuer' : 'Terminer'}</button></div></div>`
    : g.solving ? ''
    : gKeys('mystPlay', c => !g.used.includes(c) ? '' : mystRunes().includes(c) ? 'hit' : 'miss')
      + (g.phrase ? `<button class="ghost g-know" onclick="game.solving=true;game.typed='';renderGame()">Je connais la phrase !</button>` : '');
  return `${gBuddy()}${solver}<div class="g-stone">
      <div class="g-lives" aria-label="${g.left} flammes sur ${lives}">${Array.from({ length: lives }, (_, i) => `<span class="${i < g.left ? '' : 'off'}">🔥</span>`).join('')}</div>
      <div class="g-lab">${french ? 'Français' : it.about ? 'Indice : un mot de la phrase' : 'Indice'}</div>
      <div class="g-clue ${g.phrase ? 'long' : ''}">${esc(french ? it.clue : it.tip)}</div>
      <div class="g-fit g-tiles">${cells}</div></div>${bottom}`;
}

// ───────── Langskipet
function sentDeal(g) {
  const w = g.items[g.i].words.map((text, id) => ({ id, text }));
  g.placed = [w[0]]; g.tries = 0; g.hinted = false; g.state = 'open';   // le premier mot est donné : sinon, plusieurs ordres seraient justes
  const rest = w.slice(1), same = a => a.every((x, i) => x.text === rest[i].text);
  do g.loose = shuffle(rest); while (same(g.loose) && new Set(rest.map(x => x.text)).size > 1);
}
const sentOver = () => game.state === 'right' || game.state === 'shown';
const sentOK = i => game.placed[i].text === game.items[game.i].words[i];
function sentPlace(i) { const g = game; if (sentOver()) return; g.placed.push(...g.loose.splice(i, 1)); g.state = 'open'; renderGame(); }
function sentTake(i) { const g = game; if (sentOver() || !i) return; g.loose.push(...g.placed.splice(i, 1)); g.state = 'open'; renderGame(); }
function sentCheck() {
  const g = game;
  if (g.placed.every((_, i) => sentOK(i))) return sentFinish('right');
  g.tries++; g.state = 'wrong'; gSay('oops', gOops(), 'Flytt de oransje ordene.'); renderGame();
}
function sentFinish(state) {
  const g = game, it = g.items[g.i];
  if (state === 'shown') { const w = it.words.map((text, id) => ({ id, text })); g.placed = w; g.loose = []; }
  g.state = state;
  if (state === 'right') g.found++;
  countActivity(g, PREFS.gDeck);
  record(it.card, it.deck, state === 'shown' ? 1 : g.tries || g.hinted ? 2 : 3, false);
  if (state === 'right') gSay('love', pick(LINES.happy), `« ${it.card.ex} »`); else gSay('thinking', 'Slik er det:', `« ${it.card.ex} »`);
  renderGame();
}
function sentHint() {
  const g = game;
  if (g.empty || g.i >= g.items.length || sentOver()) return;
  let n = 0; while (n < g.placed.length && sentOK(n)) n++;
  const word = g.items[g.i].words[n]; if (word == null) return;
  g.hinted = true; g.state = 'open';
  g.loose.push(...g.placed.splice(n));
  g.placed.push(...g.loose.splice(g.loose.findIndex(p => p.text === word), 1));
  gSay('thinking', 'Et lite hint…', `Her kommer « ${word} ».`);
}
function sentNext() { stopVoice(); game.i++; if (game.i < game.items.length) { sentDeal(game); greet(); } renderGame(); }
function sentView() {
  const g = game, it = g.items[g.i], over = sentOver();
  const chips = g.placed.map((p, i) => `<button class="g-plank ${over ? 'ok' : g.state === 'wrong' && i ? (sentOK(i) ? 'ok' : 'no') : ''} ${i ? '' : 'fixed'}" ${over || !i ? 'disabled' : ''} onclick="sentTake(${i})">${esc(p.text)}</button>`).join('');
  const bottom = over ? `<div class="g-after"><div>Écouter ${speakBtn(it.card.ex)}</div><div class="actions"><button class="primary" onclick="sentNext()">${g.i + 1 < g.items.length ? 'Phrase suivante' : 'Terminer'}</button></div></div>`
    : g.loose.length ? `<div class="g-planks loose">${g.loose.map((p, i) => `<button class="g-plank" onclick="sentPlace(${i})">${esc(p.text)}</button>`).join('')}</div>`
    : g.state === 'wrong' ? `<div class="actions"><button class="secondary" onclick="sentFinish('shown')">Voir la réponse</button><button class="secondary" onclick="sentFinish('right')">Mon ordre est juste aussi</button></div>`
    : `<div class="actions"><button class="primary" onclick="sentCheck()">Vérifier</button></div>`;
  return `${gBuddy()}<div class="g-sea"><span style="--p:${(g.found / g.items.length).toFixed(3)}">${GART.sentence}</span></div>
    <div class="card g-line"><div class="g-lab">Français</div><div class="g-clue long">${esc(it.card.exFr)}</div>
      <div class="g-planks">${chips}${g.loose.map(() => '<span class="g-slot"></span>').join('')}<b>${esc(it.end)}</b></div></div>${bottom}`;
}

// ───────── Fossen : un ou deux mots du vocabulaire sont tombés de la phrase
/** Les formes à lire d'une fiche : « å bære [bærer, bar, har båret] » → quatre formes (comme SpokenText sur le Mac). */
function gapParts(no) {
  const forms = [];
  let base = no.replace(/\[([^\]]*)\]/g, (_, x) => { if (x.includes(',')) forms.push(x); return ' '; });
  base = base.replace(/\(([^)]*)\)/g, (m, x, at, s) => {
    if (x.includes(',') || (at + m.length === s.length && x.length > 4 && x !== 'pluriel')) { forms.push(x); return ' '; }
    return ['pluriel', 'n', 'å'].includes(x) ? ' ' : x;
  });
  return [base, ...forms].flatMap(p => p.replace(/…|\.\.\./g, ',').split(/[,/]/)).map(p => p.trim().replace(/\s+/g, ' ')).filter(Boolean);
}
/** Les mots seuls d'une fiche ; une expression de plusieurs mots n'en donne aucun. */
function gapForms(no) {
  return gapParts(no).flatMap(p => {
    const w = p.toLowerCase().split(' ').map(x => x.replace(/^\p{P}+|\p{P}+$/gu, '')).filter(Boolean);
    while (w.length > 1 && ['å', 'en', 'ei', 'et', 'har', 'er'].includes(w[0])) w.shift();
    while (w.length > 1 && w[w.length - 1] === 'seg') w.pop();
    return w.length === 1 && w[0].length > 1 && /^\p{L}+$/u.test(w[0]) ? [w[0]] : [];
  });
}
const gapKind = no => /^å /i.test(no) ? 'verb' : /^(en |ei |et |\((en|ei|et)\))/i.test(no) ? 'noun' : 'other';
const GAP_ENDS = ['n', 'en', 'a', 'et', 't', 'r', 'er', 'ne', 'ene', 'e', 'te', 'de', 'dde', 'ere', 'est', 'este'];
/** Le mot de la phrase est-il cette forme, ou cette forme avec une terminaison ? */
function gapMatch(word, form) {
  if (word === form) return true;
  if (form.length < 3) return false;
  const stem = form.replace(/e$/, '');
  return GAP_ENDS.some(e => word === form + e || (stem.length >= 3 && word === stem + e));
}
/** Ponctuation collée au mot : « te, » → ['te', ',']. */
const gapSplit = t => { const tail = t.match(/[^\p{L}]*$/u)[0]; return [t.slice(0, t.length - tail.length), tail]; };
function gapVocabulary() {
  const kinds = new Map();
  S.decks.forEach(d => d.cards.forEach(c => gapForms(c.no).forEach(f => kinds.set(f, gapKind(c.no)))));
  return w => { if (kinds.has(w)) return kinds.get(w); for (const [f, k] of kinds) if (gapMatch(w, f)) return k; return null; };
}
/** Le mot de la fiche d'abord, puis (parfois) un autre mot des listes. */
function gapItem(s, kindOf, two) {
  const bare = s.words.map(w => gapSplit(w)[0].toLowerCase()), forms = gapForms(s.card.no);
  let i = bare.findIndex(w => forms.includes(w));
  if (i < 0) i = bare.findIndex(w => forms.some(f => gapMatch(w, f)));
  if (i < 0) return null;
  const hole = (at, kind) => ({ at, kind, word: at ? gapSplit(s.words[at])[0] : bare[at] });
  const first = hole(i, gapKind(s.card.no)), holes = [first];
  if (two && s.words.length >= 5) {
    const j = shuffle(bare.map((_, k) => k).filter(k => k && Math.abs(k - i) > 1 && bare[k].length > 3 && bare[k] !== bare[i])).find(k => kindOf(bare[k]));
    if (j != null) holes.push(hole(j, kindOf(bare[j])));
  }
  return { ...s, first, holes: holes.sort((a, b) => a.at - b.at) };
}
function gapStart(g, decks) {
  g.heard = !!PREFS.gHeard; g.typing = g.level === 'hard'; g.i = 0;
  const kindOf = gapVocabulary(), n = 6;
  const all = gAllSentences(decks).map(s => gapItem(s, kindOf, !g.heard)).filter(Boolean);
  const exact = all.filter(s => g.typing ? s.words.length > 5 : s.words.length < 7);
  g.items = (exact.length >= n * 2 ? exact : all).slice(0, n);
  g.others = g.typing ? [] : shuffle(gAllSentences(S.decks)).slice(0, 150).map(s => gapItem(s, kindOf, false)).filter(Boolean).map(s => s.first);
  g.empty = !g.items.length;
  if (!g.empty) gapDeal(g);
}
function gapDeal(g) {
  const it = g.items[g.i];
  g.state = 'open'; g.tries = 0; g.hints = 0; g.french = false;
  g.placed = it.holes.map(() => null); g.typed = it.holes.map(() => ''); g.loose = [];
  if (g.typing) return;
  // Phrase écrite : des mots du même genre (la traduction départage).
  // Phrase lue : d'un autre genre, sinon plusieurs réponses iraient.
  const used = new Set(it.words.map(w => gapSplit(w)[0].toLowerCase())), words = it.holes.map(h => h.word), kinds = it.holes.map(h => h.kind);
  const pool = shuffle(g.others);
  for (const o of [...pool.filter(o => kinds.includes(o.kind) !== g.heard), ...pool]) {
    if (words.length >= 4 + it.holes.length) break;
    if (!used.has(o.word.toLowerCase())) { used.add(o.word.toLowerCase()); words.push(o.word); }
  }
  g.loose = shuffle(words);
}
function gapGreet() {
  const g = game, it = g.items[g.i]; if (g.empty || !it) return gSay('happy', 'Velkommen til fossen!');
  if (g.heard) return gSay('happy', 'Trykk og hør godt etter!', g.typing ? 'Skriv ordet som falt i fossen.' : 'Hvilket ord falt i fossen?');
  const many = it.holes.length > 1;
  gSay('happy', many ? 'To ord falt i fossen!' : 'Et ord falt i fossen!', (g.typing ? 'Skriv ' : 'Finn ') + (many ? 'ordene som mangler.' : 'ordet som mangler.'));
}
const gapOver = () => game.state === 'right' || game.state === 'shown';
const gapAnswer = h => (game.typing ? game.typed[h] : game.placed[h]) || '';
const gapResult = h => check(gapAnswer(h), game.items[game.i].holes[h].word, true);
const gapOK = h => ['exact', 'accents'].includes(gapResult(h));
const gapFull = () => game.items[game.i].holes.every((_, h) => gapAnswer(h).trim());
function gapPlace(i) {
  const g = game, h = g.placed.indexOf(null); if (gapOver() || h < 0) return;
  g.placed[h] = g.loose.splice(i, 1)[0]; g.state = 'open';
  if (gapFull()) gapCheck(); else renderGame();
}
function gapTake(h) { const g = game; if (gapOver() || g.placed[h] == null) return; g.loose.push(g.placed[h]); g.placed[h] = null; g.state = 'open'; renderGame(); }
function gapType(h, el) { game.typed[h] = el.value; el.classList.remove('ok', 'no'); $('#g-verify').disabled = !gapFull(); }
function gapEnter() {
  const h = game.typed.findIndex(t => !t.trim());
  if (h < 0) gapCheck(); else document.querySelectorAll('.g-gap')[h].focus();
}
function gapCheck() {
  const g = game; if (gapOver() || !gapFull()) return;
  const all = g.placed.map((_, h) => h);
  if (all.every(gapOK)) return gapFinish('right');
  g.tries++; g.state = 'wrong';
  if (g.typing && all.some(h => gapResult(h) === 'typo')) gSay('oops', 'Nesten!', 'Sjekk hvordan ordet skrives.');
  else gSay('oops', pick(['Uff da!', 'Oi oi oi…']), 'Prøv en gang til.');
  renderGame();
}
function gapFinish(state) {
  const g = game, it = g.items[g.i];
  if (gapOver()) return;
  stopVoice(); g.state = state;
  if (state === 'right') g.found++;
  countActivity(g, PREFS.gDeck);
  record(it.card, it.deck, state === 'shown' ? 1 : g.tries || g.hints ? 2 : 3, false);
  if (state === 'right') gSay('love', pick(LINES.happy)); else gSay('thinking', 'Slik er det!', 'Neste gang går det bedre.');
  renderGame();
}
/** Lue : la traduction, puis la première lettre du mot qui manque encore. Écrite : la lettre. */
function gapHint() {
  const g = game, it = g.items && g.items[g.i];
  if (!it || gapOver()) return;
  g.hints++;
  if (g.heard && g.hints === 1) { g.french = true; return gSay('thinking', 'Et lite hint…', 'Nå ser du hva setningen betyr.'); }
  const h = Math.max(0, it.holes.findIndex((_, h) => !gapOK(h)));
  gSay('thinking', 'Et lite hint…', `Ordet begynner på « ${it.holes[h].word[0]} ».`);
}
function gapNext() { stopVoice(); game.i++; if (game.i < game.items.length) { gapDeal(game); greet(); } renderGame(); }
/** La phrase lue, avec un « plouf » à la place du mot. */
function gapListen(slow) {
  const it = game.items[game.i], at = it.first.at, tail = gapSplit(it.words[at])[1], after = it.words.slice(at + 1).join(' ');
  if (gapOver()) return say(it.card.ex, slow);
  sayGap(it.words.slice(0, at).join(' '), after && after + (it.end || '.'), slow);
}
function gapView() {
  const g = game, it = g.items[g.i], over = gapOver();
  const slot = h => {
    const w = it.holes[h];
    if (over) return `<span class="g-plank ${g.state === 'shown' ? 'no' : 'ok'}">${esc(w.at ? w.word : w.word[0].toUpperCase() + w.word.slice(1))}</span>`;
    const mark = g.state === 'wrong' ? (gapOK(h) ? 'ok' : 'no') : '';
    if (g.typing) return `<input class="g-gap ${mark}" ${h === 0 ? 'id="g-answer"' : ''} aria-label="Mot manquant ${h + 1}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" value="${esc(g.typed[h])}"
      oninput="gapType(${h},this)" onkeydown="if(event.key==='Enter'){event.preventDefault();gapEnter()}">`;
    return g.placed[h] != null ? `<button class="g-plank ${mark}" onclick="gapTake(${h})" aria-label="Retirer ${esc(g.placed[h])}">${esc(g.placed[h])}</button>` : '<span class="g-slot wide"></span>';
  };
  const line = it.words.map((w, i) => {
    const h = it.holes.findIndex(x => x.at === i), end = i === it.words.length - 1 ? it.end : '';
    return h < 0 ? `<span>${esc(w + end)}</span>` : `<span class="g-hole">${slot(h)}${esc(gapSplit(w)[1] + end)}</span>`;
  }).join('');
  const ears = g.heard || over ? `<div class="listen g-ears"><button aria-label="Écouter" onclick="gapListen(false)">${SPK}</button><button class="slow" aria-label="Écouter lentement" onclick="gapListen(true)">${TURTLE}</button></div>` : '';
  const stuck = g.state === 'wrong' ? `<div class="actions"><button class="secondary" onclick="gapFinish('shown')">Voir la réponse</button><button class="secondary" onclick="gapFinish('right')">Mon mot va aussi</button></div>` : '';
  const bottom = over ? `<div class="actions"><button class="primary" onclick="gapNext()">${g.i + 1 < g.items.length ? 'Phrase suivante' : 'Terminer'}</button></div>`
    : g.typing ? `<div class="actions"><button class="primary" id="g-verify" onclick="gapCheck()" ${gapFull() ? '' : 'disabled'}>Vérifier</button></div>${stuck}`
    : `<div class="g-planks loose">${g.loose.map((p, i) => `<button class="g-plank" onclick="gapPlace(${i})">${esc(p)}</button>`).join('')}</div>${stuck}`;
  return `${gBuddy()}<div class="card g-line">${ears}<div class="g-text">${g.heard && !over ? slot(0) : line}</div>
      ${!g.heard || over || g.french ? `<div class="g-fr">${esc(it.card.exFr)}</div>` : ''}</div>${bottom}`;
}

// ───────── Langhuset : fabrication de la grille (même méthode que sur le Mac)
const cellKey = (r, c) => r * 100 + c;
const entryCells = e => e.ls.map((_, i) => cellKey(e.r + (e.down ? i : 0), e.c + (e.down ? 0 : i)));
/** D'abord les mots absents des dernières grilles, avec un mot jamais travaillé sur quatre ; puis les autres, les plus anciens en tête. */
const GRIDS = 5;
function crossArrange(words, recent) {
  const age = new Map(), out = [];
  recent.slice(0, GRIDS).forEach((g, i) => g.forEach(w => { if (!age.has(w)) age.set(w, GRIDS - i); }));
  const fresh = words.filter(w => !age.has(w.word)), isNew = w => !prog(w.card.id).reviews;
  const known = fresh.filter(w => !isNew(w)), news = fresh.filter(isNew);
  while (known.length || news.length) out.push(!known.length || (out.length % 4 === 3 && news.length) ? news.shift() : known.shift());
  return { words: [...out, ...words.filter(w => age.has(w.word)).sort((a, b) => age.get(a.word) - age.get(b.word))], age };
}
function crossBuild(words, [target, rows, cols], age = new Map()) {
  const old = w => age.get(w.word) || 0;
  if (words.length < 2) return null;
  let best = [], score = -1;
  for (let t = 0; t < 120; t++) {
    const g = crossTry(shuffle(words.slice(0, Math.min(words.length, 24 + Math.floor(t / 3)))).sort((a, b) => old(a) - old(b)), target, rows, cols);
    const cells = g.flatMap(entryCells), s = g.length * 10 + 2 * (cells.length - new Set(cells).size) - g.reduce((n, e) => n + old(e.w), 0);
    if (s > score) { best = g; score = s; }
    if (best.length >= target && t > 30) break;
  }
  if (best.length < 3) return null;
  const r0 = Math.min(...best.map(e => e.r)), c0 = Math.min(...best.map(e => e.c));
  best.forEach(e => { e.r -= r0; e.c -= c0; e.cells = entryCells(e); });
  const starts = [...new Set(best.map(e => e.cells[0]))].sort((a, b) => a - b);
  best.forEach(e => { e.n = starts.indexOf(e.cells[0]) + 1; });
  best.sort((a, b) => a.down - b.down || a.n - b.n);
  const sol = {}; best.forEach(e => e.cells.forEach((k, i) => { sol[k] = e.ls[i]; }));
  const ks = Object.keys(sol).map(Number);
  return { entries: best, sol, rows: Math.max(...ks.map(k => Math.floor(k / 100))) + 1, cols: Math.max(...ks.map(k => k % 100)) + 1 };
}
function crossTry(words, target, rows, cols) {
  const grid = new Map(), dirs = new Map(), out = [];     // case → lettre ; case → sens déjà pris (1 : →, 2 : ↓)
  const at = (r, c) => r < 0 || c < 0 ? undefined : grid.get(cellKey(r, c));
  const put = e => { entryCells(e).forEach((k, i) => { grid.set(k, e.ls[i]); dirs.set(k, (dirs.get(k) || 0) | (e.down ? 2 : 1)); }); out.push(e); };
  const items = words.map(w => ({ w, ls: [...w.word].map(gFold) }));
  const first = items.find(x => x.ls.length >= 5 && x.ls.length <= cols) || items.find(x => x.ls.length <= cols);
  if (!first) return [];
  put({ ...first, r: Math.floor(rows / 2), c: Math.floor((cols - first.ls.length) / 2), down: false });
  const fits = e => {
    const dr = e.down ? 1 : 0, dc = 1 - dr, n = e.ls.length, zr = e.r + dr * (n - 1), zc = e.c + dc * (n - 1);
    if (e.r < 0 || e.c < 0 || zr >= rows || zc >= cols || at(e.r - dr, e.c - dc) || at(zr + dr, zc + dc)) return 0;
    let x = 0;
    for (let i = 0; i < n; i++) {
      const r = e.r + dr * i, c = e.c + dc * i, there = at(r, c);
      if (there) { if (there !== e.ls[i] || dirs.get(cellKey(r, c)) & (e.down ? 2 : 1)) return 0; x++; }
      else if (at(r + dc, c + dr) || at(r - dc, c - dr)) return 0;
    }
    return x;
  };
  for (let pass = 0; pass < 2; pass++) for (const it of items) {
    if (out.length >= target) break;
    if (out.some(e => e.w === it.w)) continue;
    let top = 0, opts = [];
    for (const [k, ch] of grid) it.ls.forEach((l, i) => {
      if (l !== ch) return;
      for (const down of [true, false]) {
        const e = { ...it, r: Math.floor(k / 100) - (down ? i : 0), c: k % 100 - (down ? 0 : i), down }, x = fits(e);
        if (x > top) { top = x; opts = [e]; } else if (x && x === top) opts.push(e);
      }
    });
    if (opts.length) put(pick(opts));
  }
  return out;
}

// ───────── Langhuset : partie
function crossInit(g) { g.fill = {}; g.done = new Set(); g.helped = new Set(); g.cur = 0; g.at = g.x.entries[0].cells[0]; }
const crossLocked = k => game.x.entries.some((e, i) => game.done.has(i) && e.cells.includes(k));
const crossFull = e => e.cells.every(k => game.fill[k]);
const crossDone = () => game.done.size === game.x.entries.length;
function crossSelect(i) { const g = game, e = g.x.entries[i]; g.cur = i; g.at = e.cells.find(k => !g.fill[k]) ?? e.cells[0]; g.say.title = ''; renderGame(); }
function crossStep(d) {       // mot précédent ou suivant, en sautant ceux qui sont trouvés
  const g = game, n = g.x.entries.length; let i = g.cur;
  do i = (i + d + n) % n; while (g.done.has(i) && !crossDone() && i !== g.cur);
  crossSelect(i);
}
function crossTap(k) {
  const g = game, here = g.x.entries.map((e, i) => i).filter(i => g.x.entries[i].cells.includes(k));
  if (k === g.at && here.length > 1) g.cur = here.find(i => i !== g.cur); else if (!here.includes(g.cur)) g.cur = here[0];
  g.at = k; g.say.title = ''; renderGame();
}
function crossType(c) { if (crossDone()) return; crossPut(c); renderGame(); }
function crossPut(c) {
  const g = game, X = g.x, e = X.entries[g.cur], refill = crossFull(e);
  g.say.title = '';
  if (!crossLocked(g.at)) g.fill[g.at] = c;
  const fresh = X.entries.map((_, i) => i).filter(i => !g.done.has(i) && X.entries[i].cells.every(k => g.fill[k] === X.sol[k]));
  if (fresh.length) countActivity(g, PREFS.gDeck);
  fresh.forEach(i => { g.done.add(i); const w = X.entries[i].w; record(w.card, w.deck, g.helped.has(i) ? 2 : 3, false); });
  const next = e.cells.slice(e.cells.indexOf(g.at) + 1).find(k => !crossLocked(k)); if (next != null) g.at = next;
  if (crossDone()) gSay('love', 'Skål!', 'Hele kryssordet er ferdig!');
  else if (fresh.length) {
    gSay('happy', pick(LINES.happy));
    if (g.done.has(g.cur)) {  // le mot est fini : on passe au suivant, sans perdre la réaction
      const n = X.entries.length; let i = g.cur; do i = (i + 1) % n; while (g.done.has(i));
      g.cur = i; g.at = X.entries[i].cells.find(k => !g.fill[k]) ?? X.entries[i].cells[0];
    }
  } else if (crossFull(e) && !refill) gSay('oops', 'Noe stemmer ikke her.');
}
function crossErase() {
  const g = game, e = g.x.entries[g.cur], i = e.cells.indexOf(g.at);
  if ((!g.fill[g.at] || crossLocked(g.at)) && i > 0) g.at = e.cells[i - 1];
  if (!crossLocked(g.at)) delete g.fill[g.at];
  g.say.title = ''; renderGame();
}
function crossHint() {
  const g = game; if (g.empty || crossDone()) return;
  const X = g.x, k = X.entries[g.cur].cells.find(k => g.fill[k] !== X.sol[k]);
  if (k == null) return gSay('tip', 'Dette ordet er ferdig.');
  X.entries.forEach((e, i) => { if (e.cells.includes(k) && !g.done.has(i)) g.helped.add(i); });
  const n = g.done.size, c = X.sol[k];
  g.at = k; crossPut(c);
  if (g.done.size === n) gSay('tip', `Psst… En « ${c.toUpperCase()} » her.`);
}
function crossView() {
  const g = game, X = g.x, e = X.entries[g.cur], over = crossDone(), nums = {};
  X.entries.forEach(e => { nums[e.cells[0]] = e.n; });
  let cells = '';
  for (const key of Object.keys(X.sol)) {
    const k = +key, ch = g.fill[k], lock = crossLocked(k);
    const bad = ch && !lock && ch !== X.sol[k] && X.entries.some(e => e.cells.includes(k) && crossFull(e));
    cells += `<button class="${lock ? 'ok' : bad ? 'no' : ''} ${!over && e.cells.includes(k) ? 'in' : ''} ${!over && k === g.at ? 'at' : ''}" style="grid-area:${Math.floor(k / 100) + 1}/${k % 100 + 1}" onclick="crossTap(${k})">${nums[k] ? `<small>${nums[k]}</small>` : ''}${ch ? ch.toUpperCase() : ''}</button>`;
  }
  const def = PREFS.gNorsk && gDefinition(e.w.card, e.w.word);
  const clue = `<span><em>${e.n} ${e.down ? '↓' : '→'}</em> ${esc(def || e.w.clue)} <span class="muted">(${e.ls.length})</span></span>`;
  return `<div class="g-fit g-gridbox"><div class="g-grid" style="grid-template-columns:repeat(${X.cols},var(--cell));grid-auto-rows:var(--cell)">${cells}</div></div>
    <div class="row g-cluebar">${gBuddy(over ? undefined : clue)}${over ? '' : `<button class="g-step" onclick="crossStep(-1)" aria-label="Mot précédent">‹</button><button class="g-step" onclick="crossStep(1)" aria-label="Mot suivant">›</button>`}</div>
    ${over ? gAgain(GLEVELS[g.level].next) : gKeys('crossType', null, 'crossErase')}`;
}
