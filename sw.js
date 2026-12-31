// Garde l'app utilisable hors ligne : réseau d'abord, copie locale si pas de connexion.
const CACHE = 'norske-min-v29';
const SHELL = ['./', 'index.html', 'app.js', 'learn.js', 'games.js', 'games-data.js', 'grammar.js', 'grammar-data.js', 'program.js', 'badges.js', 'style.css', 'config.js', 'manifest.json', 'apple-touch-icon.png', 'icon-192.png',
  'img/jeu-maison.png', 'img/jeu-bateau.png', 'img/jeu-pierre.png', 'img/jeu-foss.png', 'img/leif-saute.png',
  // Boucliers des badges (Ravnen n'a qu'un niveau, en or).
  ...['ild', 'sol', 'ravn', 'roer', 'skatt', 'bue', 'kompass', 'skip', 'rune', 'smed', 'horn', 'hjelm'].flatMap(k => (k === 'ravn' ? [0, 3] : [0, 1, 2, 3]).map(l => `img/badge-${k}-${l}.webp`)),
  // Un compagnon par jour : tous prêts, même hors ligne.
  ...['leif', 'astrid', 'bjorn', 'sigrid'].flatMap(n => ['amoureux', 'choque', 'cool', 'coquin', 'dort', 'gourmand', 'neutre', 'pleure', 'reflechit', 'rire', 'surpris'].map(e => `img/${n}-${e}.png`))];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'nm-voices').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
