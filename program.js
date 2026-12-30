'use strict';
// Programme d'entraînement : ce qu'on veut savoir, pour quand ; chaque jour une séance en trois étapes, puis un test.
// Le même calcul existe sur le Mac (App/Program.swift) : changer l'un, c'est changer l'autre.

// ───────── Calcul (sans affichage)
const PLV = ['easy', 'medium', 'hard'], GRAM_MIN = { easy: 2, medium: 3, hard: 5 }, MODE_SEC = { choice: 8, cards: 8, typing: 15, listening: 25 };
const LEARN_SEC = 45, KNOWN = 3, PASS = 60;   // acquis : retrouvé trois jours différents ; série réussie : 60 %
const dayAt = k => new Date(k + 'T12:00:00');
const addDays = (k, n) => { const d = dayAt(k); d.setDate(d.getDate() + n); return dayKey(d); };
const isoDay = k => (dayAt(k).getDay() + 6) % 7 + 1;
const dayGap = (a, b) => Math.round((dayAt(b) - dayAt(a)) / DAY);
/** Les jours de séance, du début à la veille du test. */
function progDates(p) {
  const out = [];
  for (let k = p.start; k < p.end; k = addDays(k, 1)) if (p.days.includes(isoDay(k))) out.push(k);
  return out;
}
/** Les mots du programme : { card, deck, p }. */
const progCards = p => S.decks.filter(d => p.decks.includes(d.id)).flatMap(d => d.cards.map(card => ({ card, deck: d, p: prog(card.id) })));
const progLessons = p => p.lessons.map(lessonOf).filter(Boolean);
/** Dernier quart du programme : plus de mots nouveaux, seulement de la consolidation. */
const consolidation = n => n < 2 ? 0 : Math.max(1, Math.round(n / 4));
/** Nouveaux mots par séance. En retard (rate : le rythme prévu au départ), on déborde sur la consolidation plutôt que de tout doubler. */
function perSession(fresh, left, total, rate = 0) {
  if (!fresh) return 0;
  const free = left - consolidation(total), slow = Math.ceil(fresh / Math.max(1, left - 1));
  let n = free > 0 ? Math.ceil(fresh / free) : slow;
  if (rate && n > 1.5 * rate) n = Math.max(slow, Math.ceil(1.5 * rate));
  return Math.min(40, Math.max(Math.min(3, fresh), n));
}
/** L'exercice durcit avec la mémoire : QCM, carte, écrire, puis dictée et écrire en alternance. */
const modeFor = (box, ex) => box <= 0 ? 'choice' : box === 1 ? 'cards' : box % 2 && (ex || '').trim() ? 'listening' : 'typing';
const gKey = (l, v, n) => `${l}|${v}|${n}`;
const G_ALL = PLV.flatMap(v => [0, 1, 2].map(n => [v, n]));
const gLeft = (p, l) => G_ALL.filter(([v, n]) => !((p.series[gKey(l, v, n)] ?? -1) >= PASS));
const gCount = (p, l) => 9 - gLeft(p, l).length;
/** Toutes les séries sont réussies : on reprend la règle la moins sûre, à son niveau le plus haut où il reste des erreurs. */
function weakRule(p, taken) {
  let best = null;
  for (const l of progLessons(p)) l.parts.forEach((_, r) => {
    if (taken.has(l.id + r)) return;
    const its = l.items.filter(e => e.r === r), rate = its.filter(gramOK).length / its.length;
    if (!best || rate < best.rate) best = { l: l.id, r, rate, v: [...PLV].reverse().find(v => its.some(e => e.v === v && !gramOK(e))) || 'hard' };
  });
  return best && { l: best.l, r: best.r, v: best.v, n: nextSeries(lessonOf(best.l), best.r, best.v) };
}
function planGram(p, left) {
  const ls = progLessons(p).map((l, i) => ({ id: l.id, i, open: gLeft(p, l.id) })), out = [];
  if (!ls.length) return out;
  const n = Math.min(6, Math.max(1, Math.ceil(ls.reduce((a, l) => a + l.open.length, 0) / left)));
  while (out.length < n) {
    // Le chapitre le moins avancé d'abord : les chapitres alternent.
    const l = ls.filter(l => l.open.length).sort((a, b) => b.open.length - a.open.length || a.i - b.i)[0];
    if (!l) break;
    const [v, k] = l.open.shift();
    out.push({ l: l.id, r: null, v, n: k });
  }
  if (!out.length) { const w = weakRule(p, new Set()); if (w) out.push(w); }
  return out;
}
/** La séance d'un jour, d'après l'état de chaque mot : un jour manqué se répartit donc tout seul sur les suivants. */
function makePlan(p, t = dayKey()) {
  const dates = progDates(p), left = Math.max(1, dates.filter(d => d >= t).length + (dates.includes(t) ? 0 : 1)), total = Math.max(1, dates.length);
  const all = progCards(p), end = +dayAt(addDays(t, 1)) - DAY / 2;
  // Mots nouveaux : une liste après l'autre, pour ne pas apprendre d'affilée des mots trop proches.
  const byDeck = p.decks.map(id => all.filter(x => x.deck.id === id && !x.p.reviews)), learn = [];
  const fresh = byDeck.reduce((a, l) => a + l.length, 0), per = perSession(fresh, left, total, p.rate);
  for (let i = 0; learn.length < per; i++) for (const l of byDeck) if (l[i] && learn.length < per) learn.push(l[i].card.id);
  // Mots à consolider : ceux qu'on est sur le point d'oublier, les plus fragiles d'abord.
  const seen = all.filter(x => x.p.reviews), at = x => new Date(x.p.due || 0).getTime();
  const due = seen.filter(x => at(x) < end).sort((a, b) => a.p.box - b.p.box || at(a) - at(b));
  const review = due.slice(0, Math.min(45, Math.max(30, Math.ceil(due.length / Math.min(left, 4)))));
  const rest = seen.filter(x => at(x) >= end), add = l => l.forEach(x => { if (review.length < 45 && !review.includes(x)) review.push(x); });
  if (left <= consolidation(total)) {
    // Dernière ligne droite : un contrôle des mots déjà sus avant le programme, et les plus fragiles la veille du test.
    const known = rest.filter(x => dayKey(new Date(x.p.last || 0)) < p.start);
    add(known.slice(0, Math.ceil(known.length / left)));
    if (left === 1) add(rest.filter(x => x.p.box < KNOWN).sort((a, b) => a.p.box - b.p.box).slice(0, 15));
  }
  if (!learn.length && !review.length) add(rest.sort((a, b) => a.p.box - b.p.box || at(a) - at(b)).slice(0, 20));
  return { day: t, learn, learnt: !learn.length, review: shuffle(review.map(x => x.card.id)), seen: [], gram: planGram(p, left), gdone: 0 };
}
const gramMin = g => GRAM_MIN[g.v] / (g.r == null ? 1 : 2);
/** Ce qu'il reste à faire dans la séance. */
function todo(p, x) {
  const cards = new Map(progCards(p).map(c => [c.card.id, c])), run = S.learn.program;
  const learn = x.learnt ? [] : x.learn.filter(id => cards.has(id) && !(run && (run.stages[id] || 0) >= LEARNED));
  const review = x.review.filter(id => cards.has(id) && !x.seen.includes(id)), gram = x.gram.slice(x.gdone).filter(g => lessonOf(g.l));
  const sec = learn.length * LEARN_SEC + review.reduce((a, id) => { const c = cards.get(id); return a + MODE_SEC[modeFor(c.p.box, c.card.ex)]; }, 0);
  return { learn: x.learnt || !x.learn.some(id => cards.has(id)) ? [] : learn.length ? learn : x.learn.slice(0, 1), review, gram, min: Math.max(1, Math.round(sec / 60 + gram.reduce((a, g) => a + gramMin(g), 0))) };
}
const allDone = d => !d.learn.length && !d.review.length && !d.gram.length;
/** Estimation affichée pendant la création. */
function estimate(p) {
  const all = progCards(p), n = progDates(p).length, fresh = all.filter(x => !x.p.reviews).length, seen = all.length - fresh;
  if (!n) return { n };
  const span = dayGap(p.start, p.end), times = span >= 12 ? 4 : span >= 6 ? 3 : 2, end = +dayAt(p.end);
  const old = all.filter(x => x.p.reviews && new Date(x.p.due || 0) < end).reduce((a, x) => a + (x.p.box < KNOWN ? Math.min(times, 3) : 1), 0);
  const per = perSession(fresh, n, n), gram = progLessons(p).reduce((a, l) => a + gLeft(p, l.id).reduce((s, [v]) => s + GRAM_MIN[v], 0), 0);
  const min = (fresh * LEARN_SEC / n + Math.min(45, (fresh * times + old) / n) * 16) / 60 + Math.min(20, Math.max(gram / n, p.lessons.length ? 2.5 : 0));
  return { n, words: all.length, seen, fresh, per, min: Math.max(1, Math.round(min)), cons: consolidation(n) };
}
/** Deux appareils : le programme modifié en dernier l'emporte, sans perdre ce qui a été fait sur l'autre. */
function mergeProgram(a, b) {
  if (!a || !b) return a || b || null;
  const [x, y] = a.updated >= b.updated ? [a, b] : [b, a];
  if (x.id !== y.id || x.gone) return x;
  const out = { ...x, log: { ...y.log, ...x.log }, series: { ...y.series } }, amount = l => l ? l.w + l.r + l.g : 0;
  for (const [k, v] of Object.entries(y.log)) if (amount(v) > amount(out.log[k])) out.log[k] = v;
  for (const [k, v] of Object.entries(x.series)) out.series[k] = Math.max(v, out.series[k] ?? 0);
  const work = t => t ? (t.learnt ? t.learn.length : 0) + t.seen.length + t.gdone : 0;
  if (x.today && y.today && x.today.day === y.today.day && work(y.today) > work(x.today)) out.today = y.today;
  if (y.test && y.test.done && !(x.test && x.test.done)) out.test = y.test;
  return out;
}

