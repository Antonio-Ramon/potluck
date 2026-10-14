import type { OpenAPIV3 } from 'openapi-types';

const errorBody: OpenAPIV3.MediaTypeObject = {
  schema: { $ref: '#/components/schemas/Error' },
};

// Resposta comum a toda escrita (POST/PATCH/PUT/DELETE) vinda de origem não permitida
const forbiddenOrigin: OpenAPIV3.ResponseObject = {
  description: 'Origem não permitida (o `Origin` precisa ser o do app; em desenvolvimento, o do próprio back-end também vale)',
  content: { 'application/json': errorBody },
};

const unauthorized: OpenAPIV3.ResponseObject = {
  description: 'Sem sessão de Host',
  content: { 'application/json': errorBody },
};

const badRequest: OpenAPIV3.ResponseObject = {
  description: 'Corpo inválido (a mensagem diz o que corrigir)',
  content: { 'application/json': errorBody },
};

// List inexistente ou de outro Host: as duas respondem igual, para não revelar que a List existe
const listNotFound: OpenAPIV3.ResponseObject = {
  description: 'List não encontrada (também quando é de outro Host)',
  content: { 'application/json': errorBody },
};

// Item inexistente ou de List de outro Host: mesma ideia do listNotFound
const itemNotFound: OpenAPIV3.ResponseObject = {
  description: 'Item não encontrado (também quando é de List de outro Host)',
  content: { 'application/json': errorBody },
};

const itemIdParam: OpenAPIV3.ParameterObject = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

const listIdParam: OpenAPIV3.ParameterObject = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

