'use strict';
// Badges : des boucliers à gagner (bronze, argent, or). Le même calcul existe sur le Mac (App/Badges.swift) : changer l'un, c'est changer l'autre.
// Le Mac connaît tout l'historique : il envoie ses compteurs (S.meta.badges) ; on y ajoute ici ce qu'il n'a pas encore lu.
const BADGES = [
  { k: 'ild', g: 0, n: 'Ilden', t: [5, 15, 30], how: n => `Révise ${n} jours d'affilée`, got: n => `${n} jours d'affilée`, no: 'Bålet brenner! Godt jobba!' },
  { k: 'sol', g: 0, n: 'Midnattssolen', t: [5, 25, 100], how: n => `Atteins ton objectif du jour ${n} fois`, got: n => `${n} fois ton objectif du jour`, no: 'Sola går aldri ned for deg!' },
  { k: 'ravn', g: 0, n: 'Ravnen', t: [1], how: () => 'Reviens après une semaine de pause', got: () => "De retour après une pause", no: 'Velkommen hjem igjen!' },
  { k: 'roer', g: 0, n: 'Roeren', t: [3, 10, 25], how: n => `Travaille ${n} fois la même liste`, got: n => `${n} fois la même liste`, no: 'Du ror som en ekte viking!' },
  { k: 'skatt', g: 1, n: 'Skattkisten', t: [10, 100, 500], how: n => `Maîtrise ${n} mots`, got: n => `${n} mots maîtrisés`, no: 'For en skatt av ord!' },
  { k: 'bue', g: 1, n: 'Blinkskudd', t: [1, 10, 50], how: n => n > 1 ? `Termine ${n} séances sans faute, d'au moins 10 mots` : 'Termine une séance sans faute, d\'au moins 10 mots', got: n => n > 1 ? `${n} séances sans faute` : "Une séance sans faute", no: 'Midt i blinken!' },
  { k: 'kompass', g: 1, n: 'Oppdageren', t: [5, 15, 35], how: n => `Commence ${n} listes`, got: n => `${n} listes commencées`, no: 'Nye land i sikte!' },
  { k: 'skip', g: 1, n: 'Langskipet', t: [1, 5, 15], how: n => n > 1 ? `Maîtrise tous les mots de ${n} listes` : 'Maîtrise tous les mots d\'une liste', got: n => n > 1 ? `${n} listes maîtrisées en entier` : "Une liste maîtrisée en entier", no: 'Skipet er klart til avgang!' },
  { k: 'rune', g: 2, n: 'Runemesteren', t: [1, 3, 7], how: n => n > 1 ? `Termine ${n} chapitres de grammaire` : 'Termine un chapitre de grammaire', got: n => n > 1 ? `${n} chapitres de grammaire terminés` : "Un chapitre de grammaire terminé", no: 'Du kan tyde runene!' },
  { k: 'smed', g: 2, n: 'Smeden', t: [1, 3, 7], how: n => n > 1 ? `Réussis le niveau difficile de ${n} chapitres` : 'Réussis le niveau difficile d\'un chapitre', got: n => n > 1 ? `${n} chapitres réussis en difficile` : "Un chapitre réussi en difficile", no: 'Smi mens jernet er varmt!' },
  { k: 'horn', g: 2, n: 'Hornet', t: [1, 10, 50], how: n => n > 1 ? `Termine ${n} parties de jeu` : 'Termine une partie de jeu', got: n => n > 1 ? `${n} parties de jeu terminées` : "Une partie de jeu terminée", no: 'Blås i hornet!' },
  { k: 'hjelm', g: 2, n: 'Høvdingen', t: [1, 3, 10], how: n => n > 1 ? `Va au bout de ${n} programmes` : 'Va au bout d\'un programme, test compris', got: n => n > 1 ? `${n} programmes terminés` : "Un programme terminé", no: 'Hill høvdingen!' },
];
const BADGE_GROUPS = ['Régularité', 'Vocabulaire', 'Grammaire, jeux et programme'], METALS = ['', 'bronze', 'argent', 'or'];
const PERFECT_MIN = 10, PAUSE_DAYS = 8, WHOLE_MIN = 5;

