'use strict';
// Mode « Apprendre » (comme sur le Mac) : séries de 7 mots, chacune en QCM, puis cartes, puis écriture.
// L'état de la série est synchronisé : on reprend sur l'iPhone là où on s'est arrêté sur le Mac, et inversement.

const BATCH = 7, LEARNED = 3, PHASES = ['QCM', 'Cartes', 'Écrire'];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ───────── État d'une série (même structure que LearnProgress sur le Mac)
function lpNew(key, direction, ids) {
  const now = new Date().toISOString();
  const order = shuffle(ids);
  const p = { key, direction, order, stages: Object.fromEntries(order.map(id => [id, 0])), batch: [], batchNumber: 0, phase: 0,
    queue: [], started: now, updated: now, answered: 0, correct: 0, betweenBatches: false };
  lpStartNextBatch(p); p.betweenBatches = false;
  return p;
}
const lpLearned = p => Object.values(p.stages).filter(v => v >= LEARNED).length;
const lpTotal = p => p.order.length;
const lpFinished = p => !p.batch.length && !p.queue.length && lpLearned(p) === lpTotal(p);
const lpCurrent = p => p.betweenBatches ? null : p.queue[0] || null;
const lpBatchCount = p => Math.ceil(lpTotal(p) / BATCH);
const lpFraction = p => lpTotal(p) ? Object.values(p.stages).reduce((a, v) => a + Math.min(v, LEARNED), 0) / (lpTotal(p) * LEARNED) : 1;
function lpAnswer(p, ok) {
  const id = lpCurrent(p); if (!id) return;
  p.queue.shift(); p.answered++; p.updated = new Date().toISOString();
  if (ok) { p.correct++; p.stages[id] = Math.max(p.stages[id] || 0, p.phase + 1); }
  else p.queue.splice(Math.min(2, p.queue.length), 0, id);
  if (!p.queue.length) lpAdvancePhase(p);
}
function lpAdvancePhase(p) {
  if (p.phase < 2 && p.batch.length) { p.phase++; p.queue = shuffle(p.batch); }
  else { p.batch = []; p.betweenBatches = lpLearned(p) < lpTotal(p); if (!p.betweenBatches) p.queue = []; }
}
function lpStartNextBatch(p) {
  const remaining = p.order.filter(id => (p.stages[id] || 0) < LEARNED);
  p.batch = remaining.slice(0, BATCH);
  if (!p.batch.length) { p.queue = []; p.betweenBatches = false; return; }
  p.batchNumber++;
  const minStage = Math.min(...p.batch.map(id => p.stages[id] || 0));
  p.phase = Math.min(minStage, 2);
  p.queue = shuffle(p.batch.filter(id => (p.stages[id] || 0) <= p.phase));
  p.betweenBatches = false; p.updated = new Date().toISOString();
}
function lpPrune(p, existing) {
  p.order = p.order.filter(id => existing.has(id));
  for (const id of Object.keys(p.stages)) if (!existing.has(id)) delete p.stages[id];
  p.batch = p.batch.filter(id => existing.has(id));
  p.queue = p.queue.filter(id => existing.has(id));
  if (!p.queue.length && !p.betweenBatches && !lpFinished(p)) lpAdvancePhase(p);
}

