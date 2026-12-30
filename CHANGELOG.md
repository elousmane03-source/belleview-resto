# Journal des modifications

## Non publié — 2026-12-30

### Modifié

- **Carte publique en mise en page éditoriale** (esprit « ROSSO ») : héros sombre pleine largeur avec la vraie photo de la Pizza Belleview qui déborde sur la section crème suivante, section « Les signatures » (8 plats/boissons réels, ajout au panier), bande finale sombre « Bon appétit. » avec la daurade grillée. Aucun plat, prix, texte ou visuel inventé : uniquement le menu, le site et les photos existants.
- Le fond du héros reste l'affiche BelleView (`hero-flyer-bg.webp`, `alt` bilingue et préchargement inchangés), désormais floutée et assombrie.
- Barre d'outils, recherche, filtres, panier et pied de page inchangés ; les blocs éditoriaux ne comptent ni dans `#menuRoot` ni dans les filtres.
- Recherche : saut direct au résultat quand il est loin (haut de page → carte), défilement fluide conservé sur courte distance ; le défilement fluide global CSS est retiré pour éviter qu'un focus de champ n'interfère avec le saut.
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
