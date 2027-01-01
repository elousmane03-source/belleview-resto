# BelleView Resto — Menu QR, commande à table & paiement Wave / Orange Money

Application web complète pour **BelleView Resto** (Sendou, Petite Côte — Dakar) :

- **Le client scanne le QR code posé sur sa table** → la carte s'ouvre avec le numéro de table déjà renseigné (`/t/12`).
- Il compose sa commande (recherche, catégories, panier), laisse son prénom / une note cuisine, puis choisit **Payer sur place**, **Wave** ou **Orange Money**.
- **La caisse reçoit la commande en direct** sur son tableau de bord (`/admin.html`) : *« Nouvelle commande — Table 12 »*, avec un signal sonore, une notification navigateur et un toast cliquable.
- **Le propriétaire suit tout** : commandes en direct, passage en préparation / servie / annulée, encaissement, statistiques (chiffre d'affaires, panier moyen, plats les plus vendus, moyens de paiement) et **impression des QR codes des tables**.

> **État des paiements en ligne :** par défaut le site tourne en **mode démonstration** (page de paiement simulée, clairement marquée « Mode démonstration »). Le mode réel (`PAYMENT_MODE=live`) n'appelle Wave / Orange Money que pour les moyens dont les clés marchandes sont renseignées — voir [Passer en paiement réel](#passer-en-paiement-réel).

---

## 1. Aperçu

| Page | Adresse | Rôle |
|---|---|---|
| Carte + commande | `/` (table choisie au moment de commander) | Accès direct, sans QR |
| Carte de la table N | `/t/1` … `/t/20` (cible des QR codes) | Table pré-remplie, pages pré-rendues (SEO + affichage instantané) |
| Suivi de commande | `/merci.html?ref=BV-…` | Confirmation, suivi en direct (reçue → en préparation → servie), paiement en ligne si besoin |
| Paiement (démo) | `/paiement.html?ref=…&method=wave\|orange_money` | Utilisée uniquement en mode démonstration |
| Tableau de bord | `/admin.html` | Caisse / propriétaire (code PIN) — commandes, statistiques, QR codes |
| API | `/api/*` | Fonctions Cloudflare Pages (`functions/api/[[route]].js`) |

Look : Playfair Display + Plus Jakarta Sans, crème `#fbf7ef`, encre `#18130f`, terre cuite `#d9531e`, or. Interface **française** avec sélecteur **FR | EN** complet (la langue de la page est toujours surlignée : FR sur une page française, EN sur une page anglaise) : carte, panier, commande, suivi (`/merci`), paiement, page 404, titres d’onglet, description et métadonnées de partage, textes d’accessibilité, libellés d’interface et messages d’installation (`src/assets/js/i18n.js` + champs `fr`/`en` de `src/data/menu.json` et `src/data/site.json`). Le tableau de bord `/admin` reste en français (outil interne).

**Installation sur l’écran d’accueil (PWA)** : la carte et le tableau de bord s’installent comme des applications sur téléphone, tablette et ordinateur (icône BelleView, ouverture en plein écran, sans barre d’adresse). Voir la section 3 « Installer sur l’écran d’accueil ».

---

## 2. Démarrage local

Prérequis : **Node.js ≥ 20** (testé sur Node 26).

```powershell
cd belleview-resto
npm install
npm run dev
```

`npm run dev` construit le site puis lance `scripts/preview.mjs` : il sert `dist/` et exécute **le vrai routeur `functions/api/[[route]].js`** avec une base SQLite locale (`.wrangler/preview.sqlite`, via `node:sqlite`) — aucun émulateur à installer.

- Carte : http://localhost:8788/ · Table 12 : http://localhost:8788/t/12
- Tableau de bord : http://localhost:8788/admin.html — code par défaut **1234** (fichier `.dev.vars`)

Autres commandes :

| Commande | Effet |
|---|---|
| `npm run build` | Régénère `dist/` et `functions/_lib/catalog.js` |
| `npm run preview` | Relance l'aperçu sans reconstruire |
| `npm run preview:reset` | Remet la base locale à zéro (supprime `.wrangler/preview.sqlite`) |
| `npm run dev:wrangler` | Variante officielle : `wrangler pages dev dist --port 8788` (nécessite un `wrangler login`, peut être capricieux sous Windows) |
| `npm run db:local` / `npm run db:remote` | Applique `schema.sql` à la base D1 locale / distante (idempotent — à relancer après toute évolution du schéma : `admin_sessions`, `rate_limits`) |

`.dev.vars` (ignoré par git) :

```ini
ADMIN_PIN=1234
PAYMENT_MODE=demo
# WAVE_API_KEY=… · WAVE_WEBHOOK_SECRET=… · OM_CONSUMER_KEY=… · OM_CONSUMER_SECRET=… · OM_MERCHANT_KEY=…
```

---

## 3. Fonctionnement

### Côté client (téléphone)

1. Le QR code encode `https://<domaine>/t/<n>` → `dist/t/<n>.html` est pré-rendu avec `data-table="n"` sur `<body>` (lu par `app.js` ; aucun script inline, compatible CSP stricte).
2. La carte est **pré-rendue** (85 articles, 13 catégories) pour un affichage immédiat ; `app.js` prend le relais pour la recherche (sans accents, sans casse, `œ` = `oe`, pluriels, mots dans n’importe quel ordre ; le nom du plat passe avant sa description, et le résultat s’affiche directement sous la barre de recherche), les filtres par catégorie, le panier (`localStorage`), la bascule FR/EN.
3. Panier → **Finaliser ma commande** : prénom facultatif, note cuisine, mode de règlement (en ligne ou sur place).
4. À l'envoi : `POST /api/orders`. **Les prix et les noms sont toujours recalculés côté serveur** à partir de `functions/_lib/catalog.js` (le panier client n'est jamais cru).
   - Sur place → commande `unpaid`, redirection vers `/merci.html?ref=…`.
   - En ligne → `POST /api/orders/:ref/pay` :
     - mode démo → `/paiement.html?ref=…&method=…` (page clairement marquée, bouton « Simuler le paiement réussi ») ;
     - mode live → URL de paiement Wave / Orange Money.