// ───────── État
const program = () => S.program && !S.program.gone ? S.program : null;
let planned = null;   // séance calculée mais pas commencée : elle n'est enregistrée qu'au premier exercice
function saveProgram(p) {
  p.updated = new Date().toISOString(); S.program = p; saveState();
  OUT = OUT.filter(x => x.kind !== 'program');
  OUT.push({ kind: 'program', id: 'current', data: p });
  saveOut(); flushSoon();
}
const testDay = p => dayKey() >= p.end;
function todayPlan(p) {
  const t = dayKey();
  if (p.today && p.today.day === t) return p.today;
  if (!planned || planned.id !== p.id || planned.x.day !== t || planned.at !== p.created + S.decks.length) planned = { id: p.id, at: p.created + S.decks.length, x: makePlan(p, t) };
  return planned.x;
}
function progressToday(p, change) {
  const x = p.today, l = p.log[x.day] = p.log[x.day] || { w: 0, r: 0, g: 0, full: false };
  change(x, l); l.full = l.full || allDone(todo(p, x));
  saveProgram(p);
}
/** En retard : deux des quatre dernières séances manquées, ou nettement plus de mots par jour que prévu. */
function progLate(p, x) {
  const t = dayKey(), last = progDates(p).filter(d => d < t).slice(-4);
  return last.filter(d => !p.log[d]).length > 1 || x.learn.length > 1.4 * (p.rate || 40) + 1;
}

