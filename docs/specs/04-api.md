---
type: api
statut: valide
---

# API — contrat de départ

Préfixe `/api/v1`. Format d'erreur et pagination : voir [[02-Architecture/Architecture]]. Documenter chaque route dans OpenAPI au moment où elle est écrite. Permissions : voir [[02-Architecture/Securite]].

## Public

| Méthode | Route                                                     | Rôle                                                  |
| ------- | --------------------------------------------------------- | ----------------------------------------------------- |
| GET     | `/sectors`, `/sectors/:slug`                              | secteurs actifs                                       |
| GET     | `/categories?sector=`                                     | arbre de catégories                                   |
| GET     | `/products?sector=&category=&q=&sort=&page=&filters[...]` | liste filtrée et paginée                              |
| GET     | `/products/:slug`                                         | fiche produit, variantes, images, produits similaires |
| GET     | `/search?q=`                                              | recherche globale                                     |
| GET     | `/delivery-zones`                                         | zones actives et frais                                |
| GET     | `/sitemap.xml`, `/robots.txt`                             | SEO                                                   |

## Authentification

`POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/refresh`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password`.

## Panier, commande, paiement

| Méthode       | Route                         | Remarque                                                               |
| ------------- | ----------------------------- | ---------------------------------------------------------------------- |
| GET, DELETE   | `/cart`                       | panier courant (cookie invité ou compte)                               |
| POST          | `/cart/items`                 | ajoute une variante                                                    |
| PATCH, DELETE | `/cart/items/:id`             | quantité, suppression                                                  |
| POST          | `/orders`                     | crée la commande depuis le panier (invité ou connecté), en transaction |
| GET           | `/orders/:reference`          | invité : jeton secret requis ; connecté : propriétaire seulement       |
| POST          | `/payments/:orderId/initiate` | choix de la méthode                                                    |
| GET           | `/payments/:id/status`        | statut serveur                                                         |
| POST          | `/webhooks/payments/:method`  | webhook (signature vérifiée, idempotent)                               |
| GET           | `/downloads/:token`           | téléchargement numérique                                               |

## Compte (connecté)

`GET, PATCH /me` ; `GET, POST /me/addresses`, `PATCH, DELETE /me/addresses/:id` ; `GET /me/orders`, `GET /me/orders/:reference`.

## Administration (`/admin`, permission par rôle)

Ressources : `sectors`, `categories`, `attribute-definitions`, `products`, `variants`, `images` (upload), `stock` (réception, ajustement, mouvements), `orders` (liste, détail, changement de statut), `payments` (liste, encaissement à la livraison), `shipments`, `delivery-zones`, `users` (liste, rôle, activation), `dashboard`. CRUD classique, listes paginées avec recherche et filtres.

## Interface `PaymentProvider`

```ts
interface PaymentProvider {
  readonly method: 'WAVE' | 'ORANGE_MONEY';
  initiate(input: {
    orderId: string;
    amountXof: number;
    idempotencyKey: string;
    returnUrl: string;
  }): Promise<{ providerRef: string; redirectUrl?: string }>;
  verify(
    providerRef: string,
  ): Promise<{ status: 'PENDING' | 'SUCCEEDED' | 'FAILED'; amountXof: number }>;
  parseWebhook(
    headers: Record<string, string>,
    rawBody: Buffer,
  ): Promise<{
    eventId: string;
    providerRef: string;
    status: 'SUCCEEDED' | 'FAILED';
    amountXof: number;
  }>; // vérifie la signature, lève une erreur sinon
}
```

`MockProvider` implémente cette interface ; un point d'entrée réservé au développement déclenche son webhook simulé. Le service de paiement reste inchangé quand les vraies implémentations remplacent le mock.

## Transitions de statut de commande

| De                                                                                                                                                                                                                                                                                                        | Vers       | Déclencheur                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------- |
| PENDING_PAYMENT                                                                                                                                                                                                                                                                                           | CONFIRMED  | paiement `SUCCEEDED`              |
| PENDING_PAYMENT                                                                                                                                                                                                                                                                                           | EXPIRED    | délai de réservation dépassé      |
| PENDING_PAYMENT, CONFIRMED, PROCESSING                                                                                                                                                                                                                                                                    | CANCELLED  | annulation (stock libéré)         |
| CONFIRMED                                                                                                                                                                                                                                                                                                 | PROCESSING | prise en charge par la logistique |
| PROCESSING                                                                                                                                                                                                                                                                                                | SHIPPED    | expédition                        |
| SHIPPED                                                                                                                                                                                                                                                                                                   | DELIVERED  | livraison confirmée               |
| Paiement à la livraison : la commande naît `CONFIRMED` (stock réservé), le paiement reste `PENDING` jusqu'à l'encaissement. Commande uniquement numérique : après paiement confirmé et génération des jetons de téléchargement, elle passe directement à `DELIVERED`. Toute autre transition est refusée. |
