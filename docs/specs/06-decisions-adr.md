---
type: adr
---

# Décisions d'architecture

| ADR | Décision                                                                        | Pourquoi                                                                                                                                                                                          | Statut               |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 001 | Monolithe modulaire                                                             | Un seul déploiement, modules découpés par domaine, pas de complexité réseau                                                                                                                       | Validée              |
| 002 | React + Vite, pas Next.js                                                       | Stack de base du propriétaire ; SEO par balises, sitemap et JSON-LD, pré-rendu envisagé après le MVP si besoin                                                                                    | Validée              |
| 003 | PostgreSQL sur Supabase, accès via Prisma uniquement                            | Base gérée ; Supabase n'est utilisé que comme PostgreSQL (ni Auth ni Storage)                                                                                                                     | Validée              |
| 004 | Montants XOF entiers, snapshots de commande                                     | Pas d'erreurs d'arrondi ; commandes immuables                                                                                                                                                     | Validée              |
| 005 | Attributs en JSONB validés par Zod                                              | Souple sans table EAV ; 4 types seulement                                                                                                                                                         | Validée              |
| 006 | Rôles par enum + matrice de permissions en code                                 | Simple et testable ; table de permissions seulement si les droits doivent être éditables                                                                                                          | Validée              |
| 007 | `PaymentProvider` commun, MockProvider temporaire                               | Les vraies API arriveront plus tard ; même chemin de code                                                                                                                                         | Validée              |
| 008 | Réservation de stock atomique avec expiration (15 min)                          | Évite la survente sans verrou long                                                                                                                                                                | Validée              |
| 009 | Cookies httpOnly SameSite Strict, refresh rotatif                               | Pas de jeton lisible par JavaScript                                                                                                                                                               | Validée              |
| 010 | Cloudinary pour images et fichiers numériques privés                            | Un seul fournisseur de fichiers                                                                                                                                                                   | Validée              |
| 011 | Activation/désactivation des moyens de paiement (`PaymentSettings`) par l'admin | Permet de désactiver Wave et Orange Money (ne laisser que le paiement à la livraison) si les API mobile money ne sont pas encore disponibles, tout en conservant `PaymentProvider`/`MockProvider` | Validée (2026-12-11) |

Ajouter ici toute décision structurante prise en cours de route (date, contexte, choix, conséquences).