// ───────── Textes et dessins
const longDate = (k, year) => dayAt(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });
const pl = (n, one, many) => `${n} ${n > 1 ? many || one + 's' : one}`;
const BOOK = '<svg class="li book" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M11.2 6C9 4.300 5.800 3.900 2.600 4.300a.9.9 0 0 0-.8.9v12.900c0 .5.5.9 1 .9 3-.3 6 .1 8.400 1.700zM12.800 6c2.200-1.700 5.400-2.100 8.600-1.700.5.1.8.5.8.9v12.900c0 .5-.5.9-1 .9-3-.3-6 .1-8.400 1.700z"/></svg>';
const LV_NAME = { easy: 'facile', medium: 'moyen', hard: 'difficile' };
function stepList(p, x) {
  const d = todo(p, x), out = [];
  if (x.learn.length) out.push({ k: 'learn', icon: listIcon('⚡'), done: !d.learn.length, name: `${pl(x.learn.length, 'nouveau mot', 'nouveaux mots')}`, sub: 'Apprendre' });
  if (x.review.length) {
    const all = new Map(progCards(p).map(c => [c.card.id, c])), m = new Set(x.review.filter(id => all.has(id)).map(id => modeFor(all.get(id).p.box, all.get(id).card.ex)));
    out.push({ k: 'review', icon: listIcon('🎯'), done: !d.review.length, name: `${pl(x.review.length, 'mot')} à consolider`,
      sub: d.review.length ? [['choice', 'QCM'], ['cards', 'cartes'], ['typing', 'écrire'], ['listening', 'dictée']].filter(([k]) => m.has(k)).map(([, n]) => n).join(', ') : '' });
  }
  if (x.gram.length) out.push({ k: 'gram', icon: BOOK, done: !d.gram.length, name: `${pl(x.gram.length, 'série')} de grammaire`,
    sub: [...new Set(x.gram.map(g => (lessonOf(g.l) || {}).title))].filter(Boolean).join(', ') });
  return out;
}
const stepRows = steps => { const now = steps.findIndex(s => !s.done); return steps.map((s, i) => `<div class="pg-step ${s.done ? 'done' : i === now ? 'now' : ''}"><i>${s.done ? '✓' : ''}</i>${s.icon}<span><b>${s.name}</b>${s.sub ? ' · ' + esc(s.sub) : ''}</span></div>`).join(''); };

// ───────── Tuile d'accueil
function programTile() {
  if (!S.decks.length) return '';
  const p = program();
  if (!p) return `<div class="card pg-new"><img src="${face('thinking')}" alt=""><div class="grow"><b>Programme d'entraînement</b>
    <p class="muted small">Choisis ce que tu veux savoir et pour quand. Je prépare tes exercices de chaque jour.</p></div>
    <button class="pg-btn" onclick="openDraft()">Créer mon programme</button></div>`;
  const head = (sub, tag, f) => `<button class="pg-head" onclick="go({name:'program'})"><span class="row"><b class="grow">Mon programme</b>${tag}<span class="chev">›</span></span>
    <span class="muted small">${sub}</span><span class="track pg-track"><i style="width:${Math.round(100 * f)}%"></i></span></button>`;
  if (p.test && p.test.done) return `<div class="card pg">${head(`Test final du ${dayAt(p.test.done).toLocaleDateString('fr-CH', { day: 'numeric', month: 'long' })}`, `<span class="pg-tag">${p.test.ok}/${p.test.qs.length}</span>`, 1)}
    <button class="pg-btn" onclick="openDraft()">Nouveau programme</button></div>`;
  if (testDay(p)) {
    const n = p.test ? p.test.ans.length : 0;
    return `<div class="card pg">${head('Toutes les séances sont passées', '<span class="pg-tag test">Test final</span>', 1)}
      <p class="small pg-p">Environ 40 questions : QCM, écrire, dictée et grammaire. Pas d'aide, la correction vient à la fin.</p>
      <button class="pg-btn" onclick="openTest()">${n ? `Continuer le test · ${n}/${p.test.qs.length}` : 'Passer le test'}</button></div>`;
  }
  const dates = progDates(p), t = dayKey(), x = todayPlan(p), d = todo(p, x), off = !dates.includes(t), i = dates.filter(k => k <= t).length;
  const next = dates.find(k => k > t), done = allDone(d), begun = p.today && p.today.day === t && p.log[t], after = next ? `Prochaine séance ${next === addDays(t, 1) ? 'demain' : longDate(next)}.` : `Prochaine étape : le test, ${longDate(p.end)}.`;
  const tag = progLate(p, x) ? '<span class="pg-tag late">Un peu de retard</span>' : '<span class="pg-tag">Dans les temps</span>';
  const top = head(`${off ? pl(dates.length, 'séance') : `Séance ${i} sur ${dates.length}`} · test le ${dayAt(p.end).toLocaleDateString('fr-CH', { day: 'numeric', month: 'long' })}`, tag, dates.filter(k => k < t || k === t && done).length / Math.max(1, dates.length));
  if (off && !begun) return `<div class="card pg">${top}<p class="small pg-p">Pas de séance aujourd'hui. ${after}</p><button class="pg-btn soft" onclick="runProgram()">M'entraîner quand même · ${d.min} min</button></div>`;
  return `<div class="card pg">${top}${stepRows(stepList(p, x))}
    ${done ? `<p class="small pg-p"><b>Séance terminée.</b> ${after}</p>` : `<button class="pg-btn" onclick="runProgram()">${begun ? `Continuer · encore ${d.min} min` : `Commencer · ${d.min} min`}</button>`}</div>`;
}

