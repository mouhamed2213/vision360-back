---
type: architecture
statut: valide
---

# Architecture

Monolithe modulaire. Deux dépôts. Voir les décisions dans [[02-Architecture/Decisions-ADR]].

```
Navigateur → React + Vite (SPA) ──HTTPS, cookies httpOnly──► API Express
                                                              ├─ PostgreSQL (Supabase) via Prisma
                                                              ├─ Cloudinary (images, fichiers numériques privés)
                                                              ├─ Resend (e-mails)
                                                              └─ PaymentProvider (Mock → Wave / Orange Money)
```

Front et API partagent le même domaine enregistrable (ex. `www.exemple.sn` et `api.exemple.sn`) : obligatoire pour les cookies `SameSite=Strict`.

## Backend (`vision360-back`)

```
src/
  modules/<domaine>/   routes, controller, service, repository, validators (Zod), dto, tests
  shared/              errors, middlewares, utils, types
  infrastructure/      database (client Prisma), storage (Cloudinary), email (Resend), payment (providers), logger
  config/              env validé par Zod
  app.ts  server.ts
prisma/                schema.prisma, migrations, seed
```

Modules : auth, users, sectors, categories, products, inventory, cart, orders, payments, shipping, downloads, uploads, notifications, dashboard. Créer un module au moment où l'étape en a besoin, jamais avant.

### Couches (strict)

- **Route** : endpoint, middlewares, permission. Aucune logique.
- **Controller** : lit la requête validée, appelle le service, répond. Léger.
- **Service** : règles métier, transactions, orchestration de plusieurs repositories.
- **Repository** : seul endroit où l'on écrit du Prisma. Les services n'importent pas Prisma.
- Une opération multi-repositories : le service ouvre la transaction et la passe aux repositories.

### Conventions API

- Préfixe `/api/v1`, JSON, OpenAPI sur `/api/docs`. Pagination par `page` et `pageSize` (max 50). Tri et filtres en query.
- Erreur uniforme : `{ "error": { "code": "STOCK_INSUFFICIENT", "message": "…", "details": [] } }`, avec le bon statut HTTP. Messages lisibles en français.
- Aucune erreur avalée ; journal structuré (pino) avec identifiant de requête, sans données sensibles.
- Variables d'environnement validées au démarrage ; `.env.example` documenté (liste en bas).

## Frontend (`vision360-front`)

```
src/
  app/           router, providers, layouts
  modules/       home, catalog, sectors, products, cart, checkout, orders, account, auth, admin  (pages, composants et hooks propres au module)
  components/    ui (boutons, champs, etc.), layout, shared
  services/      client API typé (un fichier par ressource)
  hooks/ lib/ types/ assets/
```

- TanStack Query pour les données distantes ; état local pour le reste ; React Hook Form + Zod pour les formulaires.
- Pages chargées à la demande (code splitting) ; images via Cloudinary (formats et tailles adaptés, `loading="lazy"` sauf héros).
- Les types partagés avec l'API sont dupliqués à la main et synchronisés explicitement (pas de package partagé au MVP).
- Routes admin protégées côté UI **et** côté serveur ; le serveur fait foi.
- SEO : `react-helmet-async`, URLs à base de slugs, `sitemap.xml` et `robots.txt` servis par l'API, JSON-LD `Product`.

## Environnements

- Local : Docker Compose (PostgreSQL), Vite et Express en mode dev.
- Test : base PostgreSQL dédiée, vidée entre les suites.
- Production : Supabase ; URL poolée pour l'app, URL directe pour les migrations. Jamais de données de dev en prod.

## Variables d'environnement (back)

`NODE_ENV`, `PORT`, `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, `COOKIE_DOMAIN`, `FRONT_ORIGIN`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `RESEND_API_KEY`, `MAIL_FROM`, `PAYMENT_MODE` (`mock` interdit si `NODE_ENV=production`), `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`.
Front : `VITE_API_URL`, `VITE_SITE_URL`.