5. `/merci.html` interroge `GET /api/orders/:ref` toutes les 4,5 s : le statut (reçue en caisse → en préparation → servie) et le paiement se mettent à jour en direct. **Dès que la caisse marque la commande « servie »**, le client reçoit un message de remerciement : toast « Votre commande est servie — merci ! » (disparaît après 10 s), carillon, vibration, puis un bloc « Merci de votre visite ! — L’équipe BelleView Resto » installé en haut de sa page (et conservé s’il la rouvre plus tard ; masqué si la commande est annulée). Au retour d'un paiement Wave (`?pay=return`), la page appelle `POST /api/orders/:ref/pay/verify` pour confirmer la session auprès de Wave.

Tous les articles de la carte ont un prix et sont commandables. Le mécanisme « Prix à confirmer » reste disponible si un article est ajouté avec `price: null` (affiché mais non commandable).

**Mise en page éditoriale de la carte** (inspirée du concept Pinterest « ROSSO », avec uniquement les vrais plats, prix, descriptions et photos du site) :
- héros sombre pleine largeur (headline Playfair, CTA « Voir la carte », pastille de table, pilules horaires/paiement) avec la vraie photo de la Pizza Belleview qui déborde sur la section crème suivante ; l'affiche BelleView reste l'image de fond floutée du héros (et son `alt` bilingue) ;
- section crème « Les signatures » : sélection de 8 plats/boissons réels (`SIG_CARDS` + `SIG_LIST` dans `app.js` et `scripts/build.mjs`), avec boutons « + Ajouter » reliés au même panier que la carte ;
- **animations liées au défilement** (désactivées avec `prefers-reduced-motion`, sans JS la scène reste composée en couronne fixe) :
  - parallaxe de sortie du héros (`--hp`) : le texte s'efface doucement, l'assiette de pizza s'attarde et déborde sur la crème ; parallaxe d'entrée de la finale (`--fp`) sur la daurade ;
  - « ballet des signatures » (`#ballet`, `setupBallet`/`updateBallet` dans `app.js`) : scène figée (`position: sticky`) le temps du défilement. 8 plats/boissons réels (`BALLET_IDS`, photos du menu) parcourent une courbe en S, puis se posent en couronne autour de la Pizza Belleview pendant que le bouton « Voir la carte » apparaît. À partir de 1024 px de large, chaque assiette porte une étiquette nom + prix réels le long du S (titre à gauche, scène à droite) ; en dessous (et en fin de ballet), la scène reste centrée et une légende affiche le plat mis en avant. Les étiquettes/légendes sont régénérées dans la langue active (`renderBallet`) et pré-rendues en FR dans `dist/` ;
- carte complète, barre d'outils collante et recherche inchangées (`#menuRoot`, 13 sections, 85 articles) ;
- bande finale sombre « Bon appétit. » avec la photo de la daurade grillée avant le pied de page.
Les blocs éditoriaux n'utilisent ni la classe `menu-sec` ni `.item` : ils ne comptent pas dans les filtres et la recherche. Apparition au défilement en CSS/IntersectionObserver, désactivée avec `prefers-reduced-motion`.

### Installer sur l’écran d’accueil (PWA)