// ───────── Créer ou modifier
let goals = null;
const WEEK = ['L', 'M', 'M', 'J', 'V', 'S', 'D'], WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
function openDraft(edit) {
  const p = edit && program();
  goals = p ? { ...JSON.parse(JSON.stringify(p)), weeks: 0, tab: 'lists', edit: true }
    : { decks: [], lessons: [], start: dayKey(), weeks: 4, end: addDays(dayKey(), 28), days: [1, 2, 3, 4, 5, 6], series: {}, tab: 'lists' };
  go({ name: 'draft' });
}
const toggle = (l, x) => l.includes(x) ? l.filter(y => y !== x) : [...l, x];
function setDraft(k, v) {
  if (k === 'weeks') { goals.weeks = v; goals.end = addDays(dayKey(), 7 * v); }
  else if (k === 'end') { if (v > dayKey()) { goals.weeks = 0; goals.end = v; } else toast('Choisis une date à venir'); }
  else if (k === 'days') goals.days = toggle(goals.days, v).sort();
  else if (k === 'tab') goals.tab = v;
  else goals[k] = toggle(goals[k], v);
  const at = $('#picks') ? $('#picks').scrollTop : 0;
  render();
  if (k !== 'tab' && $('#picks')) $('#picks').scrollTop = at;   // la liste reste où elle était
}
const known = d => d.cards.length ? Math.round(100 * d.cards.filter(c => prog(c.id).box >= KNOWN).length / d.cards.length) : 0;
/** L'estimation part d'aujourd'hui, même pour un programme déjà commencé. */
const draftNow = () => ({ ...goals, start: dayKey() });
function draftView() {
  const g = goals, e = estimate(draftNow()), some = g.decks.length + g.lessons.length > 0, ready = some && e.n > 0;
  const tick = (on, click, icon, name, sub) => `<button class="pg-pick ${on ? 'on' : ''}" role="checkbox" aria-checked="${on}" onclick="${click}"><i>${on ? '✓' : ''}</i>${icon}<span class="grow"><b>${esc(name)}</b><small>${sub}</small></span></button>`;
  const list = g.tab === 'lists' ? S.decks.filter(d => d.cards.length).map(d => tick(g.decks.includes(d.id), `setDraft('decks','${d.id}')`, listIcon(d.emoji), d.name, `${pl(d.cards.length, 'mot')} · ${known(d)} % acquis`))
    : GRAMMAR.map(l => tick(g.lessons.includes(l.id), `setDraft('lessons','${l.id}')`, BOOK, l.title, `9 séries · ${Math.round(100 * gramDone(l) / l.items.length)} % réussi`));
  const custom = !g.weeks, parts = [e.words ? pl(e.words, 'mot') : '', g.lessons.length ? pl(g.lessons.length, 'chapitre') : ''].filter(Boolean).join(', ');
  return `<div class="topbar"><button class="back" onclick="goals=null;go({name:'${g.edit ? 'program' : 'home'}'})">‹ ${g.edit ? 'Mon programme' : 'Accueil'}</button></div>
    <h1>${g.edit ? 'Modifier' : 'Nouveau programme'}</h1>
    <h3>1. Ce que je veux savoir</h3>
    <div class="pg-chips"><button class="${g.tab === 'lists' ? 'on' : ''}" onclick="setDraft('tab','lists')">Listes · ${g.decks.length}</button><button class="${g.tab === 'gram' ? 'on' : ''}" onclick="setDraft('tab','gram')">Grammaire · ${g.lessons.length}</button></div>
    <div class="pg-picks" id="picks">${list.join('')}</div>
    <h3>2. Pour quand</h3>
    <div class="pg-chips">${[1, 2, 4].map(w => `<button class="${g.weeks === w ? 'on' : ''}" onclick="setDraft('weeks',${w})">${w} sem.</button>`).join('')}
      <label class="${custom ? 'on' : ''}">${custom ? dayAt(g.end).toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' }) : 'Date'}<input type="date" aria-label="Date du test" min="${addDays(dayKey(), 1)}" value="${g.end}" onchange="if(this.value)setDraft('end',this.value)"></label></div>
    <p class="muted small pg-p">Test le ${longDate(g.end, true)}</p>
    <h3>3. Mes jours</h3>
    <div class="pg-days">${WEEK.map((d, i) => `<button class="${g.days.includes(i + 1) ? 'on' : ''}" aria-pressed="${g.days.includes(i + 1)}" aria-label="${WEEKDAYS[i]}" onclick="setDraft('days',${i + 1})">${d}</button>`).join('')}</div>
    <div class="card pg-sum ${ready && e.min > 30 ? 'heavy' : ''}">${ready ? `<b>Environ ${e.min} min par jour</b><p>${parts} · ${pl(e.n, 'séance')}${e.fresh ? ` · ${e.per} ${e.per > 1 ? 'nouveaux mots' : 'nouveau mot'} par jour${e.cons ? ', puis consolidation' : ''}` : ''}</p>${e.min > 30 ? '<p><b>C\'est beaucoup.</b> Coche moins de listes, ou prends plus de temps.</p>' : ''}`
      : `<b>${some ? 'Aucune séance avant le test' : 'Coche au moins une liste ou un chapitre'}</b><p>${some ? 'Ajoute des jours, ou choisis une date plus lointaine.' : 'Je calcule ensuite le temps qu\'il te faut chaque jour.'}</p>`}</div>
    <button class="pg-btn" ${ready ? '' : 'disabled'} onclick="saveDraft()">${g.edit ? 'Enregistrer' : 'Commencer'}</button>
    ${g.edit ? '<button class="ghost pg-del" onclick="dropProgram()">Arrêter ce programme</button>' : ''}`;
}
function saveDraft() {
  const { tab, weeks, edit, ...g } = goals, now = new Date().toISOString();
  g.rate = estimate(draftNow()).per || 0;
  clearLearn('program'); planned = null; goals = null;
  // Modifié : ce qui est déjà fait reste compté, la séance du jour est recalculée.
  if (edit) saveProgram({ ...g, today: null, test: null });
  else saveProgram({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), ...g, created: now, updated: now, log: {}, today: null, test: null });
  toast(edit ? 'Programme modifié' : 'Programme prêt'); go({ name: 'home' });
}
function dropProgram() {
  if (!confirm('Arrêter ce programme ? Tes progrès sur les mots et la grammaire restent.')) return;
  const p = program(); clearLearn('program'); goals = null; planned = null;
  if (p) saveProgram({ ...p, gone: true });
  go({ name: 'home' });
}

