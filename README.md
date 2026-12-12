# Vision 360 — API Backend

API e-commerce multi-secteurs (vendeur unique) conçue pour le Sénégal : montants entiers en **XOF** (FCFA), langue française, produits **physiques** (livraison à Dakar) et **numériques** (téléchargements par jeton), achat invité ou connecté, et administration RBAC par rôles.

> **Important (paiements au MVP)** : les paiements Wave et Orange Money sont **simulés** (`MockPaymentProvider`). `PAYMENT_MODE=mock` est **strictement interdit lorsque `NODE_ENV=production`** (l'application refuse de démarrer). L'administrateur peut activer ou désactiver Wave et Orange Money depuis `/admin/paiements` : lorsqu'ils sont désactivés, seul le **paiement à la livraison** est proposé sur le site.

## Prérequis

- Node.js **>= 22** (CI testée sur Node 24)
- **pnpm** (`corepack enable` ou `pnpm@12`)
- Docker & Docker Compose (PostgreSQL 16 local)

## Installation et démarrage en local (pas à pas)

```bash
# 1. Installer les dépendances
pnpm install

# 2. Copier et adapter la configuration locale
cp .env.example .env

# 3. Démarrer PostgreSQL 16 (si le port 5432 est déjà occupé, utiliser POSTGRES_PORT=5433)
docker compose up -d

# 4. Générer le client Prisma et appliquer les migrations
pnpm run db:generate
pnpm run db:migrate:deploy

# 5. Exécuter le seed initial (4 secteurs, 12 catégories, zone Dakar, compte SUPER_ADMIN)
SEED_ADMIN_EMAIL=admin@vision360.sn \
SEED_ADMIN_PASSWORD='AdminVision360!2026' \
pnpm run db:seed

# 6. Lancer l'API en mode développement (logs colorés via pino-pretty)
pnpm dev
```

L'API écoute par défaut sur `http://localhost:3000` :

- Santé : `GET http://localhost:3000/health`
- Documentation OpenAPI interactive : `http://localhost:3000/api/docs`
- Spécification OpenAPI JSON : `http://localhost:3000/api/docs.json`

## Commandes utiles

| Commande                     | Rôle                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm dev`                   | Démarre le serveur en watch mode (`tsx`) avec logs colorés                             |
| `pnpm run lint`              | Vérifie ESLint (strict TypeScript)                                                     |
| `pnpm run format:check`      | Vérifie le formatage Prettier                                                          |
| `pnpm run typecheck`         | Vérifie les types TypeScript (`tsc --noEmit`)                                          |
| `pnpm test`                  | Exécute la suite Vitest (unitaires + intégration PostgreSQL)                           |
| `pnpm run build`             | Compile TypeScript vers `dist/`                                                        |
| `pnpm run db:generate`       | Génère le client Prisma (`src/generated/prisma`)                                       |
| `pnpm run db:migrate:deploy` | Applique les migrations SQL versionnées (CI et production)                             |
| `pnpm run db:seed`           | Exécute le seed idempotent (secteurs, catégories, zone Dakar, admin)                   |
| `pnpm run db:seed:demo`      | Remplit la BDD locale avec 12 produits de démo + attributs + photos (interdit en prod) |
| `pnpm run docs:openapi`      | Exporte `docs/openapi.json`                                                            |

### Exécuter les tests en local

Créez une base de test dédiée (`vision360_test`), appliquez les migrations puis lancez Vitest :

```bash
docker exec vision360-postgres createdb -U vision360 vision360_test
DATABASE_URL=postgresql://vision360:vision360@localhost:5432/vision360_test \
DIRECT_URL=postgresql://vision360:vision360@localhost:5432/vision360_test \
npm run db:migrate:deploy

DATABASE_URL=postgresql://vision360:vision360@localhost:5432/vision360_test npm test
```

## Architecture

Architecture en couches strictes par module métier (`src/modules/<domaine>/`) :

- `*.routes.ts` : routage Express, rate limiting, RBAC (`requirePermission`), validation Zod.
- `*.controller.ts` : lecture/écriture HTTP uniquement.
- `*.service.ts` : règles métier et transactions (`runInTransaction`), **aucun import Prisma**.
- `*.repository.ts` : seul point d'accès Prisma / SQL atomique.
- `src/infrastructure/` : PostgreSQL (`@prisma/adapter-pg`), Pino, Resend, Cloudinary, `PaymentProvider` / `MockPaymentProvider`.

## Documentation & spécifications

| Document                                                                   | Contenu                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [docs/SPECIFICATIONS.md](docs/SPECIFICATIONS.md)                           | Synthèse technique (architecture, schéma BDD, flux critiques, sécurité)  |
| [docs/openapi.json](docs/openapi.json)                                     | Spécification OpenAPI 3.0.3 exportée (`npm run docs:openapi`)            |
| [docs/DEPLOIEMENT-ET-EXPLOITATION.md](docs/DEPLOIEMENT-ET-EXPLOITATION.md) | Runbook Docker, Supabase (URL poolée + directe), migrations, sauvegardes |
| [docs/specs/](docs/specs/)                                                 | Cahier des charges, règles métier, architecture, API, sécurité et ADR    |

## Déploiement (Docker + Supabase)

Voir le runbook complet dans [docs/DEPLOIEMENT-ET-EXPLOITATION.md](docs/DEPLOIEMENT-ET-EXPLOITATION.md) couvrant :

- Build et exécution de l'image Docker multi-stage (`Dockerfile`).
- Configuration **Supabase** avec **URL poolée** (`DATABASE_URL` port `6543`, `?pgbouncer=true`) et **URL directe** (`DIRECT_URL` port `5432`, utilisée par `prisma migrate deploy`).
- Procédure contrôlée de migrations de production.
- Sauvegardes (`pg_dump`) et restauration (`pg_restore`).
- Configuration Resend (`onboarding@resend.dev` en test local, domaine vérifié en prod) et Cloudinary.
