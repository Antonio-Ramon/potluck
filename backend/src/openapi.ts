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

// Proteção dos Claims (regra 11): baixar o Needed abaixo do Claimed ou apagar Item com Claims
const claimsProtected: OpenAPIV3.ResponseObject = {
  description:
    'O Item tem Claims: "Já há X unidade(s) escolhida(s). Cancele as escolhas antes." ' +
    '(Needed abaixo do Claimed, ou Item com Claims apagado). Renomear e editar a descrição são livres.',
  content: { 'application/json': errorBody },
};

const itemIdParam: OpenAPIV3.ParameterObject = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

// Claim inexistente ou já apagado (no Host, também quando é de List de outro Host)
const claimNotFound: OpenAPIV3.ResponseObject = {
  description: 'Claim inexistente ou já apagado: "Escolha não encontrada."',
  content: { 'application/json': errorBody },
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

const shareCodeParam: OpenAPIV3.ParameterObject = {
  name: 'shareCode',
  in: 'path',
  required: true,
  description: 'Código do Share link (`/l/<código>`)',
  schema: { type: 'string', pattern: '^[a-z0-9]{16}$' },
};

// Share link inexistente, apagado ou trocado: a mensagem é a que o Guest vê
const publicListNotFound: OpenAPIV3.ResponseObject = {
  description:
    'Share link inexistente ou trocado: "Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou."',
  content: { 'application/json': errorBody },
};

const googleNotConfigured: OpenAPIV3.ResponseObject = {
  description: 'Login com Google não configurado neste ambiente',
  content: { 'application/json': errorBody },
};

// Upload de imagem (capa da List ou imagem do Item), igual nas duas rotas
const imageUpload: OpenAPIV3.RequestBodyObject = {
  required: true,
  description:
    'Arquivo `image/*` de até 10 MB no campo `image`. É reencodado em WebP com até 1200 px de largura, ' +
    'na orientação do EXIF e sem metadados (EXIF, GPS). A imagem anterior, se houver, é apagada.',
  content: {
    'multipart/form-data': {
      schema: { type: 'object', properties: { image: { type: 'string', format: 'binary' } }, required: ['image'] },
    },
  },
};

const imageRejected: OpenAPIV3.ResponseObject = {
  description: 'Sem arquivo no campo `image`, ou arquivo que não é uma imagem',
  content: { 'application/json': errorBody },
};

const imageTooLarge: OpenAPIV3.ResponseObject = {
  description: 'Imagem acima de 10 MB',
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
      'Para testar rotas de Host, abra `/auth/google` neste mesmo navegador: o cookie `sid` passa a ir junto nas chamadas daqui.' +
      '\n\nLimites de requisição (acima deles, `429` com `{ error }`): Claims e Reductions públicos, 10 por minuto por IP; ' +
      'uploads de imagem, 20 a cada 10 minutos por Host; demais rotas, 120 por minuto por IP.',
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
          maxLists: { type: 'integer', description: 'Limite de Lists por Host (`MAX_LISTS_PER_HOST`)' },
        },
        required: ['id', 'name', 'email', 'avatarUrl', 'maxLists'],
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
          coverUrl: { type: 'string', format: 'uri', nullable: true, description: 'URL pública da capa' },
          createdAt: { type: 'string', format: 'date-time' },
        },
        required: ['id', 'title', 'eventAt', 'location', 'message', 'shareCode', 'shareUrl', 'closed', 'coverUrl', 'createdAt'],
      },
      ListSummary: {
        allOf: [
          { $ref: '#/components/schemas/List' },
          {
            type: 'object',
            description: 'Contagem de "X de Y Items completos" e de Guests',
            properties: {
              itemCount: { type: 'integer', description: 'Y: total de Items' },
              completeItemCount: { type: 'integer', description: 'X: Items Complete' },
              guestCount: { type: 'integer', description: 'Guests distintos (por Guest name) com Claim na List' },
            },
            required: ['itemCount', 'completeItemCount', 'guestCount'],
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
          imageUrl: { type: 'string', format: 'uri', nullable: true, description: 'URL pública da imagem' },
          createdAt: { type: 'string', format: 'date-time' },
        },
        required: ['id', 'listId', 'name', 'needed', 'description', 'imageUrl', 'createdAt'],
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
      ClaimGroup: {
        type: 'object',
        description: 'Chip "Maria (2)": os Claims de um Item com o mesmo Guest name, somados',
        properties: {
          guest_name: { type: 'string', description: 'Nome digitado no primeiro Claim do grupo' },
          guest_name_key: { type: 'string', description: 'Guest name normalizado (sem acento, minúsculo, espaços colapsados)' },
          quantity: { type: 'integer', minimum: 1 },
          claims: {
            type: 'array',
            description: 'Do mais antigo para o mais novo',
            items: {
              type: 'object',
              properties: { id: { type: 'string', format: 'uuid' }, quantity: { type: 'integer', minimum: 1 } },
              required: ['id', 'quantity'],
            },
          },
        },
        required: ['guest_name', 'guest_name_key', 'quantity', 'claims'],
      },
      ItemStatus: {
        type: 'object',
        description: 'Item como o Guest vê: Needed, Claimed, Remaining e os chips',
        properties: {
          id: { type: 'string', format: 'uuid' },
          list_id: { type: 'string', format: 'uuid' },
          name: { type: 'string', maxLength: 120 },
          description: { type: 'string', maxLength: 500, nullable: true },
          image_url: { type: 'string', format: 'uri', nullable: true },
          quantity_needed: { type: 'integer', minimum: 1, maximum: 999, description: 'Needed' },
          quantity_claimed: { type: 'integer', minimum: 0, description: 'Claimed: soma dos Claims' },
          quantity_remaining: { type: 'integer', minimum: 0, description: 'Remaining: Needed - Claimed; 0 = Complete' },
          sort_order: { type: 'integer', description: 'Posição na ordem do Host' },
          groups: { type: 'array', items: { $ref: '#/components/schemas/ClaimGroup' } },
        },
        required: [
          'id',
          'list_id',
          'name',
          'description',
          'image_url',
          'quantity_needed',
          'quantity_claimed',
          'quantity_remaining',
          'sort_order',
          'groups',
        ],
      },
      PublicList: {
        type: 'object',
        description: 'List vista pelo Share link. Não traz nada do Host.',
        properties: {
          title: { type: 'string', maxLength: 120 },
          event_at: { type: 'string', format: 'date-time', nullable: true },
          location: { type: 'string', maxLength: 200, nullable: true },
          message: { type: 'string', maxLength: 1000, nullable: true },
          cover_url: { type: 'string', format: 'uri', nullable: true },
          closed: { type: 'boolean', description: 'Closed: o Guest vê tudo, mas não faz Claims, Reductions nem Cancellations' },
          items: {
            type: 'array',
            description: 'Primeiro os Items com Remaining > 0, depois os Complete, cada grupo na ordem do Host',
            items: { $ref: '#/components/schemas/ItemStatus' },
          },
        },
        required: ['title', 'event_at', 'location', 'message', 'cover_url', 'closed', 'items'],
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
    '/auth/dev-login': {
      get: {
        tags: ['Auth'],
        summary: 'Login de desenvolvimento, sem Google',
        description:
          'Só com `DEV_LOGIN=true` e fora de produção (a config recusa subir com ela em produção). ' +
          'Entra como o Host do e-mail informado, criando-o no primeiro acesso, e redireciona como o login com Google. ' +
          'Sem Google configurado, `/auth/google` leva para cá. Abra no navegador, não pelo "Try it out".',
        parameters: [
          { name: 'email', in: 'query', schema: { type: 'string', format: 'email', default: 'dev@potluck.local' } },
          { name: 'name', in: 'query', schema: { type: 'string', maxLength: 80, default: 'Host de desenvolvimento' } },
        ],
        responses: {
          '302': { description: 'Para `/minhas-listas` com a sessão gravada' },
          '400': badRequest,
          '404': { description: 'Login de desenvolvimento desligado', content: { 'application/json': errorBody } },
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
      delete: {
        tags: ['Auth'],
        summary: 'Exclui a conta do Host',
        description:
          'Apaga as imagens de todas as Lists do Host e depois o Host, com as Lists, os Items e os Claims. ' +
          'Encerra a sessão; os Share links das Lists apagadas passam a responder 404. Não tem volta. ' +
          'Exige o e-mail da conta digitado em `confirmEmail` (sem diferenciar maiúsculas).',
        security: [{ session: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { confirmEmail: { type: 'string', format: 'email' } }, required: ['confirmEmail'] },
            },
          },
        },
        responses: {
          '204': { description: 'Conta excluída e sessão encerrada' },
          '400': { description: 'E-mail de confirmação ausente ou diferente do da conta', content: { 'application/json': errorBody } },
          '401': unauthorized,
          '403': forbiddenOrigin,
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
        description: 'Exige o título da List digitado em `confirmTitle`. Apaga junto os Items, os Claims e as imagens.',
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
    '/api/lists/{id}/close': {
      parameters: [listIdParam],
      post: {
        tags: ['Lists'],
        summary: 'Encerra a List (Closed)',
        description:
          'Os Guests continuam vendo a List (`closed: true` na visão pública), mas Claims e Reductions deles ' +
          'respondem 409 "Esta lista foi encerrada.". O Host continua editando a List, os Items e reduzindo Claims. ' +
          'Encerrar uma List já Closed não muda nada.',
        security: [{ session: [] }],
        responses: {
          '200': { description: 'List com `closed: true`', content: json('List') },
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': listNotFound,
        },
      },
    },
    '/api/lists/{id}/reopen': {
      parameters: [listIdParam],
      post: {
        tags: ['Lists'],
        summary: 'Reabre a List',
        description: 'Os Guests voltam a fazer Claims e Reductions. Reabrir uma List aberta não muda nada.',
        security: [{ session: [] }],
        responses: {
          '200': { description: 'List com `closed: false`', content: json('List') },
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': listNotFound,
        },
      },
    },
    '/api/lists/{id}/share-code': {
      parameters: [listIdParam],
      post: {
        tags: ['Lists'],
        summary: 'Gera um novo Share link',
        description:
          'Troca o código do Share link por outro aleatório. O antigo para de funcionar na hora: ' +
          'a visão pública e os Claims por ele respondem 404. Items e Claims continuam na List.',
        security: [{ session: [] }],
        responses: {
          '200': { description: 'List com o novo `shareCode` e `shareUrl`', content: json('List') },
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
          '409': claimsProtected,
        },
      },
      delete: {
        tags: ['Items'],
        summary: 'Apaga o Item',
        security: [{ session: [] }],
        responses: {
          '204': { description: 'Item apagado' },
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': itemNotFound,
          '409': claimsProtected,
        },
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
    '/api/public/lists/{shareCode}': {
      parameters: [shareCodeParam],
      get: {
        tags: ['Público'],
        summary: 'List vista pelo Guest',
        description: 'Sem login: basta o Share link. Traz o cabeçalho da List e os Items na ordem do Guest.',
        responses: { '200': { description: 'A List', content: json('PublicList') }, '404': publicListNotFound },
      },
    },
    '/api/public/lists/{shareCode}/items/{itemId}/claims': {
      parameters: [shareCodeParam, { name: 'itemId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        tags: ['Público'],
        summary: 'Guest faz um Claim',
        description:
          'Sem login. O Guest vai levar `quantity` unidades do Item. Claimed nunca passa do Needed, nem com Claims simultâneos. ' +
          'Claims com o mesmo Guest name no mesmo Item (ignorando maiúsculas, acentos e espaços extras) viram um chip só, ' +
          'com o nome do primeiro. O `cancelToken` volta só nesta resposta (o servidor guarda só o hash SHA-256): ' +
          'guarde-o no aparelho para a Reduction e a Cancellation.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  guestName: { type: 'string', minLength: 2, maxLength: 80, description: 'Guest name, sem os espaços extras' },
                  quantity: { type: 'integer', minimum: 1, description: 'No máximo o Remaining do Item' },
                },
                required: ['guestName', 'quantity'],
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Claim criado',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    claimId: { type: 'string', format: 'uuid' },
                    cancelToken: { type: 'string', description: 'Token de Cancellation; não é devolvido de novo' },
                  },
                  required: ['claimId', 'cancelToken'],
                },
              },
            },
          },
          '400': badRequest,
          '403': forbiddenOrigin,
          '404': {
            description: `${publicListNotFound.description}, ou Item inexistente ou de outra List: "Item não encontrado."`,
            content: { 'application/json': errorBody },
          },
          '409': {
            description:
              'Quantidade acima do Remaining: "Quantidade indisponível. Restam apenas X unidade(s)."; ' +
              'ou List Closed: "Esta lista foi encerrada."',
            content: { 'application/json': errorBody },
          },
        },
      },
    },
    '/api/public/claims/{claimId}/reduce': {
      parameters: [{ name: 'claimId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        tags: ['Público'],
        summary: 'Guest faz uma Reduction',
        description:
          'Sem login. Tira 1 unidade do Claim; na última, o Claim é apagado (Cancellation). ' +
          'Só vale do aparelho que fez o Claim: exige o `cancelToken` devolvido na criação. ' +
          'Não vale com a List Closed.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { cancelToken: { type: 'string', description: 'Token de Cancellation devolvido ao criar o Claim' } },
                required: ['cancelToken'],
              },
            },
          },
        },
        responses: {
          '204': { description: 'Uma unidade a menos (ou Claim apagado, se era a última)' },
          '400': badRequest,
          '403': {
            description: `Token ausente ou de outro Claim: "Você não pode alterar esta escolha."; ou ${forbiddenOrigin.description}`,
            content: { 'application/json': errorBody },
          },
          '404': claimNotFound,
          '409': { description: 'List Closed: "Esta lista foi encerrada."', content: { 'application/json': errorBody } },
        },
      },
    },
    '/sse/lists/{shareCode}': {
      parameters: [shareCodeParam],
      get: {
        tags: ['Tempo real'],
        summary: 'Stream SSE da List',
        description:
          'Sem login: basta o Share link (Guest e Host usam o mesmo stream). Vai direto ao Cloud Run, sem passar pela Vercel; ' +
          'o CORS libera só a origem `CORS_ORIGIN`, e só nas rotas `/sse/*`.\n\n' +
          'Ao conectar, envia um evento `message` com o estado completo da List (o mesmo formato de ' +
          '`GET /api/public/lists/{shareCode}`). A cada Claim, Reduction, Cancellation ou edição do Host, envia o novo estado ' +
          'completo; mudanças seguidas na mesma List se juntam numa janela de ~200 ms. A cada 25 s, envia o comentário `: ping`. ' +
          'Se o Share link for trocado ou a List for apagada, o stream é encerrado (a reconexão recebe `404`).',
        responses: {
          '200': {
            description: 'Stream de eventos: `data: <PublicList em JSON>` a cada estado, e `: ping` para manter a conexão',
            content: { 'text/event-stream': { schema: { type: 'string' } } },
          },
          '404': publicListNotFound,
        },
      },
    },
    '/api/claims/{id}/reduce': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        tags: ['Claims'],
        summary: 'Host faz uma Reduction',
        description:
          'Tira 1 unidade de qualquer Claim das Lists do Host, sem token; na última, o Claim é apagado (Cancellation). ' +
          'Vale também com a List Closed.',
        security: [{ session: [] }],
        responses: {
          '204': { description: 'Uma unidade a menos (ou Claim apagado, se era a última)' },
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': { ...claimNotFound, description: `${claimNotFound.description} Também quando é de List de outro Host.` },
        },
      },
    },
    '/api/lists/{id}/cover': {
      parameters: [listIdParam],
      put: {
        tags: ['Imagens'],
        summary: 'Envia ou troca a capa da List',
        security: [{ session: [] }],
        requestBody: imageUpload,
        responses: {
          '200': { description: 'List com a nova `coverUrl`', content: json('List') },
          '400': imageRejected,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': listNotFound,
          '413': imageTooLarge,
        },
      },
      delete: {
        tags: ['Imagens'],
        summary: 'Remove a capa da List',
        description: 'Apaga o arquivo. Sem capa, não faz nada.',
        security: [{ session: [] }],
        responses: { '204': { description: 'Capa removida' }, '401': unauthorized, '403': forbiddenOrigin, '404': listNotFound },
      },
    },
    '/api/items/{id}/image': {
      parameters: [itemIdParam],
      put: {
        tags: ['Imagens'],
        summary: 'Envia ou troca a imagem do Item',
        security: [{ session: [] }],
        requestBody: imageUpload,
        responses: {
          '200': { description: 'Item com a nova `imageUrl`', content: json('Item') },
          '400': imageRejected,
          '401': unauthorized,
          '403': forbiddenOrigin,
          '404': itemNotFound,
          '413': imageTooLarge,
        },
      },
      delete: {
        tags: ['Imagens'],
        summary: 'Remove a imagem do Item',
        description: 'Apaga o arquivo. Sem imagem, não faz nada.',
        security: [{ session: [] }],
        responses: { '204': { description: 'Imagem removida' }, '401': unauthorized, '403': forbiddenOrigin, '404': itemNotFound },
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