// ───────── Voir le programme
function programView() {
  const p = program(); if (!p) return homeView();
  if (p.test && p.test.done) return testResult(p);
  const t = dayKey(), dates = progDates(p), load = l => l ? l.w * 3 + l.r + l.g * 12 : 0, top = Math.max(1, ...dates.map(d => load(p.log[d])));
  const bars = dates.map(d => { const l = p.log[d], h = l ? 45 + 55 * load(l) / top : d < t ? 12 : 60;
    return `<i class="${l ? 'ok' : ''} ${d === t ? 'now' : ''}" style="height:${h}%" title="${longDate(d)}"></i>`; }).join('');
  const row = (icon, name, n, of, unit) => `<div class="pg-row">${icon}<span class="name">${esc(name)}</span><span class="track"><i style="width:${of ? 100 * n / of : 0}%"></i></span><small>${n}/${of} ${unit}</small></div>`;
  const rows = S.decks.filter(d => p.decks.includes(d.id)).map(d => row(listIcon(d.emoji), d.name, d.cards.filter(c => prog(c.id).box >= KNOWN).length, d.cards.length, 'mots'))
    .concat(progLessons(p).map(l => row(BOOK, l.title, gCount(p, l.id), 9, 'séries')));
  return `<div class="topbar"><button class="back" onclick="go({name:'home'})">‹ Accueil</button><span class="grow"></span><button class="back" onclick="openDraft(true)">Modifier</button></div>
    <h1>Mon programme</h1><p class="muted small pg-p">Séance ${Math.min(dates.length, Math.max(1, dates.filter(k => k <= t).length))} sur ${dates.length} · test le ${longDate(p.end)}</p>
    <div class="card"><div class="pg-bars">${bars}<i class="test" title="Test final"></i></div>
      <div class="pg-legend"><span class="ok">fait</span><span class="now">aujourd'hui</span><span>à venir</span><span class="test">test</span></div></div>
    <h3>Où j'en suis</h3><div class="card">${rows.join('')}<p class="muted small pg-note">Un mot est acquis quand tu l'as retrouvé trois jours différents. Une série de grammaire compte à partir de ${PASS} %.</p></div>`;
}