// ───────── Mots concernés et enregistrement
function learnLookup(key) {
  const decks = key === 'all' ? S.decks : S.decks.filter(d => d.id === key);
  const out = {};
  for (const d of decks) for (const c of d.cards) out[c.id] = { deck: d, card: c };
  return out;
}
const learnTitle = key => key === 'all' ? 'Toutes les listes' : ((d => d ? `${d.emoji ? d.emoji + ' ' : ''}${d.name}` : '')(S.decks.find(d => d.id === key)));
function saveLearn(p) {
  S.learn[p.key] = p; saveState();
  OUT = OUT.filter(x => !(x.kind === 'learn' && x.id === p.key));
  OUT.push({ kind: 'learn', id: p.key, data: p });
  saveOut(); flushSoon();
}
function clearLearn(key) {
  delete S.learn[key]; saveState();
  OUT = OUT.filter(x => !(x.kind === 'learn' && x.id === key));
  OUT.push({ kind: 'learn', id: key, del: true });
  saveOut(); flushSoon();
}
/** La série en cours la plus récemment travaillée (une seule). */
function lastLearn() {
  const list = Object.values(S.learn || {}).filter(p => !lpFinished(p) && (p.key === 'all' || S.decks.some(d => d.id === p.key)));
  return list.sort((a, b) => new Date(b.updated) - new Date(a.updated))[0] || null;
}
function learnStatus(key) {
  const p = (S.learn || {})[key];
  return p && !lpFinished(p) ? `En cours : ${lpLearned(p)}/${lpTotal(p)} mots acquis` : null;
}

// ───────── Tuiles
function resumeTile() {
  const p = lastLearn(); if (!p) return '';
  const pct = Math.round(lpFraction(p) * 100);
  return `<button class="card resume" onclick="openLearn('${p.key}')">
    <div class="row"><span class="play">▶</span><div class="grow"><div class="name">Reprendre la série</div>
      <div class="muted small">${esc(learnTitle(p.key))} · ${lpLearned(p)}/${lpTotal(p)} mots acquis</div></div>
      <span class="pct">${pct} %</span></div>
    <div class="track"><i style="width:${pct}%"></i></div></button>`;
}
function learnTile(key) {
  const st = learnStatus(key);
  return `<button class="mode learn" onclick="openLearn('${key}')"><i>🎓</i>
    <div><b>Apprendre</b><br><span>${st || 'QCM, puis cartes, puis écrire'}</span></div></button>`;
}

