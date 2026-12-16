# Norske min – version iPhone

Web app (à ajouter à l'écran d'accueil) pour réviser les listes de l'app Mac « Norske min ».
Les listes, la progression et les sons Google préparés sur le Mac passent par Supabase (table `norske`, voir `supabase.sql`).
La clé de synchronisation secrète arrive par le lien `#k=…` affiché dans les Réglages de l'app Mac ; elle n'est jamais dans ce dépôt.

Mise à jour : modifier les fichiers, commit sur `main`, puis `git push origin main main:gh-pages`.