// ───────── Séance du jour : trois étapes à la suite
function runProgram() {
  const p = program(); if (!p) return go({ name: 'home' });
  if (!p.today || p.today.day !== dayKey()) { const x = todayPlan(p); if (S.learn.program) clearLearn('program'); p.today = x; saveProgram(p); }
  const x = p.today, d = todo(p, x);
  if (d.learn.length) return openLearn('program');
  if (d.review.length) return startReview(progCards(p).filter(c => d.review.includes(c.card.id)).sort((a, b) => d.review.indexOf(a.card.id) - d.review.indexOf(b.card.id)));
  if (d.gram.length) {
    const g = d.gram[0]; x.gdone = x.gram.indexOf(g);
    startGram(g.l, g.r, g.n, g.v); gram.prog = true; return renderGram();
  }
  go({ name: 'home' });
}
function startReview(list, errors) {
  const items = list.map(({ card, deck, p, mode }) => { const m = mode || modeFor(p.box, card.ex); return { deck: deck.id, card, mode: m, rev: m === 'choice' || m === 'listening' }; });
  session = { prog: true, errors, deckId: null, mode: items[0].mode, queue: items, i: 0, grades: [], retried: new Set(), correct: 0, inARow: 0, mood: null, excl: '', state: {} };
  view = { name: 'session' }; prepare(); render(); window.scrollTo(0, 0);
}
/** Mot de la 2e étape : fini s'il est juste, ou raté deux fois (il reviendra demain). */
function progWord(id, over) {
  const p = program(); if (!p || !p.today || session.errors) return;
  progressToday(p, (x, l) => { if (over && !x.seen.includes(id)) { x.seen.push(id); l.r++; } });
}
function progLearnt() {
  const p = program(); if (!p || !p.today || p.today.learnt) return;
  progressToday(p, (x, l) => { x.learnt = true; l.w += x.learn.length; });
}
function progSeries(g) {
  const p = program(); if (!p || !p.today || g.errors || g.saved) return;
  g.saved = true;
  const first = g.results.slice(0, g.first), pct = Math.round(100 * first.filter(Boolean).length / Math.max(1, first.length));
  progressToday(p, (x, l) => { if (g.rule == null) { const k = gKey(g.l.id, g.level.id, g.series); p.series[k] = Math.max(pct, p.series[k] ?? 0); } x.gdone++; l.g++; });
}
/** En-tête commun des trois étapes. */
function progHead(close, frac, errors) {
  if (errors) return `<div class="row pg-top"><button class="close" onclick="${close}" aria-label="Fermer">✕</button><span class="grow"></span><span class="muted small">Mes erreurs</span></div><div class="track pg-track"><i style="width:${100 * frac}%"></i></div>`;
  const p = program(), steps = p && p.today ? stepList(p, p.today) : [], n = steps.length || 1, at = steps.findIndex(s => !s.done), k = at < 0 ? n : at;
  return `<div class="row pg-top"><button class="close" onclick="${close}" aria-label="Fermer">✕</button><span class="grow"></span><span class="muted small">${at < 0 ? 'Séance terminée' : `Étape ${k + 1} sur ${n}`}</span></div>
    <div class="track pg-track"><i style="width:${Math.min(100, 100 * (k + frac) / n)}%"></i></div>`;
}
const ASK = { choice: 'Velg riktig ord!', cards: 'Husker du?', typing: 'Skriv ordet!', listening: 'Skriv det du hører!' };
function progAsk(it) {
  const s = session, last = prog(it.card.id).last, n = last ? dayGap(dayKey(new Date(last)), dayKey()) : 0, after = s.afterCard;
  return `<div class="pg-ask"><img src="${after ? s.face : face('tip')}" alt=""><div class="card"><b>${esc(after ? s.excl : ASK[it.mode])}</b><small>${last ? n > 1 ? `Vu il y a ${n} jours` : n ? 'Vu hier' : 'Vu aujourd\'hui' : ''}</small></div></div>`;
}
function progWhy(it) {
  if (session.errors) return '';
  const p = prog(it.card.id), known = dayKey(new Date(p.last || 0)) < program().start && p.box >= KNOWN;
  const why = p.lapses && p.box === 0 ? 'Raté la dernière fois : on le reprend en QCM.' : { choice: 'Encore fragile : on commence par un QCM.', cards: 'Appris récemment : essaie de le retrouver sans proposition.',
    typing: 'Déjà retrouvé de mémoire : on passe à l\'écrit.', listening: 'Bien ancré : maintenant, à l\'oreille.' }[it.mode];
  const days = INTERVALS[Math.min(MAXBOX, p.box + 1)];
  return `<div class="card pg-why"><b>Pourquoi ce mot aujourd'hui ?</b><p>${known ? 'Déjà acquis : simple contrôle, pour ne pas l\'oublier.' : why} S'il est juste, il revient ${days === 1 ? 'demain' : days === 7 ? 'dans une semaine' : days === 15 ? 'dans deux semaines' : `dans ${days} jours`}. Sinon, demain.</p></div>`;
}
/** Entre deux étapes, et à la fin de la séance. */
function stepDone(line) {
  const p = program(); if (!p || !p.today) return '';
  const steps = stepList(p, p.today), d = todo(p, p.today), over = allDone(d), next = progDates(p).find(k => k > dayKey());
  return `<div class="summary"><img src="${face(over ? 'cool' : 'happy')}" alt=""><h1>${over ? 'Bra jobba! Det var alt for i dag!' : 'Bra jobba! Videre!'}</h1>${line ? `<p class="muted">${line}</p>` : ''}
    <div class="card pg-steps">${stepRows(steps)}</div>
    ${over ? `<p class="muted small">${next ? `Prochaine séance : ${longDate(next)}.` : `Prochaine étape : le test, ${longDate(p.end)}.`}</p>` : ''}
    <div class="actions">${over ? '<button class="primary" onclick="leaveProgram()">Terminer</button>' : `<button class="secondary" onclick="leaveProgram()">Plus tard</button><button class="primary" onclick="nextStep()">Continuer · ${d.min} min</button>`}</div></div>`;
}
function leaveProgram() { stopVoice(); session = learn = gram = null; errorSteps = []; go({ name: 'home' }); sync(true); }
function nextStep() { stopVoice(); session = learn = gram = null; runProgram(); }