Deux applications installables, servies par le même site :

| Application | Manifeste | Ouvre sur | Bouton d’installation |
|---|---|---|---|
| Carte & commande (clients) | `/manifest.webmanifest` | `/` | `Installer l’application` / `Install the app` (pied de page, dans la langue active) |
| Tableau de bord (équipe) | `/admin.webmanifest` | `/admin` | `Installer l’application` (connexion) et `Installer` (en-tête) |

- Le service worker `/sw.js` est volontairement **sans cache** (le réseau reste la seule source de vérité : commandes, stats et carte toujours à jour) ; il rend simplement les deux applications installables.
- **Android (Chrome / Edge)** et **ordinateur (Chrome / Edge)** : le bouton apparaît dès que le navigateur autorise l’installation ; un clic ouvre la fenêtre « Installer l’application ». Sinon, menu du navigateur → *Installer l’application* (ou icône d’installation dans la barre d’adresse).
- **iPhone / iPad (Safari)** : le bouton est toujours visible ; il affiche l’astuce *Partager → Sur l’écran d’accueil* (pas de fenêtre d’installation automatique sur iOS).
- **Safari Mac** : *Fichier → Ajouter au Dock*.
- Icônes : `npm run icons` (`scripts/prepare-icons.mjs`) génère `app-icon-192.png`, `app-icon-512.png`, `app-icon-maskable-512.png` et `apple-touch-icon.png` dans `src/assets/img/`.
- Une fois installée, l’application s’ouvre en plein écran (`display: standalone`) ; le bouton d’installation disparaît.

### Côté caisse / propriétaire (`/admin.html`)

- **Connexion** : code PIN (`ADMIN_PIN`), vérifié **une seule fois** côté serveur (comparaison à temps constant, délai de 400 ms). Anti-bruteforce partagé en base D1 : **5 essais ratés / 15 min / IP** et **30 essais ratés / 15 min au total** → réponse `429 too_many_attempts` avec `Retry-After`. En cas de succès, le serveur délivre un **jeton de session aléatoire** (256 bits) dont seule l'empreinte SHA-256 est stockée (`admin_sessions`), valable **12 h** ; il est gardé dans `sessionStorage` (`bv_admin_token`) et envoyé en `Authorization: Bearer …`. Le PIN n'est jamais conservé ni renvoyé dans le navigateur ; la déconnexion révoque le jeton côté serveur. Sans `ADMIN_PIN`, l'espace admin renvoie 503 (`admin_disabled`). La réponse de connexion indique `weak_pin: true` si `ADMIN_PIN` fait moins de 10 caractères ou est répétitif (à changer).
- **Commandes** : liste triée (nouvelles / en préparation d'abord), filtres par statut, période (aujourd'hui / 7 jours / tout). Sondage automatique toutes les 4 s. Toute nouvelle commande détectée déclenche :
  - un **carillon WebAudio** (3 notes, bouton « Son » pour couper),
  - un **toast** « Nouvelle commande — Table X » avec bouton *Voir*,
  - une **notification navigateur** (si autorisée) et le **titre d'onglet** clignotant quand l'onglet est en arrière-plan.
- **Actions** : Accepter · en préparation, Marquer servie, Encaissé (espèces / Wave / Orange Money), Annuler, Rétablir.
- **Statistiques** : encaissé, chiffre d'affaires, panier moyen, reste à encaisser, graphique du chiffre d'affaires encaissé par jour (7 / 30 jours, 14 jours pour « Tout »), répartition par moyen de paiement, top 5 des plats.
- **Tables & QR codes** : génère les QR codes `https://<domaine>/t/N` (1 à 200, 50 max à la fois) avec un habillage BelleView (points arrondis, coins terre cuite, monogramme BV au centre, correction d’erreur H), bouton **Imprimer** (A4 portrait, 2 QR par ligne, 4 cartes par page, fonds couleur — cocher « Graphiques d’arrière-plan »). Chaque carte porte l’en-tête BelleView, le QR, « Scannez et commandez » et le téléphone ; **aucun numéro de table n’est imprimé** (le QR encode déjà `/t/N`). L'adresse du site est mémorisée dans le navigateur (`bv_admin_qr_base`) — **pensez à la mettre sur votre vrai domaine avant d'imprimer**.

### API (`functions/api/[[route]].js`)

