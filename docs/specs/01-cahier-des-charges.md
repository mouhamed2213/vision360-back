---
type: produit
statut: valide
---

# Cahier des charges — Vision 360

## Objectif

Vendre en ligne les produits de plusieurs secteurs d'activité d'un même client, depuis une seule application, à Dakar d'abord.

## Décisions validées

- Vendeur unique (pas de marketplace). Devise XOF, montants entiers. Français uniquement.
- Produits **physiques** et **numériques**. Les services et réservations sont **hors projet** pour l'instant.
- **Secteurs dynamiques** : créés, renommés, désactivés ou supprimés par l'administrateur. 4 secteurs provisoires au lancement : Mode, Maison, High-tech, Alimentation (renommables, jamais de faux produits en production).
- Catégories hiérarchiques, attributs dynamiques par catégorie, variantes de produit.
- Achat **invité autorisé** ou avec compte.
- Paiement : Wave, Orange Money (**simulés** pour l'instant, vraies API intégrées plus tard par le propriétaire) et paiement à la livraison (réel).
- Produits numériques : lien de téléchargement après paiement confirmé.
- Livraison : Dakar uniquement, frais fixés par zone par l'administrateur, aucun calcul. Un produit peut ne pas nécessiter de livraison.
- Rôles : super admin, gestionnaire catalogue, logistique, comptable, client.
- E-mails via Resend. Images via Cloudinary. Base PostgreSQL sur Supabase.

## Dans le MVP

Secteurs, catégories, produits, variantes, images, attributs ; recherche, filtres, tri, fiche produit ; panier ; commande ; paiement simulé et paiement à la livraison ; livraison par zone ; téléchargements numériques ; stock et mouvements ; comptes et adresses ; administration par rôles ; tableau de bord simple (commandes, chiffre d'affaires, ruptures) ; pages institutionnelles (accueil, contact, CGV, confidentialité).

## Hors MVP (backlog)

Promotions et coupons, avis clients, statistiques avancées, zones hors Dakar, remboursements, services et réservations, autres langues.

## Pages publiques

Accueil, secteur, catégorie, liste de produits (filtres, tri), fiche produit, recherche, panier, checkout, confirmation de commande, suivi de commande (invité), connexion, inscription, vérification e-mail, mot de passe oublié, compte (profil, adresses, commandes), contact, CGV, confidentialité.

## Administration

Tableau de bord, secteurs, catégories et attributs, produits et variantes, stock, commandes, paiements, livraisons et zones, utilisateurs et rôles. Droits par rôle : voir [[02-Architecture/Securite]].

## Parcours critiques (à tester de bout en bout)

1. Inscription, vérification, connexion.
2. Navigation secteur → catégorie → produit.
3. Recherche d'un produit.
4. Ajout au panier, modification.
5. Commande invité puis avec compte.
6. Paiement simulé réussi, échoué, expiré ; paiement à la livraison.
7. Téléchargement d'un produit numérique après paiement.
8. Historique des commandes.
9. Administration : créer un produit, traiter une commande.