// ───────── Test final
const TEST_KINDS = { choice: 'QCM', typing: 'écrire', listening: 'dictée', gram: 'grammaire' };
function makeTest(p) {
  const words = shuffle(progCards(p)), lessons = progLessons(p), qs = [];
  // Un mot par liste à tour de rôle : chaque liste est représentée.
  const by = p.decks.map(id => words.filter(x => x.deck.id === id)), order = [];
  for (let i = 0; order.length < words.length; i++) by.forEach(l => { if (l[i]) order.push(l[i]); });
  const nw = Math.min(order.length, lessons.length ? 28 : 40), ng = lessons.length ? Math.min(40 - nw, nw ? 12 + Math.max(0, 28 - nw) : 40) : 0;
  const kinds = Array.from({ length: nw }, (_, i) => i < Math.round(nw * .36) ? 'choice' : i < Math.round(nw * .72) ? 'typing' : 'listening');
  // Fausses réponses : d'abord des mots de la même liste, moins faciles à écarter.
  const pool = [...new Set(S.decks.flatMap(d => d.cards.map(c => c.no)))], mixed = shuffle(kinds);
  const wrong = (deck, no) => { const own = shuffle([...new Set(deck.cards.map(c => c.no))].filter(x => x !== no)); return (own.length >= 3 ? own : [...own, ...shuffle(pool.filter(x => x !== no && !own.includes(x)))]).slice(0, 3); };
  order.slice(0, nw).forEach(({ card, deck }, i) => {
    const k = mixed[i];
    qs.push({ k, id: card.id, s: deck.id, ...(k === 'choice' ? { o: shuffle([...wrong(deck, card.no), card.no]) } : {}) });
  });
  const used = new Set();
  for (let i = 0; i < ng; i++) {
    const l = lessons[i % lessons.length], turn = Math.floor(i / lessons.length), v = ['medium', 'hard', 'easy'][(turn + i) % 3];
    const e = shuffle(l.items.filter(e => e.v === v && e.r === turn % l.parts.length && !used.has(e.id)))[0] || shuffle(l.items.filter(e => !used.has(e.id)))[0];
    if (!e) continue;
    used.add(e.id);
    qs.push({ k: 'gram', id: e.id, s: l.id, v: e.v, ...(e.v === 'easy' ? { o: shuffle([e.s, ...shuffle(wrongSentences(e)).slice(0, 2)]) } : e.v === 'medium' ? { o: shuffle([...e.w, ...e.d]) } : {}) });
  }
  return { qs: shuffle(qs), ans: [], done: null, ok: 0 };
}
/** La question complète : le mot ou la phrase, l'énoncé et la réponse attendue. */
function testItem(q) {
  if (q.k === 'gram') { const l = lessonOf(q.s), e = l && l.items.find(e => e.id === q.id); return e && { e, l, ask: e.fr, want: e.s, subject: l.title }; }
  for (const d of S.decks) { const c = d.cards.find(c => c.id === q.id); if (c) return { card: c, deck: d, ask: c.fr, want: q.k === 'listening' ? (c.ex || '').trim() || c.no : c.no, subject: d.name }; }
  return null;
}
let test = null;
function openTest() {
  const p = program(); if (!p) return;
  if (!p.test) { p.test = makeTest(p); saveProgram(p); }
  if (!p.test.qs.length) return toast('Rien à tester : les listes du programme sont vides');
  test = { picked: [], typed: '' }; view = { name: 'test' }; skipGone(p); render(); window.scrollTo(0, 0);
}
/** Mot supprimé entre-temps : la question est retirée du test. */
function skipGone(p) { const t = p.test; t.qs = t.qs.filter((q, i) => i < t.ans.length || testItem(q)); if (t.ans.length >= t.qs.length && !t.done) finishTest(p); }
function answerTest(text, giveUp) {
  const p = program(), t = p.test, q = t.qs[t.ans.length], x = testItem(q);
  if (!giveUp && !String(text).trim()) return;
  const whole = q.k === 'gram' || q.k === 'listening' && !!(x.card.ex || '').trim();
  const r = giveUp ? 'wrong' : q.k === 'choice' || q.k === 'gram' && q.v === 'easy' ? (text === x.want ? 'exact' : 'wrong')
    : q.k === 'gram' && q.v === 'medium' ? (text.toLowerCase() === x.e.w.join(' ').toLowerCase() ? 'exact' : 'wrong') : check(text, x.want, whole);
  if (!t.ans.length) countActivity({}, '');
  t.ans.push({ t: giveUp ? '' : text, r });
  test = { picked: [], typed: '' }; stopVoice();
  if (t.ans.length >= t.qs.length) finishTest(p);
  saveProgram(p); render(); window.scrollTo(0, 0);
}
function finishTest(p) {
  const t = p.test; t.done = dayKey(); t.ok = t.ans.filter(a => a.r !== 'wrong').length;
  // Les réponses du test comptent aussi dans la mémoire de chaque mot : une erreur revient dès demain.
  t.qs.forEach((q, i) => { const x = testItem(q), r = t.ans[i].r; if (!x) return; if (q.k === 'gram') recordGram(gramKey(q.id, q.v), r !== 'wrong'); else record(x.card, x.deck.id, GRADE_OF[r]); });
  test = null; view = { name: 'program' };
}
function testView() {
  const p = program(), t = p && p.test; if (!t || t.done || !test) return homeView();
  const i = t.ans.length, q = t.qs[i], x = testItem(q), n = t.qs.length;
  const line = q.k === 'choice' ? 'Choisis la traduction' : q.k === 'typing' ? 'Écris en norvégien' : q.k === 'listening' ? 'Écris ce que tu entends'
    : q.v === 'easy' ? 'Quelle phrase est correcte ?' : q.v === 'medium' ? (x.e.d.length ? 'Choisis le bon mot' : 'Remets les mots dans l\'ordre') : 'Traduis la phrase';
  const words = s => s.split(' ').filter(Boolean).map(w => `<span>${esc(w)}</span>`).join('');
  let h = q.k === 'listening' ? `<div class="card prompt"><div class="listen"><button aria-label="Écouter" onclick="say(${esc(JSON.stringify(x.want))})">${SPK}</button><button class="slow" aria-label="Écouter lentement" onclick="say(${esc(JSON.stringify(x.want))},true)">${TURTLE}</button></div></div>`
    : q.k === 'gram' && q.v === 'medium' ? `<div class="card gr-gap"><div class="gr-flow">${words(x.e.b)}${x.e.w.map((_, k) => `<button class="gr-slot" ${test.picked[k] == null ? 'disabled' : `onclick="test.picked.splice(${k},1);render()"`}>${esc(q.o[test.picked[k]] ?? '')}</button>`).join('')}${words(x.e.a)}</div><div class="muted">${esc(x.ask)}</div></div>`
    : `<div class="card prompt"><div class="${q.k === 'gram' ? 'pg-sentence' : 'word'}">${esc(x.ask)}</div></div>`;
  const quit = `<button class="secondary" onclick="answerTest('',true)">Je ne sais pas</button>`;
  if (q.k === 'choice' || q.v === 'easy') h += `<div class="options">${q.o.map((o, k) => `<button class="opt" onclick="answerTest(program().test.qs[${i}].o[${k}])">${esc(o)}</button>`).join('')}</div><div class="actions">${quit}</div>`;
  else if (q.v === 'medium') h += `<div class="gr-tiles">${q.o.map((o, k) => `<button ${test.picked.includes(k) ? 'class="used" disabled' : ''} onclick="if(test.picked.length<${x.e.w.length}){test.picked.push(${k});render()}">${esc(o)}</button>`).join('')}</div>
      <div class="actions">${quit}<button class="primary" ${test.picked.length < x.e.w.length ? 'disabled' : ''} onclick="answerTest(test.picked.map(k=>program().test.qs[${i}].o[k]).join(' '))">Valider</button></div>`;
  else h += `<input id="answer" class="field" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Ta réponse…" onkeydown="if(event.key==='Enter'){event.preventDefault();answerTest(this.value)}">
      <div class="gr-chars">${['æ', 'ø', 'å'].map(c => `<button onpointerdown="event.preventDefault()" onclick="typeChar('${c}')">${c}</button>`).join('')}</div>
      <div class="actions">${quit}<button class="primary" onclick="answerTest($('#answer').value)">Valider</button></div>`;
  return `<div class="session"><div class="row pg-top"><button class="close" onclick="test=null;go({name:'home'})" aria-label="Fermer">✕</button><b class="grow">Test final</b><span class="muted small">${i + 1}/${n}</span></div>
    <div class="track pg-track"><i style="width:${100 * i / n}%"></i></div><div class="gr-ask">${line}</div>${h}</div>`;
}
function testResult(p) {
  const t = p.test, n = t.qs.length, rate = Math.round(100 * t.ok / n), miss = t.qs.map((q, i) => ({ q, i, a: t.ans[i] })).filter(x => x.a.r === 'wrong' && testItem(x.q));
  const sum = pick => t.qs.reduce((m, q, i) => { const k = pick(q), v = m.get(k) || [0, 0]; m.set(k, [v[0] + (t.ans[i].r !== 'wrong' ? 1 : 0), v[1] + 1]); return m; }, new Map());
  const place = id => [...p.decks, ...p.lessons].indexOf(id), subjects = [...sum(q => q.s)].sort((a, b) => place(a[0]) - place(b[0])).map(([id, [ok, of]]) => { const d = S.decks.find(d => d.id === id), l = lessonOf(id), r = Math.round(100 * ok / of);
    return `<div class="pg-row">${d ? listIcon(d.emoji) : BOOK}<span class="name">${esc(d ? d.name : l ? l.title : 'Liste supprimée')}</span><span class="track"><i style="width:${r}%;background:${rateColor(r)}"></i></span><small>${r} %</small></div>`; }).join('');
  const kinds = sum(q => q.k), [mood, title] = rate >= 80 ? ['cool', 'Fantastisk! En ekte vikinghøvding!'] : rate >= 50 ? ['happy', 'Bra jobba!'] : ['sad', 'Skal vi øve litt til?'];
  return `<div class="topbar"><button class="back" onclick="go({name:'home'})">‹ Accueil</button></div>
    <div class="pg-score"><img src="${face(mood)}" alt=""><span class="muted small">Test final</span><b>${t.ok}/${n}</b><strong>${title}</strong></div>
    <div class="card">${subjects}</div>
    <div class="card pg-kinds">${Object.keys(TEST_KINDS).filter(k => kinds.has(k)).map(k => `<span><b>${kinds.get(k).join('/')}</b><small>${TEST_KINDS[k]}</small></span>`).join('')}</div>
    ${miss.length ? `<button class="pg-btn" onclick="reviewErrors()">Revoir ${miss.length > 1 ? `mes ${miss.length} erreurs` : 'mon erreur'}</button>` : ''}
    <button class="pg-btn soft" onclick="openDraft()">Nouveau programme</button>
    ${miss.length ? `<h3>Correction</h3><div class="card pg-miss">${miss.map(({ q, i, a }) => { const x = testItem(q), free = q.k === 'typing' || q.k === 'listening' || q.v === 'hard';
      return `<div><small>${esc(x.subject)} · ${TEST_KINDS[q.k]}</small><div>${esc(x.ask)}</div>${a.t ? `<s>${esc(a.t)}</s>` : ''}<div class="row"><b class="grow">${esc(x.want)}</b>${speakBtn(x.want)}</div>${x.e ? `<p class="muted small">${md(x.e.why)}</p>` : ''}
        ${free && a.t ? `<button class="ghost" onclick="testRight(${i})">J'avais juste</button>` : ''}</div>`; }).join('')}</div>` : ''}`;
}
function testRight(i) {
  const p = program(), t = p.test, q = t.qs[i], x = testItem(q);
  t.ans[i].r = 'exact'; t.ok++;
  if (q.k === 'gram') recordGram(gramKey(q.id, q.v), true, true); else record(x.card, x.deck.id, 3, true);
  saveProgram(p); render();
}
/** Les erreurs du test : les mots dans le même exercice, puis les phrases de grammaire, chapitre par chapitre. */
let errorSteps = [];
function reviewErrors() {
  const t = program().test, miss = t.qs.filter((q, i) => t.ans[i].r === 'wrong').map(q => ({ q, x: testItem(q) })).filter(m => m.x);
  const words = miss.filter(m => m.x.card).map(m => ({ card: m.x.card, deck: m.x.deck, p: prog(m.x.card.id), mode: m.q.k })), groups = new Map();
  miss.filter(m => m.x.e).forEach(m => { const k = m.q.s + m.q.v; groups.set(k, [...(groups.get(k) || []), m.x]); });
  errorSteps = [...(words.length ? [() => startReview(words, true)] : []), ...[...groups.values()].map(xs => () => {
    startGram(xs[0].l.id, null, 0, xs[0].e.v); Object.assign(gram, { series: null, queue: xs.map(x => x.e), prog: true, errors: true }); prepareGram(); renderGram(); })];
  nextError();
}
function nextError() {
  const f = errorSteps.shift(); stopVoice(); session = gram = null;
  if (f) return f();
  go({ name: 'program' }); sync(true);
}
const errorDone = () => `<div class="summary"><img src="${face('happy')}" alt=""><h1>${errorSteps.length ? 'Bra jobba! Videre!' : 'Bra jobba!'}</h1>
  <div class="actions"><button class="primary" onclick="nextError()">${errorSteps.length ? 'Continuer' : 'Terminer'}</button></div></div>`;
