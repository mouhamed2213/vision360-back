---
type: securite
statut: valide
---

# Sécurité

## Authentification

- Mots de passe : Argon2id.
- Cookies `httpOnly`, `Secure`, `SameSite=Strict`. Jeton d'accès court (15 min) et refresh token rotatif, haché en base, révocable à la déconnexion.
- CSRF : `SameSite=Strict` plus contrôle de l'en-tête `Origin` sur toute requête qui modifie des données.
- Vérification d'e-mail et réinitialisation : jetons aléatoires, hachés, à usage unique, expirants.
- Réponses identiques pour « e-mail inconnu » et « mot de passe faux » (pas d'énumération de comptes).

## Autorisation (RBAC côté serveur)

Rôles : `SUPER_ADMIN`, `CATALOG_MANAGER`, `LOGISTICS`, `ACCOUNTANT`, `CUSTOMER`. La matrice vit dans le code (`shared/permissions`) et est appliquée par middleware sur chaque route admin.

| Domaine                         | Super admin | Catalogue | Logistique                  | Comptable                |
| ------------------------------- | ----------- | --------- | --------------------------- | ------------------------ |
| Secteurs, catégories, attributs | gestion     | gestion   | lecture                     | —                        |
| Produits, variantes, images     | gestion     | gestion   | lecture                     | lecture                  |
| Stock                           | gestion     | lecture   | gestion                     | lecture                  |
| Commandes                       | gestion     | —         | changement de statut        | lecture                  |
| Paiements                       | gestion     | —         | encaissement à la livraison | lecture et rapprochement |
| Livraisons et zones             | gestion     | —         | gestion                     | lecture                  |
| Utilisateurs et rôles           | gestion     | —         | —                           | —                        |
| Tableau de bord                 | complet     | catalogue | logistique                  | finances                 |

## Protection générale

Helmet, CORS limité à `FRONT_ORIGIN`, rate limiting (auth, checkout, webhooks), taille de payload limitée, validation Zod de toute entrée, Prisma uniquement (pas de SQL concaténé), échappement côté React (pas de `dangerouslySetInnerHTML` sans assainissement).

## Paiements et webhooks

Signature vérifiée quand le fournisseur en fournit une ; anti-rejeu via `PaymentEvent` ; montant et commande recoupés avant tout passage à `SUCCEEDED` ; `PAYMENT_MODE=mock` interdit en production (arrêt au démarrage).

## Fichiers

Type MIME et taille contrôlés avant envoi à Cloudinary. Fichiers numériques privés (type authentifié, URL signée courte), jamais d'URL publique permanente.

## Traçabilité

`AuditLog` pour les actions admin sensibles (rôles, prix, stock, statut de commande, paiement encaissé). Événements de sécurité (échecs de connexion répétés, webhook rejeté) journalisés.

## Secrets

Jamais dans le code ni dans Git. `.env` ignoré, `.env.example` à jour, secrets de CI dans GitHub Actions.
