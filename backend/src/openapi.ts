import type { OpenAPIV3 } from 'openapi-types';

// Documento OpenAPI da API. Toda rota registrada precisa aparecer aqui (há teste conferindo).
export const openApiDocument: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: {
    title: 'Potluck API',
    version: '0.0.0',
    description: 'API do Potluck: Lists de chá de casa nova com Claims em tempo real.',
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Sistema'],
        summary: 'Confere se o back-end está no ar',
        responses: {
          '200': {
            description: 'No ar',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { ok: { type: 'boolean', enum: [true] } }, required: ['ok'] },
              },
            },
          },
        },
      },
    },
  },
};