| Méthode & route | Accès | Description |
|---|---|---|
| `GET /api/config` | public | `{ payment_mode, wave, orange, demo, currency }` — `wave`/`orange` vrais seulement si le mode live est actif **et** la clé correspondante existe |
| `POST /api/orders` | public | Crée la commande (table 1–200, ≤ 40 lignes, quantité 1–20 par article, ≤ 80 articles, corps ≤ 40 Ko, **30 commandes/min/IP** en D1 partagé). Renvoie `{ ok, ref, table, total, … }` |
| `GET /api/orders/:ref` | public | Suivi : statut, paiement, lignes (limité à 180 requêtes/min/IP) |
| `POST /api/orders/:ref/pay` | public | Ouvre le paiement Wave / Orange Money (live) ou renvoie la page de démo. `400 method_unavailable` en live si le moyen n'est pas configuré (limité à 90/min/IP) |
| `POST /api/orders/:ref/pay/verify` | public | Vérifie la session Wave auprès de Wave et met à jour le paiement (contrôle référence client + montant + devise XOF) |
| `POST /api/orders/:ref/demo-confirm` / `demo-cancel` | public (démo uniquement) | Simule un paiement réussi / échoué. **403 `live_mode` en mode live** |
| `POST /api/pay/wave` | webhook | Webhook Wave : signature `Wave-Signature: t=…,v1=HMAC-SHA256(secret, "t.corps")` si `WAVE_WEBHOOK_SECRET` est défini, puis **re-vérification de la session via l'API Wave** et contrôle référence client + montant + devise (le contenu du webhook n'est jamais cru) |
| `POST /api/pay/om-callback` | webhook | Notification Orange Money (`notif_url`) : JSON ou formulaire ; contrôle `order_id`, jeton (`notif_token`/`pay_token`, empreintes SHA-256 stockées) et montant |
| `POST /api/admin/login` | public (limitée) | Vérifie le PIN → `{ token, expires_at, weak_pin }`. 5 échecs/15 min/IP et 30/15 min au total → `429` |
| `POST /api/admin/logout` | jeton | Révoque le jeton de session courant |
| `GET /api/admin/me` | jeton | Vérifie la session |
| `GET /api/admin/orders?range=today\|7d\|all` | jeton | 100 dernières commandes (actives d'abord) + lignes |
| `PATCH /api/admin/orders/:id` | jeton | `{ status }` et/ou `{ payment_status }` |
| `GET /api/admin/stats?range=today\|7d\|30d\|all` | jeton | Totaux, paiements, top articles, chiffre d'affaires par jour |

En-tête d'admin : `Authorization: Bearer <jeton de session>` (obtenu via `/api/admin/login`). Les références de commande ont la forme `BV-AAMMJJ-XXXXXX` : 6 caractères aléatoires (alphabet de 31 caractères, générés avec rejet pour une distribution uniforme, soit ≈ 887 millions de combinaisons par jour ; ex. `BV-261228-7K3M9Q`). Les anciennes références à 4 caractères restent valides. Toutes les réponses API sont en `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `X-Frame-Options: DENY` et `Content-Security-Policy: default-src 'none'`.

---

## 4. Structure du projet

```
belleview-resto/
├─ src/
│  ├─ index.html            gabarit de la carte (placeholders %%…%%)
│  ├─ merci.html            suivi de commande
│  ├─ paiement.html         page de paiement démo
│  ├─ admin.html            tableau de bord
│  ├─ 404.html
│  ├─ sw.js                 service worker (sans cache) → applications installables
│  ├─ data/menu.json        LA source de la carte (13 catégories, 85 articles, FR/EN, photos)
│  ├─ data/site.json        nom, téléphone, adresse, URL publique (canonical / sitemap)
│  ├─ data/tables.json      { first: 1, last: 20, max: 200 } → pages /t/N pré-rendues et TABLE_MAX
│  └─ assets/               css (main.css, admin.css), js (i18n, app, track, admin, pwa, 404, vendor/qrcode), img (dont icônes PWA), fonts
├─ scripts/
│  ├─ build.mjs             build statique → dist/ (+ manifest.webmanifest, admin.webmanifest, _headers, cache-busting ?v=)
│  ├─ preview.mjs           serveur local (fichiers + routeur Functions réel + D1 node:sqlite)
│  ├─ prepare-images.mjs    optimisation des photos (npm run images)
│  └─ prepare-icons.mjs     icônes PWA 192/512/maskable + apple-touch-icon (npm run icons)
├─ functions/
│  ├─ api/[[route]].js      routeur unique /api/*
│  └─ _lib/catalog.js       GÉNÉRÉ par le build : prix + noms côté serveur
├─ schema.sql               tables D1 (orders, order_items, admin_sessions, rate_limits) + index
├─ wrangler.toml            config Cloudflare Pages + binding D1 « DB »
├─ .dev.vars.example        modèle de variables locales (.dev.vars ignoré par git)
└─ package.json
```

`dist/` et `functions/_lib/catalog.js` sont **générés** : ne les modifiez pas à la main.

---

## 5. Mettre en ligne (GitHub + Cloudflare Pages)

Il faut un compte **Cloudflare** (offre gratuite suffisante) et un dépôt **GitHub**. Trois étapes : base D1 → projet Pages → secrets.

### 5.1. Base de données D1

```powershell
npx wrangler login          # ouvre le navigateur pour autoriser Cloudflare
npx wrangler d1 create belleview-resto-db
```

Copiez le `database_id` renvoyé dans `wrangler.toml` (remplacez `00000000-0000-0000-0000-000000000000`). Puis créez les tables :

```powershell
npm run db:remote
```

### 5.2. Déployer le site

Le projet Cloudflare Pages **`belleview-resto`** est relié au dépôt GitHub **[`elousmane03-source/belleview-resto`](https://github.com/elousmane03-source/belleview-resto)** (branche `main`) : **chaque `git push` sur `main` déclenche automatiquement un build Cloudflare (`npm run build` → `dist/`) puis la mise en ligne** sur https://belleview-resto.pages.dev.

| Réglage Cloudflare Pages | Valeur |
|---|---|
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` (vide) |
| Production branch | `main` |

- Suivi : tableau de bord Cloudflare → **Workers & Pages → `belleview-resto` → Deployments** (chaque déploiement indique le commit GitHub, les étapes build/déploiement et leurs journaux).
- La configuration D1 de `wrangler.toml` (`[[d1_databases]] binding = "DB"`) et les variables `[vars]` sont reprises automatiquement à chaque build ; les secrets (`ADMIN_PIN`, etc.) se règlent une seule fois (§5.3).
- Pour recréer un projet équivalent : **Workers & Pages → Create → Pages → Connect to Git**, choisir le dépôt (autoriser l'application GitHub « Cloudflare Pages » si demandé), puis reporter les réglages ci-dessus et les secrets.

**Déploiement direct manuel (secours)** — sans passer par Git, si le build automatique est indisponible :

```powershell
npm run deploy            # = npm run build && wrangler pages deploy dist --project-name=belleview-resto
```

Le push sur `main` reste la méthode normale : un déploiement direct remplace la version en ligne jusqu'au prochain push, qui reconstruit depuis `main`.

> Déploiement automatique vérifié par un push réel le 28/12/2026.

### 5.3. Secrets et variables (tableau de bord → projet → Settings → Variables and Secrets)

| Nom | Type | Obligatoire | Rôle |
|---|---|---|---|
| `ADMIN_PIN` | Secret | **Oui** | Code d'accès du tableau de bord — choisissez **10 caractères ou plus**, pas `1234` ni une suite répétitive |
| `PAYMENT_MODE` | Variable | Non (défaut `demo`) | `demo` = paiement simulé · `live` = appels réels Wave / Orange Money |
| `WAVE_API_KEY` | Secret | Mode live Wave | Clé API Wave Checkout (Bearer) |
| `WAVE_WEBHOOK_SECRET` | Secret | Recommandé | Secret de signature des webhooks Wave (si absent, le webhook accepte l'appel mais re-vérifie toujours la session) |
| `OM_CONSUMER_KEY` | Secret | Mode live OM | Orange Money SN — consumer key |
| `OM_CONSUMER_SECRET` | Secret | Mode live OM | Orange Money SN — consumer secret |
| `OM_MERCHANT_KEY` | Secret | Mode live OM | Orange Money SN — merchant key |
| `SITE_URL` | Variable | Non | Origine publique utilisée pour les URLs de retour (défaut : origine de la requête) |
| `WAVE_API_BASE` / `OM_API_BASE` | Variable | Non | Surcharge des URL d'API (défaut `https://api.wave.com` / `https://api.orange.com`) |

En ligne de commande : `npx wrangler pages secret put ADMIN_PIN --project-name=belleview-resto` (idem pour les autres secrets).

### 5.4. Domaine personnalisé et adresse du site

1. Pages → projet → **Custom domains** → ajoutez par exemple `menu.belleviewresto.sn` (le DNS doit être chez Cloudflare ou pointer en CNAME vers `*.pages.dev`).
2. Mettez à jour `url` dans `src/data/site.json` (canonical, `sitemap.xml`, données structurées, image de partage), puis `npm run build` et redéployez.
3. Dans `/admin.html` → **Tables & QR codes**, saisissez cette adresse (elle se pré-remplit avec l'origine de la page) **avant d'imprimer les QR codes**.

---

## 6. Passer en paiement réel

> **À lire avant d'activer `live`.** Les intégrations Wave Checkout et Orange Money Sénégal (Web Payment) sont écrites d'après leurs API publiques et **entièrement testées contre un fournisseur simulé** (création de session, redirections, retour, webhooks signés, callbacks, échecs, nouvelles tentatives) — voir les points de contrôle ci-dessous. Les comptes marchands n'étant pas encore branchés, **aucun paiement réel n'a été encaissé à ce jour**. Faites un essai réel de faible montant avec vos vraies clés avant d'ouvrir le service.

### 6.1. Wave (Checkout)

1. Obtenez une clé API Checkout dans votre espace marchand Wave, mettez `WAVE_API_KEY` en secret.
2. Déclarez le webhook dans Wave vers `https://<domaine>/api/pay/wave` et copiez le secret de signature dans `WAVE_WEBHOOK_SECRET`.
3. Activez `PAYMENT_MODE=live`.

Ce que fait le code :
- `POST {WAVE_API_BASE}/v1/checkout/sessions` avec `Authorization: Bearer <clé>`, corps `{ amount: "<total>", currency: "XOF", error_url, success_url, client_reference: <ref> }` → `{ id, wave_launch_url }`. Le client est redirigé vers `wave_launch_url`.
- Retour sur `success_url` (`/merci.html?ref=…&pay=return`) → `POST /api/orders/:ref/pay/verify` → `GET /v1/checkout/sessions/{id}` ; payé si `payment_status === "succeeded"` (échec si `failed`/`cancelled`).
- Webhook : si `WAVE_WEBHOOK_SECRET` est défini, vérifie `Wave-Signature: t=<ts>,v1=<hex>` = HMAC-SHA256(secret, `"<ts>.<corps brut>"`), tolérance ± 10 min ; puis **re-vérifie toujours la session via l'API** avant de marquer payé.

### 6.2. Orange Money Sénégal (Web Payment)

1. Créez une application sur le portail développeur Orange (Sénégal), récupérez `consumer key`, `consumer secret` et la `merchant key` de votre compte marchand.
2. Renseignez `OM_CONSUMER_KEY`, `OM_CONSUMER_SECRET`, `OM_MERCHANT_KEY`, activez `PAYMENT_MODE=live`.

Ce que fait le code :
- Jeton : `POST {OM_API_BASE}/oauth/v3/token` (Basic consumer key/secret, `grant_type=client_credentials`), mis en cache dans l'isolat.
- Paiement : `POST {OM_API_BASE}/orange-money-webpay/sn/v1/webpayment` (Bearer) avec `{ merchant_key, currency: "XOF", order_id: <ref>, amount, return_url, cancel_url, notif_url: "https://<domaine>/api/pay/om-callback", lang: "fr", reference: <ref> }` → succès si HTTP 200, `status === 200` et `payment_url` présent. Les jetons `pay_token` / `notif_token` renvoyés sont conservés (chiffrés nulle part : stockés dans `orders.payment_ref`, préfixe `om:`).
- Retour client sur `return_url` : la page de suivi interroge la commande ; **le paiement Orange Money n'est validé que par le callback serveur** `notif_url` (JSON ou formulaire) : contrôle `order_id`, jeton (`notif_token` ou `pay_token`) et montant ; `SUCCESS` → payé, `FAILED|CANCELLED|EXPIRED|ERROR|REFUSED` → échoué, `PENDING` → ignoré. Réponse `{"status":200,"message":"success"}`.

### 6.3. Points de contrôle avec les vraies clés

- **Wave** : nom exact du champ d'URL de lancement (`wave_launch_url`), valeurs de `payment_status` / `checkout_status`, en-tête de signature et format du webhook.
- **Orange Money** : noms exacts du `token` OAuth (`access_token`), de `payment_url`, `pay_token`, `notif_token`, statuts du callback (`SUCCESS`…), format de `amount` (entier) et la réponse attendue par Orange à `notif_url`. Selon le contrat marchand, Orange peut demander une IP source ou un jeton différent.
- **URL de base** : `WAVE_API_BASE` / `OM_API_BASE` permettent de basculer entre préproduction et production sans redéployer le code.
- **Mode mixte** : avec `PAYMENT_MODE=live`, seuls les moyens dont les clés sont complètes sont proposés ; les autres sont grisés (« Bientôt disponible ») et refusés côté serveur. Sans aucune clé, seul « Payer sur place » reste possible. Pour repasser en démo : `PAYMENT_MODE=demo` (ou supprimez la variable).
- **Bascule démo → live** : une commande créée en démo avec un paiement « en attente » n'a pas de session réelle ; le client peut relancer le paiement depuis `/merci.html` une fois le mode live actif.
- **Sécurité** : les simulateurs `demo-confirm` / `demo-cancel` répondent `403 live_mode` dès que `PAYMENT_MODE=live`, et les webhooks sont ignorés si les clés correspondantes ne sont pas configurées. Les jetons Orange Money (`pay_token`, `notif_token`) ne sont stockés qu'en empreinte SHA-256 dans `orders.payment_ref` ; côté Wave, une session n'est validée que si elle est payée, rattachée à la commande (`client_reference`) et du bon montant en XOF. Une commande annulée n'est jamais encaissée par webhook, et `markPaid` n'écrase jamais un paiement déjà `paid` (idempotence).

---

## 7. QR codes des tables

- Chaque QR encode `https://<domaine>/t/<n>` (pas de paramètre, pas de redirection) ; les pages `/t/1` … `/t/20` sont pré-rendues par le build.
- Pour ajouter des tables au-delà de 20, modifiez `last` dans `src/data/tables.json` (max 200, refusé au-delà), puis `npm run build` et redéployez.
- Dans `/admin.html` → **Tables & QR codes** : adresse du site, plage de tables, **Générer les QR codes**, **Imprimer**. Chaque carte porte la marque, le QR stylisé, « Scannez et commandez » et le téléphone (sans numéro de table imprimé).
- Conseil : imprimez sur papier épais ou plastifiez, testez un QR avec un téléphone avant la série complète, et vérifiez que l'adresse saisie est bien le domaine définitif.

---

## 8. Modifier la carte

Tout est dans `src/data/menu.json` (catégories → `items` avec `id`, `price`, `signature`, `veg`, `photo`, `fr`/`en` `{ name, desc }`).

```powershell
npm run build               # régénère dist/ ET functions/_lib/catalog.js
git push                    # déploiement automatique (ou npm run deploy en secours)
```

Règles :
- `price` en FCFA entier ; `null` (ou `priceText`) pour un article « Prix à confirmer » (non commandable).
- Un `price` nul/non entier n'entre pas dans `catalog.js` → le serveur refuserait la commande (`invalid_item`).
- Les commandes déjà passées gardent le nom et le prix **figés** au moment de l'achat (`order_items`).
- `photo` = nom de fichier sans extension dans `src/assets/img/` (`.webp`) ; `npm run images` régénère les images à partir des sources.
- L'affiche du héros de la carte est `src/assets/img/hero-flyer-bg.webp` (+ `hero-flyer-bg-sm.webp`), générée depuis `../assets/site/site_flyer.jpg` : c'est l'image de fond derrière le texte du héros, recadrée juste avant « Évadez-vous au rythme des vagues » (le bas de l'affiche n'est pas repris). Dans la mise en page éditoriale, elle est floutée et assombrie pour servir de matière chaude au fond bordeaux du héros ; son `alt` bilingue (`hero.flyerAlt`) et le préchargement restent en place.
- Les photos de plats utilisées dans le héros et la bande finale sont de vraies photos de la carte (`dish-pizza.webp`, `dish-fish.webp`) ; les cartes « signatures » reprennent le champ `photo` des articles concernés.
- Le « ballet des signatures » (`BALLET_IDS`) et les cartes signatures (`SIG_CARDS`, `SIG_LIST`) sont définis **à l'identique** dans `src/assets/js/app.js` (rendu dynamique bilingue) et dans `scripts/build.mjs` (pré-rendu FR de `dist/`). Pour le ballet, choisir des articles possédant un champ `photo` (sinon le disque reste vide) ; un id absent de `menu.json` est simplement ignoré au rendu.

---

## 9. Dépannage

| Symptôme | Piste |
|---|---|
| `npm run dev` : port occupé | `node scripts/preview.mjs --port 8789` (ou `$env:PORT=8789`) |
| `/admin.html` : « L'espace de gestion n'est pas encore activé » | `ADMIN_PIN` absent : ajoutez-le dans `.dev.vars` (local) ou en secret Cloudflare (en ligne) |
| Code PIN refusé / « Trop d'essais » | Vérifiez `ADMIN_PIN` (sans guillemets ni espaces dans `.dev.vars`) ; après 5 erreurs en 15 min (ou 30 au total toutes IP confondues), attendez la fin de la fenêtre (`Retry-After`) |
| Paiement en ligne grisé | En mode live, la clé du moyen n'est pas complète. Ajoutez les secrets ou repassez `PAYMENT_MODE=demo` |
| « Le paiement en ligne est momentanément indisponible » | Wave / Orange ont refusé la création de session (clé, URL de base, compte) : voir les logs Functions (`npx wrangler pages deployment tail`) |
| Une commande reste « Paiement en attente » | Wave : le client n'a pas terminé, ou le retour n'a pas eu lieu — le webhook (ou « Vérifier » via rechargement de `/merci.html`) confirme ; Orange Money : callback non reçu (vérifiez `notif_url` côté Orange) — la caisse peut toujours marquer « Encaissé » |
| Le tableau de bord ne voit pas une nouvelle commande | Vérifiez la pastille « En direct » (sondage toutes les 4 s), puis « Actualiser » |
| Les QR codes pointent vers `localhost` | Renseignez le domaine dans le champ « Adresse du site » avant de générer / imprimer |
| `wrangler pages dev` échoue sous Windows | Utilisez `npm run dev` (aperçu local équivalent) |

---

## 10. Sécurité & bonnes pratiques

- **CSP stricte** (`dist/_headers`, générée par `scripts/build.mjs`) : `default-src 'self'` ; `script-src 'self' 'sha256-…'` — **aucun script inline exécutable** (tous les scripts sont des fichiers externes ; seul le bloc de données JSON-LD est autorisé par son empreinte SHA-256) ; `style-src 'self' 'unsafe-inline'` (attributs `style` dynamiques), `img-src 'self' data:`, `connect-src 'self'`, `object-src 'none'`, `worker-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. Également : `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (caméra, micro, géoloc, paiement, USB désactivés), `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Strict-Transport-Security: max-age=31536000`.
- **API sans CORS** : aucune en-tête `Access-Control-Allow-Origin` ; réponses API en `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'`.
- **Pages sensibles** : `/admin`, `/merci`, `/paiement` en `X-Robots-Tag: noindex, nofollow` + `Cache-Control: no-store`, exclus de `robots.txt`.
- **Authentification admin** : PIN vérifié uniquement à la connexion (comparaison à temps constant, délai de 400 ms) → jeton de session aléatoire 256 bits, stocké **haché (SHA-256)** dans `admin_sessions` (12 h), révocable à la déconnexion ; jamais de PIN en `sessionStorage` ni dans les requêtes suivantes. Anti-bruteforce **partagé en D1** : 5 échecs / 15 min / IP + plafond global 30 / 15 min (protège contre les attaques distribuées sur plusieurs isolates Cloudflare).
- **Anti-abus** : 30 commandes/min/IP (compteur D1 partagé), 180 lectures de commande/min/IP, 90 opérations de paiement/min/IP, 240 webhooks/min/IP ; quantités, lignes, longueur des textes et taille des corps HTTP (lecture en flux, 40 Ko max pour une commande, 2 Ko pour les autres routes) bornées ; caractères de contrôle retirés ; `decodeURIComponent` protégé (400 au lieu de 500).
- **RNG** : références de commande à 6 caractères tirées par `crypto.getRandomValues` avec rejet des valeurs biaisées ; identifiants de commande en UUID v4 ; jetons de session en base64url (32 octets aléatoires).
- **Prix et noms serveur** : le panier client ne transmet que `{ id, qty }` ; tout prix ou nom client est ignoré. Les identifiants d'URL (référence, UUID de commande) sont validés par expression régulière stricte.
- **Paiements** : webhooks ignorés si le moyen n'est pas configuré ou en mode démo ; Wave : signature HMAC optionnelle (horodatage ± 10 min) puis **re-vérification obligatoire par l'API Wave** avec contrôle référence client + montant + devise ; Orange Money : contrôle de l'empreinte SHA-256 du jeton de notification + montant, réponse d'acquittement `{"status":200,"message":"success"}` ; une commande annulée ou déjà payée n'est jamais modifiée (idempotence).
- **Secrets** : ne committez jamais `.dev.vars` ni de vraies clés (déjà dans `.gitignore`) ; seuls des secrets Cloudflare (`Secret`) sont utilisés en production. Le PIN affiché dans ce dépôt (`1234` dans `.dev.vars.example`) est un exemple local à ne pas réutiliser en ligne.
- Les fonctions utilisent `console.error` pour les incidents de paiement : consultez-les dans Cloudflare → Workers & Pages → projet → Logs (Real-time logs).

---

## 11. Limites connues

- Pas de paiement mixte ni de partage d'addition : une commande = un règlement.
- Pas de notifications push en arrière-plan côté caisse : le tableau de bord doit rester ouvert (onglet ou écran dédié) ; les notifications navigateur fonctionnent tant que l'onglet est ouvert.
- Pas de gestion de stock, de plan de salle ni de comptes multi-utilisateurs : un seul code PIN partagé.
- Les statistiques « aujourd'hui » suivent l'heure UTC (identique à l'heure de Dakar).
- Les prix et disponibilités ne sont pas modifiables depuis le tableau de bord : ils se changent dans `src/data/menu.json` puis au déploiement.
- Paiements réels : code prêt et testé en simulation, **à valider avec les comptes marchands Wave / Orange Money** (voir § 6.3).