// ───────── Séance
let learn = null;
function openLearn(key) {
  audioCtx();
  const lookup = learnLookup(key), ids = Object.keys(lookup);
  if (!ids.length) return toast('Aucun mot dans cette liste');
  let p = S.learn[key] && !lpFinished(S.learn[key]) ? JSON.parse(JSON.stringify(S.learn[key])) : null;
  if (p) lpPrune(p, new Set(ids));
  if (!p || !lpTotal(p)) { p = lpNew(key, PREFS.dir, ids); saveLearn(p); }
  learn = { key, p, before: null, inARow: 0, reactions: 0, mood: null, excl: '', st: {} };
  view = { name: 'learn' };
  showLearnQuestion();
}
function showLearnQuestion() {
  const L = learn, p = L.p;
  L.st = {};
  const id = lpCurrent(p), lookup = learnLookup(L.key);
  if (id && lookup[id]) {
    const { deck, card } = lookup[id];
    const rev = p.direction === 'toNative' ? true : p.direction === 'mixed' ? Math.random() < .5 : false;
    L.q = { id, deck: deck.id, card, rev, phase: p.phase };
    if (p.phase === 0) {
      const ans = rev ? card.fr : card.no;
      let pool = [...new Set(Object.values(lookup).map(x => rev ? x.card.fr : x.card.no))];
      if (pool.length < 4) pool = [...new Set(S.decks.flatMap(d => d.cards.map(c => rev ? c.fr : c.no)))];
      L.st.options = shuffle([...shuffle(pool.filter(x => x !== ans)).slice(0, 3), ans]);
    }
    if (PREFS.auto && rev) setTimeout(() => say(card.no), 250);
  } else L.q = null;
  renderLearn(); window.scrollTo(0, 0);
}
const lq = () => learn.q;
const lPrompt = q => q.rev ? q.card.no : q.card.fr;
const lAnswer = q => q.rev ? q.card.fr : q.card.no;
function learnReact(ok) {
  const L = learn; L.reactions++;
  if (ok) {
    L.inARow++;
    if (L.inARow % 5 === 0) { L.mood = 'cool'; L.excl = `${L.inARow} på rad! Imponerende!`; }
    else { L.mood = 'happy'; L.excl = pick(LINES.happy); }
  } else {
    L.mood = L.inARow === 0 && L.reactions > 1 ? 'sad' : 'oops';
    L.excl = L.mood === 'sad' ? 'Oi oi oi… uflaks!' : pick(LINES.oops);
    L.inARow = 0;
  }
  L.face = face(L.mood);
}
function learnCommit(ok, g, advance) {
  const L = learn, q = L.q;
  L.before = JSON.parse(JSON.stringify(L.p));
  learnReact(ok);
  lpAnswer(L.p, ok);
  record(q.card, q.deck, g, false);
  persistLearn();
  if (advance) learnNext(); else renderLearn();
}
function persistLearn() { if (lpFinished(learn.p)) clearLearn(learn.key); else saveLearn(learn.p); }
function learnNext() { stopVoice(); showLearnQuestion(); }
function learnPick(i) {
  const q = lq(), o = learn.st.options[i], ok = o === lAnswer(q);
  learn.st.chosen = o;
  learnCommit(ok, ok ? 3 : 1, false);
  sayAll([q.rev ? '' : q.card.no, PREFS.auto ? q.card.ex : '']);
}
function learnReveal() {
  const q = lq(); learn.st.revealed = true; renderLearn();
  sayAll([q.rev ? '' : q.card.no, PREFS.auto ? q.card.ex : '']);
}
function learnCheck(giveUp) {
  const q = lq(), st = learn.st, f = $('#answer');
  st.typed = f ? f.value : '';
  if (!giveUp && !st.typed.trim()) return;
  st.giveUp = !!giveUp;
  st.result = giveUp ? 'wrong' : check(st.typed, lAnswer(q));
  learnCommit(st.result !== 'wrong', GRADE_OF[st.result], false);
  sayAll([q.rev ? '' : q.card.no, PREFS.auto ? q.card.ex : '']);
}
function learnAmend() {
  const L = learn, q = L.q;
  if (!L.before) return learnNext();
  L.p = L.before; lpAnswer(L.p, true);
  record(q.card, q.deck, 3, true);
  persistLearn(); learnNext();
}
function learnNextBatch() { lpStartNextBatch(learn.p); saveLearn(learn.p); showLearnQuestion(); }
function closeLearn() { const key = learn.key; stopVoice(); learn = null; go(key === 'all' ? { name: 'home' } : { name: 'deck', id: key }); sync(true); }