// ───────── Calcul
const badgeEvents = () => [...S.events, ...OUT.filter(x => x.kind === 'event').map(x => x.data)];
function badgeValues() {
  const m = S.meta.badges; if (!m) return null;   // Mac pas encore à jour : pas de badges
  const v = { ...m.v }, ev = badgeEvents(), sum = k => ev.reduce((a, e) => a + (e[k] || 0), 0), up = (k, n) => { v[k] = Math.max(v[k] || 0, n); };
  // Jours travaillés ici depuis le dernier passage du Mac.
  const base = S.meta.days || {}, all = dayFigures(), goal = S.meta.goal || 20;
  let last = Object.keys(base).filter(k => base[k][0] > 0).sort().pop(), run = last ? S.meta.streak || 0 : 0;
  for (const k of [...new Set(ev.filter(e => e.reviewed > 0).map(e => e.day))].sort()) {
    const gap = last ? dayGap(last, k) : v.ild ? PAUSE_DAYS : 0;
    if (gap >= PAUSE_DAYS) up('ravn', 1);
    if (!last || gap > 0) { run = gap === 1 ? run + 1 : 1; last = k; }
    up('ild', run);
    const before = (base[k] || [0])[0];
    if (before < goal && all[k].words >= goal) v.sol = (v.sol || 0) + 1;
  }
  const times = { ...(S.meta.times || {}) };
  ev.forEach(e => { if (e.act && e.deck) times[e.deck] = (times[e.deck] || 0) + e.act; });
  up('roer', Math.max(0, ...Object.values(times)));
  const solid = d => d.cards.filter(c => prog(c.id).box >= 5).length;
  up('skatt', S.decks.reduce((a, d) => a + solid(d), 0));
  up('kompass', S.decks.filter(d => d.cards.some(c => prog(c.id).reviews > 0)).length);
  up('skip', S.decks.filter(d => d.cards.length >= WHOLE_MIN && solid(d) === d.cards.length).length);
  const done = list => list.length > 0 && list.every(gramOK), hard = l => l.items.filter(e => e.v === 'hard');
  up('rune', GRAMMAR.filter(l => done(l.items) && done(hard(l))).length);
  up('smed', GRAMMAR.filter(l => done(hard(l))).length);
  v.bue = (v.bue || 0) + sum('perfect');
  v.horn = (v.horn || 0) + sum('game');
  const p = S.program;
  if (p && !p.gone && p.test && p.test.done && !(m.prog || []).includes(p.id)) v.hjelm = (v.hjelm || 0) + 1;
  return v;
}
const badgeLevel = (b, n) => b.t.filter(x => n >= x).length;
/** Niveaux déjà annoncés, ici ou sur le Mac. Un badge gagné ne se perd jamais. */
function badgeSeen() {
  const out = { ...((S.meta.badges || {}).lv || {}) };
  for (const o of [JSON.parse(localStorage.getItem('nm.badges') || '{}'), ...badgeEvents().map(e => e.seen || {})]) for (const k in o) out[k] = Math.max(out[k] || 0, o[k]);
  return out;
}
/** Tous les badges : { b, n : le compteur, l : le niveau, next : le palier suivant, fresh : gagné à l'instant }. */
function badgeList() {
  const v = badgeValues(); if (!v) return [];
  const seen = badgeSeen();
  return BADGES.map(b => {
    const got = badgeLevel(b, v[b.k] || 0), l = Math.max(got, seen[b.k] || 0);
    return { b, l, n: Math.max(v[b.k] || 0, l ? b.t[l - 1] : 0), next: b.t[l], fresh: got > (seen[b.k] || 0) };
  });
}
/** Le badge le plus proche du palier suivant. */
const badgeNext = list => list.filter(x => x.next && x.n > 0).sort((a, b) => b.n / b.next - a.n / a.next)[0];

// ───────── Ce que l'iPhone compte lui-même
function badgeEvent(data) {
  OUT.push({ kind: 'event', id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(), data: { deck: '', day: dayKey(), reviewed: 0, correct: 0, ...data } });
  saveOut(); flushSoon();
}
/** Séance terminée : sans faute, elle compte pour Blinkskudd. */
function badgeSession(s) {
  if (s.badged || s.errors) return;
  s.badged = true;
  if (s.grades.length >= PERFECT_MIN && s.grades.every(g => g > 1)) badgeEvent({ perfect: 1 });
}
/** Partie terminée. */
function badgeGame(g) { if (g.badged || !g.counted) return; g.badged = true; badgeEvent({ game: 1 }); }

