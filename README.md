# Vision 360 — Backend

API backend de la plateforme e-commerce **Vision 360** (Sénégal, XOF, français).

> **Paiements :** Wave et Orange Money sont **simulés** (`PAYMENT_MODE=mock`) au MVP et ne doivent jamais être activés en production.

## Prérequis

- Node.js >= 22 (recommandé : 24)
- Docker et Docker Compose

## Installation locale

```bash
cp .env.example .env
npm install
docker compose up -d
npm run dev
```

L'API démarre par défaut sur `http://localhost:3000`.
Vérification de santé : `GET http://localhost:3000/health`.

## Scripts disponibles

- `npm run dev` : démarre le serveur en mode développement avec rechargement automatique
- `npm run build` : compile TypeScript vers `dist/`
- `npm start` : exécute la version compilée
- `npm run lint` : vérifie les règles ESLint
- `npm run format:check` : vérifie le formatage Prettier
- `npm run typecheck` : vérifie les types TypeScript
- `npm test` : exécute la suite de tests Vitest
