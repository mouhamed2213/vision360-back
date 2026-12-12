---
type: produit
statut: valide
---

# Règles métier

## Prix et commande

- Montants en XOF, entiers. Aucun flottant.
- `OrderItem` enregistre un **snapshot** (nom, libellé de variante, SKU, type, prix unitaire, quantité, total de ligne). Modifier un produit ne change jamais une commande existante.
- Total = somme des lignes + frais de livraison. Les frais viennent de la `DeliveryZone` choisie, ou valent 0 si aucune ligne ne nécessite de livraison.
- Référence de commande unique et lisible, format proposé `V360-AAMMJJ-XXXXXX` (6 caractères aléatoires non ambigus). À confirmer.
- Statuts : `PENDING_PAYMENT → CONFIRMED → PROCESSING → SHIPPED → DELIVERED`, plus `CANCELLED` et `EXPIRED`. Une transition illégale est refusée par le service.

## Invité

Commande possible sans compte avec nom, e-mail et téléphone. L'invité suit sa commande avec la référence et un jeton secret (hash en base). À la connexion, un panier invité est fusionné dans le panier du compte.

## Stock

- Disponible = `onHand − reserved`. Produits numériques : pas de stock.
- Réservation atomique à la création de commande (une seule instruction conditionnelle, jamais lecture puis écriture). Rupture = refus clair.
- Mobile money : réservation expirante (15 minutes proposées). À l'expiration sans paiement, la commande passe `EXPIRED` et le stock est libéré.
- Paiement confirmé : `onHand` diminue, `reserved` est libéré, un `StockMovement(SALE)` est écrit.
- Paiement à la livraison : réservation à la commande, libérée si annulée.
- Tout changement de `onHand` écrit un `StockMovement`.

## Paiement

- Jamais considéré réussi sur la foi du frontend. Seul un webhook vérifié ou un appel serveur de vérification passe un paiement à `SUCCEEDED`, avec contrôle du montant et idempotence (`idempotencyKey`, `PaymentEvent` unique par méthode et identifiant d'événement).
- Wave et Orange Money passent par l'interface `PaymentProvider`. L'implémentation actuelle est un **MockProvider** (même chemin : initialisation puis webhook simulé). Il est interdit en production (l'app refuse de démarrer) et sera supprimé à l'intégration réelle.
- Paiement à la livraison : le paiement reste `PENDING` jusqu'à l'encaissement enregistré par la logistique ou le comptable.

## Numérique

Après paiement `SUCCEEDED`, créer un `DownloadToken` par ligne numérique (haché en base, durée et nombre de téléchargements limités). Le fichier n'est jamais exposé par une URL publique permanente.

## Secteurs et catalogue

- Désactiver un secteur masque le secteur, ses catégories et ses produits côté public. Les commandes passées restent intactes.
- Supprimer physiquement un secteur, une catégorie, un produit ou une variante n'est autorisé que s'ils n'ont jamais été commandés ; sinon on archive.
- Les attributs d'un produit sont validés par un schéma Zod construit depuis les `AttributeDefinition` de sa catégorie (héritage des catégories parentes).
- Un produit sans variante réelle reçoit une variante par défaut (prix et stock vivent sur la variante).

## Livraison

Zone Dakar au départ ; l'admin ajoute d'autres zones et fixe les frais. Aucune règle de calcul au-delà du frais de zone.
