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
    {
      name: 'Système',
      description: 'Santé et disponibilité du service',
    },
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
            schema: {
              type: 'string',
              enum: ['true', 'false'],
            },
          },
        ],
        responses: {
          '200': {
            description: 'Service disponible',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/HealthResponse' },
              },
            },
          },
          '400': {
            description: 'Paramètre de requête invalide',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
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
            schema: {
              type: 'string',
              enum: ['true', 'false'],
            },
          },
        ],
        responses: {
          '200': {
            description: 'Service disponible',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/HealthResponse' },
              },
            },
          },
          '400': {
            description: 'Paramètre de requête invalide',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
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
          status: {
            type: 'string',
            enum: ['ok'],
          },
          timestamp: {
            type: 'string',
            format: 'date-time',
          },
          uptimeSeconds: {
            type: 'number',
            description: 'Présent uniquement si verbose=true',
          },
        },
      },
      ErrorDetail: {
        type: 'object',
        required: ['message'],
        properties: {
          path: {
            type: 'string',
          },
          message: {
            type: 'string',
          },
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
              code: {
                type: 'string',
                example: 'VALIDATION_ERROR',
              },
              message: {
                type: 'string',
                example: 'Les données envoyées sont invalides.',
              },
              details: {
                type: 'array',
                items: { $ref: '#/components/schemas/ErrorDetail' },
              },
            },
          },
        },
      },
    },
  },
} as const;