const json = (ref: string): { 'application/json': OpenAPIV3.MediaTypeObject } => ({
  'application/json': { schema: { $ref: `#/components/schemas/${ref}` } },
});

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
      List: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          title: { type: 'string', maxLength: 120 },
          eventAt: { type: 'string', format: 'date-time', nullable: true },
          location: { type: 'string', maxLength: 200, nullable: true, description: 'Visível para todos com o link' },
          message: { type: 'string', maxLength: 1000, nullable: true },
          shareCode: { type: 'string', pattern: '^[a-z0-9]{16}$' },
          shareUrl: { type: 'string', format: 'uri', description: 'Share link para enviar aos Guests' },
          closed: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
        },
        required: ['id', 'title', 'eventAt', 'location', 'message', 'shareCode', 'shareUrl', 'closed', 'createdAt'],
      },
      ListSummary: {
        allOf: [
          { $ref: '#/components/schemas/List' },
          {
            type: 'object',
            description: 'Contagem de "X de Y Items completos"',
            properties: {
              itemCount: { type: 'integer', description: 'Y: total de Items' },
              completeItemCount: { type: 'integer', description: 'X: Items Complete' },
            },
            required: ['itemCount', 'completeItemCount'],
          },
        ],
      },
      ListInput: {
        type: 'object',
        description: 'Texto opcional em branco vira null. No PATCH, só os campos enviados mudam, e null apaga um campo opcional.',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120 },
          eventAt: { type: 'string', format: 'date-time', nullable: true, example: '2026-11-20T19:00:00-03:00' },
          location: { type: 'string', maxLength: 200, nullable: true },
          message: { type: 'string', maxLength: 1000, nullable: true },
        },
      },
      Item: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          listId: { type: 'string', format: 'uuid' },
          name: { type: 'string', maxLength: 120 },
          needed: { type: 'integer', minimum: 1, maximum: 999, description: 'Needed: total de unidades de que a casa precisa' },
          description: { type: 'string', maxLength: 500, nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
        required: ['id', 'listId', 'name', 'needed', 'description', 'createdAt'],
      },
      ItemInput: {
        type: 'object',
        description: 'Descrição em branco vira null. No PATCH, só os campos enviados mudam, e null apaga a descrição.',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 120 },
          needed: { type: 'integer', minimum: 1, maximum: 999 },
          description: { type: 'string', maxLength: 500, nullable: true },
        },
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
          '401': unauthorized,
        },
      },
    },
    '/api/lists': {
      get: {
        tags: ['Lists'],
        summary: 'Lists do Host, da mais nova para a mais antiga',
        security: [{ session: [] }],
        responses: {
          '200': {
            description: 'Lists do Host',
            content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/ListSummary' } } } },
          },
          '401': unauthorized,
        },
      },
      post: {
        tags: ['Lists'],
        summary: 'Cria uma List',
        description: 'Só o título é obrigatório. A List nasce aberta e com um Share link aleatório.',
        security: [{ session: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { allOf: [{ $ref: '#/components/schemas/ListInput' }, { type: 'object', required: ['title'] }] },
            },
          },
        },
        responses: {
          '201': { description: 'List criada', content: json('List') },
          '400': badRequest,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '409': { description: 'Limite de Lists por Host atingido (`MAX_LISTS_PER_HOST`)', content: { 'application/json': errorBody } },
        },
      },
    },
    '/api/lists/{id}': {
      parameters: [listIdParam],
      get: {
        tags: ['Lists'],
        summary: 'Uma List do Host',
        security: [{ session: [] }],
        responses: { '200': { description: 'A List', content: json('List') }, '401': unauthorized, '404': listNotFound },
      },
      patch: {
        tags: ['Lists'],
        summary: 'Edita a List',
        security: [{ session: [] }],
        requestBody: { required: true, content: json('ListInput') },
        responses: {
          '200': { description: 'List editada', content: json('List') },
          '400': badRequest,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': listNotFound,
        },
      },
      delete: {
        tags: ['Lists'],
        summary: 'Apaga a List',
        description: 'Exige o título da List digitado em `confirmTitle`. Apaga junto os Items e os Claims.',
        security: [{ session: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { confirmTitle: { type: 'string' } }, required: ['confirmTitle'] },
            },
          },
        },
        responses: {
          '204': { description: 'List apagada' },
          '400': { description: 'Título de confirmação ausente ou diferente', content: { 'application/json': errorBody } },
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': listNotFound,
        },
      },
    },
    '/api/lists/{id}/items': {
      parameters: [listIdParam],
      post: {
        tags: ['Items'],
        summary: 'Cria um Item no fim da ordem da List',
        security: [{ session: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { allOf: [{ $ref: '#/components/schemas/ItemInput' }, { type: 'object', required: ['name', 'needed'] }] },
            },
          },
        },
        responses: {
          '201': { description: 'Item criado', content: json('Item') },
          '400': badRequest,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': listNotFound,
          '409': { description: 'Limite de Items por List atingido (`MAX_ITEMS_PER_LIST`)', content: { 'application/json': errorBody } },
        },
      },
    },
    '/api/items/{id}': {
      parameters: [itemIdParam],
      patch: {
        tags: ['Items'],
        summary: 'Edita o Item',
        security: [{ session: [] }],
        requestBody: { required: true, content: json('ItemInput') },
        responses: {
          '200': { description: 'Item editado', content: json('Item') },
          '400': badRequest,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': itemNotFound,
        },
      },
      delete: {
        tags: ['Items'],
        summary: 'Apaga o Item',
        security: [{ session: [] }],
        responses: { '204': { description: 'Item apagado' }, '401': unauthorized, '403': forbiddenOrigin, '404': itemNotFound },
      },
    },
    '/api/items/{id}/move': {
      parameters: [itemIdParam],
      post: {
        tags: ['Items'],
        summary: 'Move o Item uma posição (↑/↓)',
        description: 'Troca de lugar com o vizinho: `-1` sobe, `1` desce. Na ponta, não faz nada.',
        security: [{ session: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { direction: { type: 'integer', enum: [-1, 1] } }, required: ['direction'] },
            },
          },
        },
        responses: {
          '204': { description: 'Ordem atualizada (ou nada a fazer, na ponta)' },
          '400': badRequest,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': itemNotFound,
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
