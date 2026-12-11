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