// ───────── Affichage
// Un badge à un seul niveau est en or.
const badgeImg = (b, l, size) => `<img class="bdg" src="img/badge-${b.k}-${l && b.t.length === 1 ? 3 : l}.webp" width="${size}" height="${size}" alt="">`;
const badgeMetal = (b, l) => b.t.length === 1 ? '' : METALS[l];
const badgeBar = x => x.next ? `<span class="track bdg-bar"><i style="width:${Math.round(100 * Math.min(1, x.n / x.next))}%"></i></span>` : '';
const badgeHow = x => x.next ? `${x.b.how(x.next)}${x.b.t.length > 1 ? ` pour ${x.next === x.b.t[0] ? 'le bronze' : x.next === x.b.t[1] ? 'l\'argent' : 'l\'or'}` : ''}.${x.next > 1 ? ` Tu en es à ${x.n}.` : ''}` : 'Tu as tout gagné ici. Bravo !';
function badgeTile() {
  const list = badgeList(); if (!list.length) return '';
  const got = list.filter(x => x.l), near = badgeNext(list), show = [...list].sort((a, b) => b.l - a.l).slice(0, 4);
  return `<button class="card pg bdg-tile" onclick="go({name:'badges'})"><span class="row"><b class="grow">Mes badges</b><span class="muted small">${got.length} sur ${list.length}</span><span class="chev">›</span></span>
    <span class="bdg-row">${show.map(x => badgeImg(x.b, x.l, 72)).join('')}</span>
    ${near ? `<span class="bdg-near">${badgeImg(near.b, near.l + 1, 36)}<span class="grow"><b>Bientôt : ${near.b.n}${badgeMetal(near.b, near.l + 1) ? ' en ' + badgeMetal(near.b, near.l + 1) : ''}</b><small>${near.b.how(near.next)} · ${near.n}/${near.next}</small>${badgeBar(near)}</span></span>` : ''}</button>`;
}
let badgePick = null;
function badgesView() {
  const list = badgeList(), pickd = list.find(x => x.b.k === badgePick) || badgeNext(list) || list[0];
  if (!list.length) return homeView();
  return `<div class="topbar"><button class="back" onclick="go({name:'home'})">‹ Accueil</button></div>
    <h1>Mes badges</h1><p class="muted small">${list.filter(x => x.l).length} sur ${list.length} · touche un badge pour voir comment l'obtenir</p>
    ${BADGE_GROUPS.map((t, i) => `<h2 class="bdg-h">${t}</h2><div class="card bdg-grid">${list.filter(x => x.b.g === i).map(x => `<button class="${x === pickd ? 'on' : ''}" aria-pressed="${x === pickd}" onclick="badgePick='${x.b.k}';render()">${badgeImg(x.b, x.l, 70)}<b>${x.b.n}</b><small>${x.next ? `${x.n} / ${x.next}` : 'complet'}</small>${badgeBar(x)}</button>`).join('')}</div>`).join('')}
    <div class="card bdg-info">${badgeImg(pickd.b, pickd.l, 64)}<div class="grow"><b>${pickd.b.n}</b>${pickd.l && badgeMetal(pickd.b, pickd.l) ? ` <span class="muted small">${badgeMetal(pickd.b, pickd.l)}</span>` : ''}<p class="muted small">${badgeHow(pickd)}</p></div></div>`;
}
/** Un badge vient d'être gagné : on l'annonce une fois, quand aucun exercice n'est en cours. */
function badgeParty() {
  if (busy() || document.hidden || $('.bdg-party')) return;
  const fresh = badgeList().filter(x => x.fresh); if (!fresh.length) return;
  const seen = {}; fresh.forEach(x => { seen[x.b.k] = x.l; });
  localStorage.setItem('nm.badges', JSON.stringify({ ...badgeSeen(), ...seen }));
  badgeEvent({ seen });
  const x = fresh[0], one = fresh.length === 1, el = document.createElement('div');
  el.className = 'bdg-party'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="bdg-in"><span class="bdg-top">${one ? 'Nouveau badge' : `${fresh.length} nouveaux badges`}</span>
    ${one ? `<div class="bdg-big">${badgeImg(x.b, x.l, 240)}<img class="bdg-leif" src="img/leif-saute.png" alt=""></div>
      <h1>${x.b.n}</h1><p>${x.b.got(x.b.t[x.l - 1])}${badgeMetal(x.b, x.l) ? ` · <b class="m${x.l}">${badgeMetal(x.b, x.l)}</b>` : ''}</p><p class="bdg-no">« ${x.b.no} »</p>
      ${x.next ? `<div class="bdg-to">${badgeBar(x)}<small class="muted">${x.next === x.b.t[1] ? 'Argent' : 'Or'} : ${x.n}/${x.next}</small></div>` : ''}`
      : `<div class="bdg-many">${fresh.map(y => `<div>${badgeImg(y.b, y.l, 88)}<b>${y.b.n}</b><small class="muted">${badgeMetal(y.b, y.l)}</small></div>`).join('')}</div><img class="bdg-leif2" src="img/leif-saute.png" alt=""><p class="bdg-no">« For en samling! Godt jobba! »</p>`}
    </div><button class="big-btn" onclick="this.parentNode.remove();render()">Continuer</button>`;
  document.body.appendChild(el);
  el.querySelector('button').focus({ preventScroll: true });
}
