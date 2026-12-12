# Spécifications techniques — Vision 360 Backend

Ce document synthétise l'architecture, le modèle de données, les flux critiques et la sécurité de l'API **Vision 360** (`vision360-back`).
Les spécifications produit et décisions d'architecture complètes sont versionnées dans [docs/specs/](specs/), et le contrat HTTP machine est exporté dans [docs/openapi.json](openapi.json) (régénérable via `npm run docs:openapi`).

## 1. Stack technique

- **Runtime** : Node.js >= 22, TypeScript strict (`noUncheckedIndexedAccess`, `noImplicitOverride`).
- **HTTP** : Express 5, Helmet, CORS restreint à `FRONT_ORIGIN`, `cookie-parser`, `express-rate-limit`, `swagger-ui-express`.
- **Validation** : Zod v4 sur `body`, `params` et `query` (middleware `validate`).
- **Base de données** : PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`, `pg.Pool`).
- **Sécurité & observabilité** : Argon2id, JWT court (15 min) + refresh token rotatif haché SHA-256, cookies `HttpOnly; Secure; SameSite=Strict`, Pino (`pino-pretty` en dev, JSON en prod).
- **Services externes** : Resend (e-mails transactionnels), Cloudinary (images produits et fichiers numériques privés).

## 2. Architecture en couches

Chaque module métier (`src/modules/<domaine>/`) suit une séparation stricte :

1. **`*.routes.ts`** : déclaration des routes, rate limiting, RBAC (`requireAuth` + `requirePermission`), validation Zod.
2. **`*.controller.ts`** : extraction des paramètres/cookies et sérialisation de la réponse HTTP.
3. **`*.service.ts`** : règles métier, orchestration transactionnelle (`runInTransaction`), **aucun import Prisma**.
4. **`*.repository.ts`** : seul accès à Prisma et aux requêtes SQL atomiques (`$executeRaw`).

Modules implémentés : `auth`, `account`, `sectors`, `categories`, `products`, `inventory`, `cart`, `shipping`, `orders`, `payments`, `downloads`, `admin`, `audit`.

## 3. Schéma de base de données et invariants SQL

Source : [prisma/schema.prisma](../prisma/schema.prisma) et migrations SQL dans `prisma/migrations/`.

### Contraintes `CHECK` SQL (appliquées en base)

- `variant_price_nonneg` : `ProductVariant."priceXof" >= 0`
- `stock_nonneg` : `StockItem."onHand" >= 0 AND "reserved" >= 0 AND "reserved" <= "onHand"`
- `cartitem_qty` : `CartItem."quantity" > 0`
- `orderitem_qty` : `OrderItem."quantity" > 0 AND "unitPriceXof" >= 0`
- `order_amounts` : `Order."subtotalXof" >= 0 AND "shippingFeeXof" >= 0 AND "totalXof" = "subtotalXof" + "shippingFeeXof"`
- `zone_fee_nonneg` : `DeliveryZone."feeXof" >= 0`

### Indexation clé

- Recherche plein texte française : colonne générée `Product.search` (`tsvector` config `'french'`) + index GIN `product_search_idx`.
- Attributs dynamiques JSONB : index GIN sur `Product.attributes`.
- Anti-rejeu webhook : unicité composite `PaymentEvent(method, eventId)`.

## 4. Flux métier critiques

### 4.1 Stock atomique (anti-survente)

- Réservation, libération, confirmation de vente (`commitSale`) et ajustement exécutés en SQL atomique (`UPDATE ... WHERE ("onHand" - "reserved") >= qty`).
- Toute variation de `onHand` écrit un `StockMovement` et un `AuditLog` dans la même transaction.
- Expiration des commandes `PENDING_PAYMENT` dépassées (> 15 min) libérant le stock réservé.

### 4.2 Commande et snapshots immuables

- Référence unique `V360-AAMMJJ-XXXXXX`.
- Chaque ligne `OrderItem` fige `productName`, `variantLabel`, `sku`, `type`, `unitPriceXof`, `quantity` et `lineTotalXof` dans la transaction de création.
- Suivi invité protégé par un jeton secret retourné une seule fois à la création et stocké haché SHA-256 (`guestAccessTokenHash`).
- Machine à états stricte (`src/modules/orders/order-status.ts`) : toute transition illégale renvoie `409 INVALID_STATUS_TRANSITION`.

### 4.3 Paiements (`PaymentProvider`, `MockPaymentProvider`, `PaymentSettings`)

- `GET /api/v1/payments/methods` retourne les moyens activés (`waveEnabled`, `orangeMoneyEnabled`, `cashOnDeliveryEnabled`) et `paymentMode`.
- L'admin peut activer/désactiver Wave et Orange Money via `PATCH /api/v1/admin/payments/settings` ; toute commande/initiation sur une méthode désactivée renvoie `409 PAYMENT_METHOD_DISABLED`.
- Les webhooks `/api/v1/webhooks/payments/:method` sont montés avant `express.json()` pour vérifier la signature HMAC-SHA256 sur le corps brut `Buffer`, avec idempotence sur `PaymentEvent`.
- `PAYMENT_MODE=mock` est **strictement interdit** lorsque `NODE_ENV=production` (arrêt au démarrage).

### 4.4 Produits numériques

- Commande 100 % numérique : frais de livraison = `0`, passage direct au statut `DELIVERED` après paiement `SUCCEEDED`, émission de `DownloadToken` (haché SHA-256, TTL 72 h, 5 téléchargements par défaut).
- Décrément atomique du compteur sur `GET /api/v1/downloads/:token` et `POST /api/v1/me/orders/:reference/downloads/:orderItemId`.

## 5. Références documentaires

- Contrat OpenAPI exporté : [docs/openapi.json](openapi.json) (et live sur `/api/docs`)
- Runbook de déploiement & exploitation : [docs/DEPLOIEMENT-ET-EXPLOITATION.md](DEPLOIEMENT-ET-EXPLOITATION.md)
- Cahier des charges : [docs/specs/01-cahier-des-charges.md](specs/01-cahier-des-charges.md)
- Règles métier : [docs/specs/02-regles-metier.md](specs/02-regles-metier.md)
- Architecture : [docs/specs/03-architecture.md](specs/03-architecture.md)
- Contrat API : [docs/specs/04-api.md](specs/04-api.md)
- Sécurité & matrice RBAC : [docs/specs/05-securite.md](specs/05-securite.md)
- Décisions d'architecture (ADR-001 à ADR-011) : [docs/specs/06-decisions-adr.md](specs/06-decisions-adr.md)
