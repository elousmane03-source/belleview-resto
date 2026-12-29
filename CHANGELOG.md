# Journal des modifications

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
