# Journal des modifications

## Non publié — 2026-12-30

### Modifié

- **Carte publique en mise en page éditoriale** (esprit « ROSSO ») : héros sombre pleine largeur avec la vraie photo de la Pizza Belleview qui déborde sur la section crème suivante, section « Les signatures » (8 plats/boissons réels, ajout au panier), bande finale sombre « Bon appétit. » avec la daurade grillée. Aucun plat, prix, texte ou visuel inventé : uniquement le menu, le site et les photos existants.
- Le fond du héros reste l'affiche BelleView (`hero-flyer-bg.webp`, `alt` bilingue et préchargement inchangés), désormais floutée et assombrie.
- Barre d'outils, recherche, filtres, panier et pied de page inchangés ; les blocs éditoriaux ne comptent ni dans `#menuRoot` ni dans les filtres.
- Recherche : saut direct et immédiat du résultat sous la barre (plus de défilement fluide ici, il retardait l'affichage pendant la frappe) ; le défilement fluide global CSS reste retiré, et le « scroll anchoring » du navigateur est désactivé (`overflow-anchor: none`) car il pouvait annuler le repositionnement quand le filtrage masquait des sections.
- **Animations au défilement** (mêmes principes que la vidéo de référence, avec le menu réel BelleView) : parallaxe de sortie du héros et d'entrée de la finale ; « ballet des signatures » collant (`#ballet`, 330 vh, `html.has-ballet`) où 8 plats/boissons réels et leurs photos circulent sur une courbe en S avec étiquettes nom + prix, puis se posent en couronne autour de la Pizza Belleview et révèlent le bouton « Voir la carte ». Légende sous la scène en dessous de 1024 px et en fin de ballet, 3 points de progression indiquant l'acte. Purement décoratif : aucun nouveau plat, prix, texte ou visuel ; respecte `prefers-reduced-motion` (couronne statique) et reste lisible sans JS.
- Nouvelles clés i18n FR/EN : `hero.cta`, `hero.side`, `hero.photoAlt`, `sigs.kicker`, `sigs.title`, `finale.title`, `finale.photoAlt`.

## v0.1.0 — 2026-12-29

Première release publique de BelleView Resto.

> **Migration D1 requise** : relancer `npm run db:remote` pour créer les tables `admin_sessions` et `rate_limits`.
> **Rupture API admin** : l'en-tête `X-Admin-Pin` est remplacé par `Authorization: Bearer <jeton>` (jeton obtenu via `POST /api/admin/login`).

### Ajouts

- securite: sessions admin en D1, anti-bruteforce partage, CSP stricte sans script inline, refs 6 caracteres, limites D1 (a0d9bcb)

### Divers

- docs: verification du deploiement automatique (8f561c9)
- docs: deploiement automatique GitHub -> Cloudflare Pages (f937782)
- Initial commit — BelleView Resto (menu QR, commande, paiement, admin PWA) (11e3bf5)