function renderLearn() {
  const L = learn, p = L.p, q = L.q, pct = Math.round(lpFraction(p) * 100);
  const head = `<div class="row"><button class="close" onclick="closeLearn()">✕</button>
    <div class="track grow"><i style="width:${pct}%"></i></div>
    <span class="muted small">${lpLearned(p)}/${lpTotal(p)}</span></div>
    <div class="muted small learn-sub">Série ${p.batchNumber}/${lpBatchCount(p)}${q ? ' · ' + PHASES[p.phase === undefined ? 0 : q.phase] : ''}</div>`;
  let body;
  if (lpFinished(p) || (!q && !p.betweenBatches)) {
    body = `<div class="summary"><img src="${face('cool')}" alt=""><h1>Fantastisk! Hele lista!</h1>
      <p class="muted">Du fortjener et skikkelig vikinggilde.</p>
      <div class="actions"><button class="primary" onclick="closeLearn()">Terminer</button></div></div>`;
  } else if (p.betweenBatches) {
    body = `<div class="summary"><img src="${face('love')}" alt=""><h1>Bra jobba! En serie til!</h1>
      <p class="muted">Ta en liten pause eller fortsett – du bestemmer.</p>
      <p class="small muted">Série ${p.batchNumber} terminée · prochaine série : ${Math.min(BATCH, lpTotal(p) - lpLearned(p))} mots, d'abord en QCM.</p>
      <div class="actions"><button class="secondary" onclick="closeLearn()">Pause</button><button class="primary" onclick="learnNextBatch()">Série suivante</button></div></div>`;
  } else body = learnBody(q);
  const reaction = L.mood && q && q.phase === 1 && !L.st.revealed ? `<div class="reaction"><img src="${L.face}" alt=""><b>${esc(L.excl)}</b></div>` : '<div class="reaction"></div>';
  $('#app').innerHTML = `<div class="session">${head}${reaction}${body}</div>`;
}
function learnCard(q, withAnswer) {
  const p = lPrompt(q);
  let h = `<div class="card prompt"><div class="lang">${q.rev ? 'Norvégien' : 'Français'}</div>
    <div class="word">${esc(p)} ${q.rev ? speakBtn(p) : ''}</div>`;
  if (withAnswer) {
    h += `<div class="answer">${esc(lAnswer(q))} ${q.rev ? '' : speakBtn(lAnswer(q))}</div>`;
    if (q.card.ex) h += `<div class="ex">${esc(q.card.ex)} ${speakBtn(q.card.ex)}</div>${q.card.exFr ? `<div class="exfr">${esc(q.card.exFr)}</div>` : ''}`;
  }
  return h + '</div>';
}
function learnFeedback(ok, q, note) {
  const L = learn;
  return `<div class="bubble"><img src="${L.face}" alt=""><div class="txt"><b>${esc(L.excl)}</b>${note ? `<span class="note">${esc(note)}</span><br>` : ''}
    ${ok ? `« ${esc(lAnswer(q))} » – det er riktig.` : `Husk: « ${esc(lAnswer(q))} ». Ordet kommer igjen litt senere.`}</div></div>`;
}
function learnBody(q) {
  const st = learn.st, ans = lAnswer(q);
  const cont = `<div class="actions"><button class="primary" onclick="learnNext()">Continuer</button></div>`;
  if (q.phase === 0) {
    const opts = st.options.map((o, i) => {
      const cls = st.chosen == null ? '' : o === ans ? 'good' : o === st.chosen ? 'bad' : '';
      return `<button class="opt ${cls}" ${st.chosen != null ? 'disabled' : ''} onclick="learnPick(${i})">${esc(o)}</button>`;
    }).join('');
    return learnCard(q, false) + `<div class="options">${opts}</div>` + (st.chosen != null ? learnFeedback(st.chosen === ans, q) + cont : '');
  }
  if (q.phase === 1) {
    if (!st.revealed) return learnCard(q, false) + `<div class="actions"><button class="primary" onclick="learnReveal()">Voir la réponse</button></div>`;
    return learnCard(q, true) + `<div class="actions">
      <button style="background:var(--red);color:#fff" onclick="learnCommit(false,1,true)">Je ne savais pas</button>
      <button style="background:var(--green);color:#fff" onclick="learnCommit(true,3,true)">Je savais</button></div>`;
  }
  const cls = !st.result ? '' : st.result === 'exact' ? 'good' : st.result === 'wrong' ? 'bad' : 'near';
  let h = learnCard(q, false) + `<input id="answer" class="field ${cls}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
    placeholder="Ta réponse…" value="${esc(st.typed || '')}" ${st.result ? 'disabled' : ''}
    onkeydown="if(event.key==='Enter'){event.preventDefault();learnCheck()}">`;
  if (!st.result) return h + `<div class="actions"><button class="secondary" onclick="learnCheck(true)">Je ne sais pas</button><button class="primary" onclick="learnCheck()">Vérifier</button></div>`;
  const ok = st.result !== 'wrong';
  h += learnFeedback(ok, q, NOTE[st.result]);
  if (q.card.ex) h += `<div class="card prompt" style="padding:14px"><div class="ex" style="margin:0">${esc(q.card.ex)} ${speakBtn(q.card.ex)}</div>${q.card.exFr ? `<div class="exfr">${esc(q.card.exFr)}</div>` : ''}</div>`;
  if (!ok && !st.giveUp) return h + `<div class="actions"><button class="secondary" onclick="learnAmend()">J'avais juste</button><button class="primary" onclick="learnNext()">Continuer</button></div>`;
  return h + cont;
}
