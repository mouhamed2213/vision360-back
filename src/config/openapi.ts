export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Vision 360 API',
    version: '0.1.0',
    description:
      'API e-commerce multi-secteurs Vision 360 (Sénégal, XOF, français). Les paiements Wave et Orange Money sont simulés au MVP (MockProvider).',
  },
  servers: [
    {
      url: '/',
      description: 'Serveur courant',
    },
  ],
  tags: [
    { name: 'Système', description: 'Santé et disponibilité du service' },
    { name: 'Authentification', description: 'Inscription, connexion, sessions et mots de passe' },
    { name: 'Catalogue public', description: 'Secteurs et catégories actifs' },
    { name: 'Administration', description: 'Gestion des secteurs, catégories et attributs' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Système'],
        summary: 'Vérifier la santé du service',
        parameters: [
          {
            name: 'verbose',
            in: 'query',
            required: false,
            description: 'Retourne des métadonnées supplémentaires (uptime) si "true".',
            schema: { type: 'string', enum: ['true', 'false'] },
          },
        ],
        responses: {
          '200': {
            description: 'Service disponible',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } },
            },
          },
          '400': {
            description: 'Paramètre de requête invalide',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
    },
    '/api/v1/health': {
      get: {
        tags: ['Système'],
        summary: 'Vérifier la santé du service (préfixe /api/v1)',
        parameters: [
          {
            name: 'verbose',
            in: 'query',
            required: false,
            description: 'Retourne des métadonnées supplémentaires (uptime) si "true".',
            schema: { type: 'string', enum: ['true', 'false'] },
          },
        ],
        responses: {
          '200': {
            description: 'Service disponible',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } },
            },
          },
          '400': {
            description: 'Paramètre de requête invalide',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
    },
    '/api/v1/auth/register': {
      post: {
        tags: ['Authentification'],
        summary: 'Créer un compte client',
        responses: {
          '201': { description: 'Compte créé, e-mail de vérification envoyé' },
          '400': { description: 'Erreur de validation' },
          '409': { description: 'Adresse e-mail déjà utilisée' },
        },
      },
    },
    '/api/v1/auth/login': {
      post: {
        tags: ['Authentification'],
        summary: 'Se connecter (cookies HttpOnly, Secure, SameSite=Strict)',
        responses: {
          '200': { description: 'Connexion réussie' },
          '401': { description: 'Identifiants invalides' },
        },
      },
    },
    '/api/v1/auth/refresh': {
      post: {
        tags: ['Authentification'],
        summary: 'Renouveler la session (refresh token rotatif)',
        responses: {
          '200': { description: 'Session renouvelée' },
          '401': { description: 'Session invalide, expirée ou révoquée' },
        },
      },
    },
    '/api/v1/auth/logout': {
      post: {
        tags: ['Authentification'],
        summary: 'Révoquer le refresh token et effacer les cookies',
        responses: {
          '200': { description: 'Déconnexion réussie' },
        },
      },
    },
    '/api/v1/auth/verify-email': {
      post: {
        tags: ['Authentification'],
        summary: 'Vérifier une adresse e-mail via jeton unique',
        responses: {
          '200': { description: 'Adresse e-mail vérifiée' },
          '400': { description: 'Jeton invalide ou expiré' },
        },
      },
    },
    '/api/v1/auth/resend-verification': {
      post: {
        tags: ['Authentification'],
        summary: 'Renvoyer un e-mail de vérification (réponse neutre)',
        responses: {
          '200': { description: 'Demande traitée' },
        },
      },
    },
    '/api/v1/auth/forgot-password': {
      post: {
        tags: ['Authentification'],
        summary: 'Demander une réinitialisation de mot de passe (réponse neutre)',
        responses: {
          '200': { description: 'Demande traitée' },
        },
      },
    },
    '/api/v1/auth/reset-password': {
      post: {
        tags: ['Authentification'],
        summary: 'Réinitialiser le mot de passe et révoquer les sessions actives',
        responses: {
          '200': { description: 'Mot de passe réinitialisé' },
          '400': { description: 'Jeton invalide ou expiré' },
        },
      },
    },
    '/api/v1/auth/me': {
      get: {
        tags: ['Authentification'],
        summary: 'Retourne le profil de l’utilisateur authentifié',
        responses: {
          '200': { description: 'Utilisateur authentifié' },
          '401': { description: 'Authentification requise' },
        },
      },
    },
    '/api/v1/sectors': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Lister les secteurs actifs et leurs catégories actives',
        responses: { '200': { description: 'Liste des secteurs actifs' } },
      },
    },
    '/api/v1/sectors/{slug}': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Détail d’un secteur actif par slug',
        responses: {
          '200': { description: 'Secteur actif' },
          '404': { description: 'Secteur introuvable ou inactif' },
        },
      },
    },
    '/api/v1/categories': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Arbre des catégories actives (filtrable par query ?sector=)',
        responses: { '200': { description: 'Arbre des catégories actives' } },
      },
    },
    '/api/v1/products': {
      get: {
        tags: ['Catalogue public'],
        summary:
          'Lister les produits actifs (recherche plein texte, filtres JSONB, tri, pagination)',
        responses: { '200': { description: 'Liste paginée des produits actifs' } },
      },
    },
    '/api/v1/products/{slug}': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Fiche produit complète (variantes, stock, images, produits similaires)',
        responses: {
          '200': { description: 'Fiche produit' },
          '404': { description: 'Produit introuvable ou inactif' },
        },
      },
    },
    '/api/v1/search': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Recherche plein texte française dans le catalogue',
        responses: { '200': { description: 'Résultats paginés' } },
      },
    },
    '/api/v1/cart': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Récupérer le panier courant (invité ou connecté)',
        responses: { '200': { description: 'Panier courant' } },
      },
      delete: {
        tags: ['Catalogue public'],
        summary: 'Vider le panier courant',
        responses: { '200': { description: 'Panier vidé' } },
      },
    },
    '/api/v1/cart/items': {
      post: {
        tags: ['Catalogue public'],
        summary: 'Ajouter une variante au panier avec contrôle de disponibilité',
        responses: {
          '200': { description: 'Panier mis à jour' },
          '409': { description: 'Stock insuffisant' },
        },
      },
    },
    '/api/v1/cart/items/{id}': {
      patch: {
        tags: ['Catalogue public'],
        summary: 'Modifier la quantité d’une ligne panier',
        responses: { '200': { description: 'Panier mis à jour' } },
      },
      delete: {
        tags: ['Catalogue public'],
        summary: 'Retirer une ligne du panier',
        responses: { '200': { description: 'Panier mis à jour' } },
      },
    },
    '/api/v1/sitemap.xml': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Sitemap XML dynamique des secteurs et produits actifs',
        responses: { '200': { description: 'XML sitemap' } },
      },
    },
    '/api/v1/robots.txt': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Directives robots.txt',
        responses: { '200': { description: 'Texte robots.txt' } },
      },
    },
    '/api/v1/admin/products': {
      get: {
        tags: ['Administration'],
        summary: 'Lister tous les produits (paginé)',
        responses: { '200': { description: 'Liste admin paginée' } },
      },
      post: {
        tags: ['Administration'],
        summary: 'Créer un produit physique ou numérique avec variantes et attributs validés',
        responses: { '201': { description: 'Produit créé' } },
      },
    },
    '/api/v1/admin/products/{id}': {
      patch: {
        tags: ['Administration'],
        summary: 'Modifier un produit (revalidation des attributs dynamiques)',
        responses: { '200': { description: 'Produit mis à jour' } },
      },
      delete: {
        tags: ['Administration'],
        summary: 'Supprimer un produit non commandé (409 si déjà commandé)',
        responses: { '204': { description: 'Produit supprimé' } },
      },
    },
    '/api/v1/admin/products/{id}/images': {
      post: {
        tags: ['Administration'],
        summary: 'Uploader une image produit vers Cloudinary (MIME + taille contrôlés)',
        responses: { '201': { description: 'Image ajoutée' } },
      },
    },
    '/api/v1/admin/stock': {
      get: {
        tags: ['Administration'],
        summary: 'Lister les niveaux de stock par variante physique',
        responses: { '200': { description: 'Liste paginée des stocks' } },
      },
    },
    '/api/v1/admin/stock/movements': {
      get: {
        tags: ['Administration'],
        summary: 'Journal des mouvements de stock',
        responses: { '200': { description: 'Mouvements paginés' } },
      },
    },
    '/api/v1/admin/stock/receipt': {
      post: {
        tags: ['Administration'],
        summary: 'Enregistrer une réception de stock (+qty)',
        responses: { '200': { description: 'Stock mis à jour' } },
      },
    },
    '/api/v1/admin/stock/adjustment': {
      post: {
        tags: ['Administration'],
        summary: 'Enregistrer un ajustement de stock (+/- delta avec motif)',
        responses: {
          '200': { description: 'Stock ajusté' },
          '409': { description: 'Stock inférieur au réservé' },
        },
      },
    },
    '/api/v1/admin/stock/expire': {
      post: {
        tags: ['Administration'],
        summary: 'Expirer les réservations des commandes PENDING_PAYMENT dépassées',
        responses: { '200': { description: 'Identifiants des commandes expirées' } },
      },
    },
    '/api/v1/delivery-zones': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Lister les zones de livraison actives et leurs frais en XOF',
        responses: { '200': { description: 'Zones actives' } },
      },
    },
    '/api/v1/orders': {
      post: {
        tags: ['Catalogue public'],
        summary: 'Créer une commande depuis le panier courant en transaction (snapshots + stock)',
        responses: {
          '201': { description: 'Commande créée (et jeton suivi si invité)' },
          '409': { description: 'Stock insuffisant' },
        },
      },
    },
    '/api/v1/orders/{reference}': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Consulter une commande (propriétaire connecté ou jeton secret invité)',
        responses: {
          '200': { description: 'Détail de la commande' },
          '403': { description: 'Accès refusé' },
        },
      },
    },
    '/api/v1/admin/delivery-zones': {
      get: {
        tags: ['Administration'],
        summary: 'Lister toutes les zones de livraison',
        responses: { '200': { description: 'Zones' } },
      },
      post: {
        tags: ['Administration'],
        summary: 'Créer une zone de livraison',
        responses: { '201': { description: 'Zone créée' } },
      },
    },
    '/api/v1/admin/orders': {
      get: {
        tags: ['Administration'],
        summary: 'Lister les commandes (paginé, recherche, filtre statut)',
        responses: { '200': { description: 'Commandes' } },
      },
    },
    '/api/v1/admin/orders/{id}/status': {
      patch: {
        tags: ['Administration'],
        summary:
          'Changer le statut d’une commande (transitions validées, libération stock sur annulation)',
        responses: {
          '200': { description: 'Statut mis à jour' },
          '409': { description: 'Transition de statut interdite' },
        },
      },
    },
    '/api/v1/admin/shipments/{orderId}': {
      patch: {
        tags: ['Administration'],
        summary: 'Mettre à jour l’expédition d’une commande',
        responses: { '200': { description: 'Expédition mise à jour' } },
      },
    },
    '/api/v1/payments/methods': {
      get: {
        tags: ['Catalogue public'],
        summary:
          'Lister les moyens de paiement activés (Wave, Orange Money, COD) et le mode (mock/live)',
        responses: { '200': { description: 'Configuration des moyens de paiement' } },
      },
    },
    '/api/v1/payments/{orderId}/initiate': {
      post: {
        tags: ['Catalogue public'],
        summary: 'Initier un paiement pour une commande (simulés Wave/Orange Money ou COD)',
        responses: {
          '201': { description: 'Paiement initié' },
          '409': { description: 'Moyen de paiement désactivé ou commande expirée' },
        },
      },
    },
    '/api/v1/payments/{id}/status': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Consulter le statut d’un paiement',
        responses: { '200': { description: 'Statut du paiement' } },
      },
    },
    '/api/v1/webhooks/payments/{method}': {
      post: {
        tags: ['Système'],
        summary: 'Réceptionner un webhook signé (HMAC) de paiement simulé avec idempotence',
        responses: {
          '200': { description: 'Webhook traité ou doublon ignoré' },
          '401': { description: 'Signature invalide' },
        },
      },
    },
    '/api/v1/downloads/{token}': {
      get: {
        tags: ['Catalogue public'],
        summary: 'Consommer un jeton de téléchargement numérique (TTL + compteur décrémenté)',
        responses: {
          '200': { description: 'Lien de téléchargement signé et compteur restant' },
          '410': { description: 'Jeton expiré ou quota atteint' },
        },
      },
    },
    '/api/v1/admin/payments': {
      get: {
        tags: ['Administration'],
        summary: 'Lister les paiements (paginé, filtrable par statut et méthode)',
        responses: { '200': { description: 'Liste des paiements' } },
      },
    },
    '/api/v1/admin/payments/settings': {
      get: {
        tags: ['Administration'],
        summary: 'Consulter les réglages d’activation des moyens de paiement',
        responses: { '200': { description: 'Réglages actuels' } },
      },
      patch: {
        tags: ['Administration'],
        summary: 'Activer ou désactiver Wave, Orange Money ou le paiement à la livraison',
        responses: { '200': { description: 'Réglages mis à jour' } },
      },
    },
    '/api/v1/admin/payments/{id}/collect-cod': {
      post: {
        tags: ['Administration'],
        summary: 'Marquer un paiement à la livraison comme encaissé et valider la sortie de stock',
        responses: { '200': { description: 'Paiement COD encaissé' } },
      },
    },
    '/api/v1/admin/users': {
      get: {
        tags: ['Administration'],
        summary: 'Lister les utilisateurs (paginé, recherche, filtres rôle/statut — SUPER_ADMIN)',
        responses: { '200': { description: 'Liste des utilisateurs' } },
      },
    },
    '/api/v1/admin/users/{id}': {
      patch: {
        tags: ['Administration'],
        summary: 'Modifier le rôle ou le statut actif d’un utilisateur (SUPER_ADMIN)',
        responses: { '200': { description: 'Utilisateur mis à jour' } },
      },
    },
    '/api/v1/admin/dashboard': {
      get: {
        tags: ['Administration'],
        summary: 'Indicateurs clés filtrés selon les permissions du rôle connecté',
        responses: {
          '200': { description: 'Statistiques autorisées' },
          '403': { description: 'Accès refusé' },
        },
      },
    },
    '/api/v1/me': {
      get: {
        tags: ['Authentification'],
        summary: 'Consulter le profil du client connecté',
        responses: { '200': { description: 'Profil utilisateur' } },
      },
      patch: {
        tags: ['Authentification'],
        summary: 'Modifier le profil du client connecté',
        responses: { '200': { description: 'Profil mis à jour' } },
      },
      delete: {
        tags: ['Authentification'],
        summary: 'Supprimer/anonymiser le compte sans détruire les commandes historiques',
        responses: { '204': { description: 'Compte supprimé' } },
      },
    },
    '/api/v1/me/addresses': {
      get: {
        tags: ['Authentification'],
        summary: 'Lister les adresses du client connecté',
        responses: { '200': { description: 'Adresses du client' } },
      },
      post: {
        tags: ['Authentification'],
        summary: 'Ajouter une adresse de livraison',
        responses: { '201': { description: 'Adresse créée' } },
      },
    },
    '/api/v1/me/addresses/{id}': {
      patch: {
        tags: ['Authentification'],
        summary: 'Modifier une adresse appartenant au client connecté',
        responses: { '200': { description: 'Adresse mise à jour' } },
      },
      delete: {
        tags: ['Authentification'],
        summary: 'Supprimer une adresse appartenant au client connecté',
        responses: { '204': { description: 'Adresse supprimée' } },
      },
    },
    '/api/v1/me/orders': {
      get: {
        tags: ['Authentification'],
        summary: 'Historique paginé des commandes du client connecté',
        responses: { '200': { description: 'Commandes du client' } },
      },
    },
    '/api/v1/me/orders/{reference}': {
      get: {
        tags: ['Authentification'],
        summary: 'Détail d’une commande du client connecté (dont téléchargements numériques)',
        responses: { '200': { description: 'Détail de la commande' } },
      },
    },
    '/api/v1/me/orders/{reference}/downloads/{orderItemId}': {
      post: {
        tags: ['Authentification'],
        summary: 'Télécharger un article numérique depuis l’espace client (décrément atomique)',
        responses: { '200': { description: 'Lien signé temporaire et compteur restant' } },
      },
    },
    '/api/v1/admin/sectors': {
      get: {
        tags: ['Administration'],
        summary: 'Lister tous les secteurs (actifs et inactifs)',
        responses: { '200': { description: 'Liste complète' }, '403': { description: 'Refusé' } },
      },
      post: {
        tags: ['Administration'],
        summary: 'Créer un secteur',
        responses: { '201': { description: 'Secteur créé' }, '409': { description: 'Doublon' } },
      },
    },
    '/api/v1/admin/sectors/{id}': {
      patch: {
        tags: ['Administration'],
        summary: 'Modifier ou désactiver un secteur',
        responses: { '200': { description: 'Secteur mis à jour' } },
      },
      delete: {
        tags: ['Administration'],
        summary: 'Supprimer un secteur vide (refusé 409 si catégories ou commandes liées)',
        responses: {
          '204': { description: 'Supprimé' },
          '409': { description: 'Dépendances existantes' },
        },
      },
    },
    '/api/v1/admin/categories': {
      get: {
        tags: ['Administration'],
        summary: 'Lister toutes les catégories',
        responses: { '200': { description: 'Liste complète' } },
      },
      post: {
        tags: ['Administration'],
        summary: 'Créer une catégorie',
        responses: { '201': { description: 'Catégorie créée' } },
      },
    },
    '/api/v1/admin/categories/{id}': {
      patch: {
        tags: ['Administration'],
        summary: 'Modifier ou désactiver une catégorie',
        responses: { '200': { description: 'Catégorie mise à jour' } },
      },
      delete: {
        tags: ['Administration'],
        summary:
          'Supprimer une catégorie vide (refusé 409 si sous-catégories, produits ou commandes)',
        responses: {
          '204': { description: 'Supprimée' },
          '409': { description: 'Dépendances existantes' },
        },
      },
    },
    '/api/v1/admin/attribute-definitions': {
      get: {
        tags: ['Administration'],
        summary: 'Lister les définitions d’attributs par catégorie',
        responses: { '200': { description: 'Liste des attributs' } },
      },
      post: {
        tags: ['Administration'],
        summary: 'Créer une définition d’attribut (TEXT, NUMBER, ENUM, BOOLEAN)',
        responses: { '201': { description: 'Attribut créé' } },
      },
    },
    '/api/v1/admin/attribute-definitions/{id}': {
      patch: {
        tags: ['Administration'],
        summary: 'Modifier une définition d’attribut',
        responses: { '200': { description: 'Attribut mis à jour' } },
      },
      delete: {
        tags: ['Administration'],
        summary: 'Supprimer une définition d’attribut',
        responses: { '204': { description: 'Supprimé' } },
      },
    },
  },
  components: {
    schemas: {
      HealthResponse: {
        type: 'object',
        required: ['status', 'timestamp'],
        properties: {
          status: { type: 'string', enum: ['ok'] },
          timestamp: { type: 'string', format: 'date-time' },
          uptimeSeconds: { type: 'number', description: 'Présent uniquement si verbose=true' },
        },
      },
      ErrorDetail: {
        type: 'object',
        required: ['message'],
        properties: {
          path: { type: 'string' },
          message: { type: 'string' },
        },
      },
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'details'],
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Les données envoyées sont invalides.' },
              details: { type: 'array', items: { $ref: '#/components/schemas/ErrorDetail' } },
            },
          },
        },
      },
    },
  },
} as const;
