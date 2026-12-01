# Publier Paint Train — guide pas à pas

Tout est prêt dans le dépôt. Il ne reste que les étapes qui demandent **ton** compte.

## 0. Préparer les fichiers

```bash
npm ci
npm run package        # construit web + crazygames + itch et crée les zips
npm run store          # (optionnel) recapture couvertures, captures et vidéos depuis le jeu
```

Résultat :

- `release/paint-train-crazygames.zip` — build CrazyGames (SDK v3 inclus, pas de service worker)
- `release/paint-train-itch.zip` — build itch.io (index.html à la racine)
- `release/paint-train-web.zip` — build web autonome (PWA)
- `store/` — couvertures, captures, vidéos, textes (voir `store/listing.md`)

Les zips sont aussi attachés à la release GitHub `v1.0.0`.

## 1. GitHub Pages (lien jouable)

Le workflow `.github/workflows/pages.yml` déploie automatiquement à chaque push sur `main`, **mais Pages doit être activé une fois** :

1. Le dépôt est **privé** : GitHub Pages sur un dépôt privé nécessite un compte payant (GitHub Pro/Team). Deux options :
   - rendre le dépôt public : *Settings → General → Danger Zone → Change visibility → Public* ; ou
   - garder le dépôt privé avec un abonnement GitHub Pro.
2. *Settings → Pages → Build and deployment → Source : **GitHub Actions***.
3. *Actions → Deploy to GitHub Pages → Run workflow* (ou pousse un commit sur `main`).
4. Le jeu sera en ligne sur : **https://gimenezjorys.github.io/Jeux-1/**

## 2. CrazyGames

Référence : https://docs.crazygames.com/ (résumé dans `docs/crazygames-notes.md`).

1. Crée un compte développeur : https://developer.crazygames.com/
2. *Submit a game* → type **HTML5**, moteur « Other / custom ».
3. Upload `release/paint-train-crazygames.zip` (fichier `index.html` à la racine, chemins relatifs).
4. Teste dans le **QA tool** de CrazyGames : le SDK passe en environnement `crazygames`, les pubs de test apparaissent :
   - pub *midgame* entre deux niveaux (au plus une toutes les 3 min, jamais avant 2 niveaux) ;
   - pub *rewarded* : « Continuer +1 quai » et « Doubler les pièces » ;
   - la sauvegarde passe par le module *data* du SDK ;
   - le son se coupe pendant les pubs et respecte le réglage « mute » du site ;
   - avec un bloqueur de pub, le jeu reste jouable et un message explique que les vidéos sont indisponibles.
5. Fiche du jeu : copie les textes de `store/listing.md` (titre, descriptions, contrôles, tags).
6. Médias :
   - couvertures `store/covers/cover-landscape-1920x1080.png`, `cover-portrait-800x1200.png`, `cover-square-800x800.png` ;
   - vidéos `store/video/gameplay-landscape.mp4` (16:9) et `gameplay-portrait.mp4` (2:3).
7. Orientation : coche **paysage et portrait** (le jeu s’adapte aux deux). Mobile : oui.
8. Public : 13+ (le jeu ne cible pas les enfants). Pas de collecte de données personnelles, pas de tracking.
9. Envoie en *Basic Launch* ; après validation, demande le *Full Launch* (le SDK est déjà intégré).

## 3. itch.io

1. https://itch.io/game/new
2. *Kind of project* : **HTML**.
3. Upload `release/paint-train-itch.zip`, coche **This file will be played in the browser**.
4. *Embed options* : taille 1280 × 720 (ou « Auto-detect »), coche **Mobile friendly** (orientation : défaut), **Fullscreen button**.
5. Couverture : `store/covers/itch-cover-630x500.png` ; captures : `store/screenshots/` ; GIF : `store/video/gameplay-preview.gif`.
6. Textes : `store/listing.md`. Genre : Puzzle. Tags : puzzle, casual, pixel-art, relaxing, colouring.
7. Visibilité : *Public* → *Save*.

## 4. Mises à jour

- Modifier le jeu, `npm test && npm run test:e2e`, push sur `main` → GitHub Pages se met à jour tout seul.
- Pour CrazyGames / itch : `npm run package` puis ré-upload du zip correspondant.
- La sauvegarde est versionnée (`src/save/save.ts`) : ajoute une migration si tu changes le format, la progression des joueurs ne se perd jamais.
