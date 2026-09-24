import type { OpenAPIV3 } from 'openapi-types';

const errorBody: OpenAPIV3.MediaTypeObject = {
  schema: { $ref: '#/components/schemas/Error' },
};

// Resposta comum a toda escrita (POST/PATCH/PUT/DELETE) vinda de origem não permitida
const forbiddenOrigin: OpenAPIV3.ResponseObject = {
  description: 'Origem não permitida (o `Origin` precisa ser o do app; em desenvolvimento, o do próprio back-end também vale)',
  content: { 'application/json': errorBody },
};

const googleNotConfigured: OpenAPIV3.ResponseObject = {
  description: 'Login com Google não configurado neste ambiente',
  content: { 'application/json': errorBody },
};

// Documento OpenAPI da API. Toda rota registrada precisa aparecer aqui (há teste conferindo).
export const openApiDocument: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: {
    title: 'Potluck API',
    version: '0.0.0',
    description:
      'API do Potluck: Lists de chá de casa nova com Claims em tempo real.\n\n' +
      'Para testar rotas de Host, abra `/auth/google` neste mesmo navegador: o cookie `sid` passa a ir junto nas chamadas daqui.',
  },
  components: {
    securitySchemes: {
      session: { type: 'apiKey', in: 'cookie', name: 'sid', description: 'Sessão do Host, criada pelo login com Google' },
    },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' } }, required: ['error'] },
      Host: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', nullable: true },
          email: { type: 'string', format: 'email' },
          avatarUrl: { type: 'string', format: 'uri', nullable: true },
        },
        required: ['id', 'name', 'email', 'avatarUrl'],
      },
    },
  },
  paths: {
    '/auth/google': {
      get: {
        tags: ['Auth'],
        summary: 'Inicia o login com Google',
        description: 'Redireciona ao Google pedindo os escopos `openid email profile`. Abra no navegador, não pelo "Try it out".',
        responses: { '302': { description: 'Redireciona ao Google' }, '503': googleNotConfigured },
      },
    },
    '/auth/google/callback': {
      get: {
        tags: ['Auth'],
        summary: 'Volta do Google',
        description: 'Cria o Host no primeiro login (ou atualiza nome, e-mail e foto), grava a sessão no cookie `sid` e redireciona.',
        responses: {
          '302': { description: 'Para `/minhas-listas` com a sessão gravada, ou para `/` se o login foi recusado' },
          '503': googleNotConfigured,
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Encerra a sessão',
        responses: { '204': { description: 'Sessão encerrada (também quando não havia sessão)' }, '403': forbiddenOrigin },
      },
    },
    '/api/me': {
      get: {
        tags: ['Auth'],
        summary: 'Host da sessão',
        security: [{ session: [] }],
        responses: {
          '200': { description: 'Host da sessão', content: { 'application/json': { schema: { $ref: '#/components/schemas/Host' } } } },
          '401': { description: 'Sem sessão de Host', content: { 'application/json': errorBody } },
        },
      },
    },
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
