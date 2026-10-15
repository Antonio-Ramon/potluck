# Briefing: Potluck

> Documento de contexto para o Claude Code. Descreve o objetivo, as decisões tomadas, o modelo de dados, a API, as regras de negócio e os critérios de aceite.
>
> - Vocabulário do domínio: [`CONTEXT.md`](./CONTEXT.md). Use exatamente esses termos no código, em inglês (List, Item, Claim, Guest, Host, Share link, Closed, Reduction, Cancellation, Guest name, Needed, Claimed, Remaining, Complete).
> - Decisões de arquitetura e o porquê: [`docs/adr/`](./docs/adr/).

---

## 1. Objetivo

App web onde qualquer pessoa cria a **List** do seu chá de casa nova e a compartilha com os convidados por um **Share link**.

- O **Host** entra com a conta Google, cria uma ou mais Lists e cadastra os Items (nome, quantidade, descrição, imagem).
- O **Guest** abre o Share link, sem login, e faz **Claims**: "vou levar N unidades deste Item". Todo mundo vê em tempo real quem vai levar o quê.

Uso pontual por evento, com poucas dezenas de Guests por List. Tudo cabe no plano gratuito do Supabase.

## 2. Stack e hospedagem

| Camada | Tecnologia | Onde roda |
|---|---|---|
| Front-end | Angular 22 (CLI 22.1.x), NG-ZORRO 22 (`ng-zorro-antd`) | Vercel (site estático) |
| Back-end | Node 24 + Express + TypeScript estrito | Google Cloud Run, projeto GCP **novo**, região `southamerica-east1` |
| Banco / Storage / Realtime | Supabase (Postgres + Storage + Realtime), projeto **novo e exclusivo** em `sa-east-1`, plano Free | Supabase |
| Login | Google OAuth 2.0 via Passport (`passport-google-oauth20`) no próprio Node | — |

Decisões estruturais (ver ADRs):

- **ADR 0001:** o front **nunca** fala com o Supabase. Leitura, escrita, tempo real e login passam pelo Node, o único que conhece as credenciais do Supabase.
- **ADR 0002:** várias Lists, cada uma com um Host.
- **ADR 0003:** login com Google feito no Node (sem Supabase Auth), com sessão própria em cookie.
- **ADR 0004:** front na Vercel e back no Cloud Run. A Vercel repassa `/api/*` e `/auth/*` para o Cloud Run (rewrite), então para o navegador é tudo a mesma origem e o cookie é de primeira parte. O SSE vai direto ao Cloud Run.
- **ADR 0005:** componentes de interface com NG-ZORRO, sem Tailwind.

### 2.1 Repositório (monorepo com npm workspaces)

```
/
├── CONTEXT.md
├── briefing.md
├── docs/adr/
├── supabase/migrations/      # schema do banco (aplicado pelo MCP do Supabase ou pela CLI)
├── package.json              # "workspaces": ["frontend", "backend", "shared"]
├── shared/                   # tipos compartilhados (formatos da API)
│   └── src/index.ts
├── backend/
│   ├── src/
│   │   ├── main.ts           # subida: lê a config, escolhe as implementações e escuta a porta
│   │   ├── app.ts            # fábrica do Express a partir das dependências (seam de teste)
│   │   ├── openapi.ts        # documento OpenAPI servido pelo Swagger UI em /docs
│   │   ├── config.ts         # leitura e validação das variáveis de ambiente
│   │   ├── store/            # interface de armazenamento + implementações em memória e Supabase (change-feed.ts: canal do Realtime)
│   │   ├── auth/             # Passport Google, cookie de sessão, guarda requireHost
│   │   ├── routes/           # public.ts, host.ts, auth.ts, sse.ts
│   │   ├── realtime.ts       # recebe o feed de mudanças do Store (Realtime do Supabase) e distribui aos streams SSE
│   │   ├── images.ts         # sharp + upload/remoção no Storage
│   │   └── share-code.ts
│   ├── Dockerfile            # imagem do Cloud Run (contexto de build = raiz)
│   └── cloudbuild.yaml       # build da imagem no Cloud Build (seção 6.8)
└── frontend/
    ├── vercel.json           # rewrites /api e /auth + fallback de SPA
    ├── proxy.conf.json       # dev: /api e /auth → localhost:3000
    └── src/app/...
```

## 3. Regras de negócio

### List
1. Uma List pertence a exatamente um Host. Um Host tem no máximo **5** Lists (`MAX_LISTS_PER_HOST`).
2. Campos: **título** (obrigatório, até 120 caracteres), **data e hora**, **local**, **mensagem** e **imagem de capa**, todos opcionais.
3. O campo local mostra o aviso: *"Visível para todos com o link."*
4. Cada List tem um **Share link** `/l/<código>`, com código aleatório de **16 caracteres** `[a-z0-9]`. O Host pode gerar um novo, e o antigo para de funcionar na hora (inclusive os streams SSE abertos com ele).
5. O Host pode deixar a List **Closed** (botão "Encerrar lista") e reabrir depois. Numa List Closed, os Guests veem tudo, mas não fazem Claims, Reductions nem Cancellations. O Host continua podendo editar tudo.
6. O Host pode **apagar** a List digitando o título para confirmar. Items, Claims e imagens no Storage vão junto.

### Item
7. Um Item pertence a uma List. Máximo de **100** Items por List (`MAX_ITEMS_PER_LIST`).
8. Campos: **nome** (obrigatório, até 120), **Needed** (inteiro de 1 a 999), **descrição** (opcional, até 500) e **imagem** (opcional).
9. O Host ordena os Items com botões ↑/↓.
10. Na visão do Guest, primeiro vêm os Items com Remaining > 0 e depois os Complete, cada grupo na ordem definida pelo Host.
11. **Proteção dos Claims (validada no banco):** o Needed não pode ficar abaixo do Claimed, e um Item com Claims não pode ser apagado. A mensagem é *"Já há X unidade(s) escolhida(s). Cancele as escolhas antes."* Renomear e editar a descrição são livres.

### Claim
12. Um Claim registra o Item, o Guest name, a quantidade, a data/hora e o hash de um token de Cancellation.
13. A soma dos Claims de um Item **nunca** ultrapassa o Needed. Isso é garantido pela função `claim_item`, com `for update` no Item.
14. Se dois Guests disputarem o que restava, o segundo recebe *"Quantidade indisponível. Restam apenas X unidade(s)."* e a tela atualiza com o saldo real.
15. Quando Remaining = 0, o Item fica **Complete** ("Completo ✓") e o botão "Vou levar" some.

### Guest name e agrupamento
16. Os Claims de um mesmo Item com o mesmo Guest name aparecem num **único chip**, com as quantidades somadas: "Maria (2)".
17. Dois nomes são o mesmo Guest name quando diferem só em maiúsculas, acentos ou espaços extras ("José  Silva" = "jose silva"). O chip mostra o nome digitado no primeiro Claim.
18. Nome com 2 a 80 caracteres.

### Reduction e Cancellation
19. Quando um Claim é criado, o Node gera um **token de Cancellation** aleatório, devolve ao navegador uma única vez e guarda só o hash (SHA-256).
20. No aparelho que fez Claims de um chip, o chip mostra **"−1"**. Quando só resta 1 unidade daquele aparelho no chip, o botão vira **"Desfazer"**. Cada clique reduz em 1 o Claim mais recente do aparelho naquele chip, e um Claim que chega a 0 é apagado.
21. Um aparelho só reduz as unidades que ele mesmo criou. Se a Maria fez 1 no celular e 1 no notebook, o celular vê "Maria (2)" mas só consegue reduzir 1.
22. Aumentar = fazer um Claim novo, que entra no mesmo chip.
23. Não há prazo para Reduction e Cancellation, exceto quando a List está Closed.
24. Na tela de edição, o Host vê "−1"/"Desfazer" em **todos** os chips da própria List, sem precisar de token, para corrigir qualquer Claim (por exemplo, a pedido de um Guest que trocou de celular). Isso vale também com a List Closed.

### Guest (identidade)
25. Ao abrir a List, aparece *"Como você se chama?"* com a opção *"Só quero olhar"*.
26. Quem pulou recebe o pedido de nome ao clicar em "Vou levar". Nenhum Claim é feito sem nome.
27. O nome fica salvo no aparelho (`localStorage`), vale para todas as Lists e aparece no cabeçalho como *"Olá, Maria · trocar"*.
28. Todo mundo com o Share link vê os Guest names e as quantidades.

### Tempo real
29. As telas abertas de uma List (Guest e Host) atualizam sozinhas quando alguém faz um Claim, uma Reduction ou uma Cancellation, ou quando o Host edita a List ou os Items, inclusive em correções feitas à mão pelo Table Editor do Supabase.

### Conta
30. Em "Minhas listas" há o botão **"Excluir minha conta"**, que apaga o Host, todas as Lists dele, os Claims e as imagens, com confirmação.

## 4. Fluxos

### 4.1 Visitante sem Share link → Host
1. `/`: página inicial com uma frase ("Monte a lista do seu chá de casa nova e compartilhe com os convidados") e o botão **"Criar minha lista"**. Quem já está logado vai direto para `/minhas-listas`.
2. "Criar minha lista" leva a `/auth/google` → Google → `/auth/google/callback` → `/minhas-listas`.
3. `/minhas-listas`: cards das Lists (título, data, "X de Y Items completos"), botão **"Nova lista"** (bloqueado no limite, com a mensagem *"Você atingiu o limite de 5 listas. Apague uma antiga para criar outra."*), link "Sair" e "Excluir minha conta".
4. `/minhas-listas/:id`: edição da List.
   - Cabeçalho: título, data, local, mensagem e capa editáveis. Share link com botão **"Copiar"** e **"Gerar novo link"**. Botões **"Encerrar/Reabrir lista"**, **"Ver como convidado"** e **"Apagar lista"**.
   - Items: adicionar, editar (nome, Needed, descrição, imagem), ↑/↓ e apagar. Erros da regra 11 aparecem no próprio formulário.
   - Chips de Claims em cada Item, com as ações do Host (regra 24).

### 4.2 Guest
1. Abre `/l/<código>` e vê o cabeçalho da List (capa, título, data, local, mensagem). Se a List estiver Closed, aparece a faixa *"Esta lista foi encerrada pelo anfitrião."*
2. Recebe o pedido de nome (regras 25 a 27).
3. Vê os cards dos Items: imagem, nome, descrição, "X de Y já escolhido(s)", barra de progresso e chips "Nome (qtd)".
4. Clica em **"Vou levar"**, e um formulário inline se abre no card (um aberto por vez): quantidade de 1 até o Remaining e o botão **Confirmar**. O nome vem do aparelho.
5. Em caso de sucesso, o formulário fecha e o chip aparece. Em caso de erro, a mensagem aparece no formulário, que continua aberto, e o card mostra o saldo atualizado.
6. Nos chips do próprio aparelho, usa "−1"/"Desfazer".
7. Share link inválido ou regenerado: *"Esta lista não existe ou o link mudou. Peça o link novo a quem te convidou."*

### 4.3 Páginas fixas
- `/privacidade`: que dados são guardados (conta Google do Host, dados da List, Guest names), que todos com o Share link veem Guest names e local, como excluir a conta e um e-mail de contato.

## 5. Modelo de dados (Supabase / Postgres)

Todo acesso ao banco é feito pelo Node com a **chave secreta** (`service_role` / `sb_secret_...`), que ignora a RLS. Por isso a autorização ("este Host é dono desta List") é checada **no Node**, e as invariantes de dados (quantidades, closed, proteção de Claims) ficam **no banco**. A RLS fica ligada e sem policies, para que as chaves publicáveis não acessem nada.

O schema está em [`supabase/migrations/20261015175157_schema.sql`](supabase/migrations/20261015175157_schema.sql), já aplicado no projeto Supabase `potluck` (`sa-east-1`, ref `gdwwwmgctnylqrxzxgdp`). Ele cria:

- as tabelas `hosts`, `lists`, `items` e `claims` (com os limites de tamanho e de quantidade em `check`);
- `guest_name_key` (normaliza o Guest name: sem acento, minúsculo, espaços colapsados);
- o trigger `items_guard_needed` (Needed nunca abaixo do Claimed);
- as funções `claim_item` (Claim atômico), `reduce_claim` (Reduction/Cancellation) e `move_item` (↑/↓);
- a view `item_status` (Claimed, Remaining e chips agrupados por Guest name) e a view `list_summary` ("X de Y Items completos" e número de Guests de "Minhas listas");
- RLS ligada e sem policies, e `revoke` de tudo para `anon` e `authenticated`;
- `replica identity full` em `items` e `claims`, e as três tabelas na publicação `supabase_realtime`;
- o trigger `items_broadcast_deletes` / `claims_broadcast_deletes` (migration `20261015201936_realtime_deletes.sql`), que avisa por Broadcast o `list_id` dos DELETE em `items` e `claims` (seção 6.4);
- o bucket `images` (seção 5.1).

Em relação ao SQL original do briefing, a migration acrescenta a view `list_summary`, a coluna `created_at` em `item_status`, `security_invoker` nas views e `search_path` vazio nas funções (com nomes qualificados), como pede o verificador de segurança do Supabase. Mudanças de schema entram como migration nova nessa pasta, nunca editando uma já aplicada.

Pontos de atenção:

- `for update` em `claim_item` é o que garante a atomicidade; não remover. O `update` do Host no Needed trava a mesma linha, então o trigger e o Claim se serializam.
- A FK `claims.item_id` usa o padrão `no action` **de propósito**, e não `restrict` (ver o comentário no SQL).
- Apagar a List ou o Host no banco não apaga as imagens no Storage. O Node remove o prefixo `lists/<listId>/` **antes** de apagar no banco.
- Limites de Lists por Host e Items por List são checados no Node, antes do insert.

### 5.1 Storage

- Bucket `images` **público**, com caminhos imprevisíveis:
  - capa: `lists/<listId>/cover-<uuid>.webp`
  - Item: `lists/<listId>/items/<itemId>-<uuid>.webp`
- O `<img>` do front carrega a URL pública direto. É só leitura de arquivo e nenhuma chave vai ao navegador, então o ADR 0001 continua valendo. A alternativa seria o Node servir as imagens, gastando banda do Cloud Run.
- Ao trocar uma imagem, o Node grava a nova, atualiza o caminho no banco e apaga a antiga.
- Com `STORE_DRIVER=supabase` as imagens vão para o bucket (`backend/src/images/supabase.ts`), com `Cache-Control: max-age=3600`: o caminho nunca se repete, mas o arquivo pode ser apagado, e 1 hora é o TTL que o Supabase recomenda nesse caso. Com `memory`, ficam em memória (seção 6.5).

## 6. Back-end (Node / Express)

### 6.1 Variáveis de ambiente (Secret Manager no Cloud Run)

| Variável | Uso |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | cliente Supabase (nunca vai ao front) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth. Obrigatórias em produção; sem elas, fora de produção, o login fica desligado (`/auth/google` responde 503) |
| `SESSION_SECRET` | assinatura do cookie (mín. 32 caracteres). Obrigatória em produção; em desenvolvimento há um padrão |
| `PUBLIC_BASE_URL` | URL pública da Vercel (monta o callback do OAuth e os Share links). Obrigatória em produção; padrão em desenvolvimento: `http://localhost:4200` |
| `CORS_ORIGIN` | origem da Vercel, liberada **só** nas rotas `/sse/*`. Padrão: a origem do `PUBLIC_BASE_URL` |
| `MAX_LISTS_PER_HOST` (5), `MAX_ITEMS_PER_LIST` (100) | limites |
| `PORT` (3000) | porta HTTP (o Cloud Run define sozinho; a imagem Docker usa 8080) |
| `STORE_DRIVER` (`memory`) | `memory` ou `supabase`; as variáveis do Supabase só são exigidas com `supabase` |
| `SUPABASE_PUBLISHABLE_KEY` | só testes: `npm run test:supabase -w backend` roda a suíte da API contra o projeto real, banco e bucket `images` (lê as `SUPABASE_*` do ambiente ou do `backend/.env`, apaga o que gravou; as imagens de teste ficam sob `tests/` no bucket) e confere que esta chave não lê nem grava nada |
| `ENABLE_API_DOCS` | `true`/`false`; Swagger em `/docs`. Padrão: ligado fora de produção (`NODE_ENV=production`) |

### 6.2 Sessão e login
- `cookie-session` com cookie `sid` `httpOnly`, `secure`, `SameSite=Lax`, assinado com `SESSION_SECRET`, validade de 30 dias. Conteúdo: `{ hostId }`. O `secure` segue o protocolo da requisição: o app usa `trust proxy = 1`, então atrás do Cloud Run (HTTPS, `X-Forwarded-Proto`) o cookie sai `secure`; em `http://localhost`, não.
- Passport Google com os escopos `openid email profile`, numa instância própria do Passport e sem a sessão dele (a sessão é o cookie acima). No callback, faz upsert em `hosts` por `google_sub` (atualizando e-mail, nome e foto) e redireciona para `/minhas-listas`; login recusado volta para `/`.
- A estratégia do Google entra em `createApp` como dependência (`googleStrategy`); os testes passam uma estratégia simulada (`test/helpers.ts`, `signInAsHost`) que atravessa o mesmo callback.
- Guarda `requireHost` (`src/auth/session.ts`): 401 sem sessão de um Host existente; o Host fica disponível por `currentHost(res)`.
- Nas rotas `POST`/`PATCH`/`PUT`/`DELETE`, confere se o cabeçalho `Origin` é o `PUBLIC_BASE_URL` (defesa extra contra CSRF, além do `SameSite`); sem `Origin`, recusa. Fora de produção e com `ENABLE_API_DOCS` ligado, a origem do próprio back-end também vale, para o Swagger fazer escritas. Recusa com 403.

### 6.3 Rotas

Todas passam pela Vercel (`/api`, `/auth`), exceto `/sse`.

**Sistema**
| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/health` | `{ ok: true }` (checagem de saúde) |
| GET | `/docs`, `/docs/openapi.json` | Swagger UI e documento OpenAPI, só com `ENABLE_API_DOCS` |

Convenção: routers são montados sem prefixo e declaram o caminho completo, para o teste de cobertura do OpenAPI enxergar todas as rotas.

Nomes dos campos: as rotas do Host (`/api/me`, `/api/lists`, `/api/items`, `/api/claims`) respondem em camelCase (`eventAt`, `shareUrl`, `needed`). A visão pública (`/api/public/lists/:shareCode`) e o SSE respondem em snake_case, nos formatos de `PublicList` e `ItemStatus` da seção 7, os mesmos da view `item_status`. A diferença é intencional e o front trata cada formato no seu serviço (`HostListService` e `PublicListService`).

**Auth**
| Método | Rota | O que faz |
|---|---|---|
| GET | `/auth/google` | inicia o OAuth |
| GET | `/auth/google/callback` | finaliza, grava a sessão e redireciona |
| POST | `/auth/logout` | limpa a sessão |
| GET | `/api/me` | `{ id, name, email, avatarUrl }` ou 401 |
| DELETE | `/api/me` | exclui a conta (Storage primeiro, depois `delete from hosts`); exige `{ confirmEmail }` igual ao e-mail do Host |

**Públicas (Guest)**, identificadas pelo Share link
| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/public/lists/:shareCode` | cabeçalho da List + `item_status` na ordem do Guest (regra 10) |
| POST | `/api/public/lists/:shareCode/items/:itemId/claims` | body `{ guestName, quantity }` → `{ claimId, cancelToken }` |
| POST | `/api/public/claims/:claimId/reduce` | body `{ cancelToken }` |

**Host** (exigem sessão e conferem se a List é do Host)
| Método | Rota | O que faz |
|---|---|---|
| GET/POST | `/api/lists` | listar / criar (com limite) |
| GET/PATCH/DELETE | `/api/lists/:id` | detalhe / editar / apagar (`DELETE` exige `{ confirmTitle }` igual ao título) |
| POST | `/api/lists/:id/close`, `/api/lists/:id/reopen` | Closed |
| POST | `/api/lists/:id/share-code` | gera novo Share link |
| PUT/DELETE | `/api/lists/:id/cover` | capa (multipart) |
| POST | `/api/lists/:id/items` | cria Item (com limite; `sort_order` = máximo + 1) |
| PATCH/DELETE | `/api/items/:id` | edita / apaga (os erros do banco viram 409 com a mensagem) |
| POST | `/api/items/:id/move` | `{ direction: -1 \| 1 }` |
| PUT/DELETE | `/api/items/:id/image` | imagem (multipart) |
| POST | `/api/claims/:id/reduce` | Reduction feita pelo Host (`p_as_host = true`) |

**Tempo real** (direto no Cloud Run, com CORS)
| Método | Rota | O que faz |
|---|---|---|
| GET | `/sse/lists/:shareCode` | `text/event-stream`: envia o estado completo da List ao conectar e a cada mudança |

A tela do Host usa o mesmo stream, pelo Share link da List.

### 6.4 Tempo real
- Cada instância abre **um** canal do Supabase Realtime (`postgres_changes` em `lists`, `items`, `claims`) com a chave secreta. O canal abre com o primeiro stream SSE da instância e fecha quando o último stream fecha; cada stream novo espera a assinatura do canal ser confirmada antes de ler o estado inicial, para nenhuma mudança escapar entre a leitura e o canal.
- A cada evento, descobre o `list_id` (em `claims` e `items` pelo registro, em `lists` pelo `id`). Com um debounce de ~200 ms por List, recarrega o estado e envia a todos os streams daquela List naquela instância.
- DELETE em `items` e `claims`: com RLS ligada, o Realtime entrega no `old` só a chave primária, mesmo com `replica identity full` (verificado em 15/10/2026 na [documentação de Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) e em `realtime.apply_rls`). Por isso um trigger por comando (`after delete ... for each statement`) chama `realtime.send` com o `list_id` no tópico **privado** `list-changes` (evento `deleted`), que o mesmo canal assina. Sem policy em `realtime.messages`, a chave publicável não entra no tópico.
- Se o `share_code` de uma List mudar ou a List for apagada, encerra os streams abertos com o código antigo.
- A cada 25 s, envia um comentário `: ping` para manter a conexão viva. O `EventSource` do navegador reconecta sozinho, e a reconexão recebe o estado completo.
- Se o canal do Realtime cair (por exemplo, quando o Cloud Run reduz a CPU com a instância ociosa), o Node reconecta ao receber o próximo stream. Cada reabertura usa um cliente do Realtime novo; o antigo é fechado.

### 6.5 Imagens
- `multer` em memória, com limite de **10 MB** e só `image/*`.
- `sharp`: `rotate()` (respeita o EXIF), redimensiona para no máximo 1200 px de largura (`withoutEnlargement`) e converte para WebP com qualidade ~80. Remove os metadados, inclusive o GPS.
- O front também reduz a imagem antes de enviar (canvas, lado maior 1600 px, JPEG 0,85). Isso deixa o upload leve no 4G (uma foto reduzida costuma ter menos de 1 MB). O `sharp` continua sendo a validação final.
- Limite de corpo no rewrite da Vercel (verificado em 14/10/2026): a documentação de [rewrites](https://vercel.com/docs/routing/rewrites) e de [limites](https://vercel.com/docs/limits) não fixa um tamanho máximo de corpo para o rewrite a um destino externo; para ele, só documenta o tempo máximo de 120 s por requisição. O único limite de corpo publicado é o de **4,5 MB** das [Vercel Functions](https://vercel.com/docs/functions/limitations#request-body-size), que o rewrite não usa. Por precaução, o front trata 4,5 MB como teto: não envia imagem que, depois de reduzida, passe de **4 MB**, e avisa o Host para escolher outra foto.
- Com `STORE_DRIVER=memory` (fora de produção), com as imagens em memória, o back-end serve os arquivos em `GET /dev/images/<caminho>` (rota só de desenvolvimento, fora do OpenAPI e dos limites de requisição), e o `ng serve` repassa `/dev` ao back-end. Em produção a rota não existe. Com `STORE_DRIVER=supabase` as URLs são as públicas do bucket, e o front as carrega direto.

### 6.6 Limite de requisições
- `express-rate-limit` em memória.
  - Escritas públicas (Claim e Reduction): 10 por minuto por IP.
  - Uploads: 20 a cada 10 minutos por Host.
  - Demais rotas: 120 por minuto por IP.
- IP do cliente: nas rotas vindas da Vercel, ler `x-vercel-forwarded-for` / `x-real-ip`. Nas rotas `/sse`, usar `trust proxy` do Cloud Run. Risco aceito: quem chama o Cloud Run direto consegue falsificar o cabeçalho.

### 6.7 Share link
- 16 caracteres de `[a-z0-9]` gerados com `crypto.randomInt` (sem viés). Em caso de colisão no `unique`, gera de novo.

### 6.8 Cloud Run
- Região `southamerica-east1`, mínimo 0 e **máximo 2** instâncias, timeout de **3600 s** (SSE), concorrência 250.
- `backend/Dockerfile` multi-stage com Node 24 em `node:24-trixie-slim` (Debian; o `sharp` não funciona bem em Alpine). O contexto do build é a raiz do monorepo, por causa do workspace `@potluck/shared`: `docker build -f backend/Dockerfile -t potluck-backend .`
  - A etapa de build instala as dependências do back-end (`npm ci --workspace backend`) e compila com `tsc -p tsconfig.build.json`. O shared entra só na compilação: o back-end importa apenas tipos dele, que somem do JavaScript.
  - A imagem final tem só as dependências de produção (`npm ci --workspace backend --omit=dev`) e o `backend/dist`, sem devDependencies, testes nem o front. Roda como o usuário `node`, com `NODE_ENV=production` e `PORT=8080` (o Cloud Run define `PORT`).
  - `.dockerignore` e `.gcloudignore` mantêm fora do build os `.env`, os `node_modules`, o front, os testes e a documentação.
- Com `NODE_ENV=production`, o Swagger fica desligado (salvo `ENABLE_API_DOCS=true`), as variáveis de login e sessão são obrigatórias e `DEV_LOGIN=true` impede a subida.
- Variáveis do serviço: `STORE_DRIVER=supabase` como variável comum; `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET` e `PUBLIC_BASE_URL` vindas do Secret Manager (seção 6.1). `CORS_ORIGIN` e os limites ficam no padrão. `ENABLE_API_DOCS` e `DEV_LOGIN` não são definidas.

Deploy (a partir da raiz do repositório; `PROJECT_ID` é o projeto GCP novo):

```bash
gcloud config set project "$PROJECT_ID"

# Uma vez: repositório de imagens no Artifact Registry
gcloud artifacts repositories create potluck --repository-format=docker --location=southamerica-east1

# Uma vez por secret (o valor vem da entrada padrão, sem ficar no histórico do shell)
for name in SUPABASE_URL SUPABASE_SECRET_KEY GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET SESSION_SECRET PUBLIC_BASE_URL; do
  read -rsp "$name: " value && echo
  printf '%s' "$value" | gcloud secrets create "$name" --replication-policy=automatic --data-file=-
done

# Uma vez: a conta de serviço do Cloud Run (a padrão do Compute Engine) lê os secrets
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role=roles/secretmanager.secretAccessor

# A cada deploy: imagem no Cloud Build (backend/cloudbuild.yaml), marcada com o commit
TAG=$(git rev-parse --short HEAD)
gcloud builds submit --config backend/cloudbuild.yaml --substitutions _TAG="$TAG" .

gcloud run deploy potluck-backend \
  --image="southamerica-east1-docker.pkg.dev/$PROJECT_ID/potluck/backend:$TAG" \
  --region=southamerica-east1 \
  --allow-unauthenticated \
  --port=8080 \
  --min-instances=0 \
  --max-instances=2 \
  --timeout=3600 \
  --concurrency=250 \
  --set-env-vars=STORE_DRIVER=supabase \
  --set-secrets=SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_SECRET_KEY=SUPABASE_SECRET_KEY:latest,GOOGLE_CLIENT_ID=GOOGLE_CLIENT_ID:latest,GOOGLE_CLIENT_SECRET=GOOGLE_CLIENT_SECRET:latest,SESSION_SECRET=SESSION_SECRET:latest,PUBLIC_BASE_URL=PUBLIC_BASE_URL:latest
```

- `--allow-unauthenticated` porque o serviço é público: a Vercel repassa `/api/*` e `/auth/*` e o SSE dos Guests chega direto (ADR 0004).
- Conferência depois do deploy: `GET https://<url-do-servico>/api/health` responde 200 e `GET /docs/` responde 404. A URL do serviço vai para os rewrites do `frontend/vercel.json`.
- Os secrets com `:latest` são lidos quando a instância sobe: depois de trocar um valor, um novo `gcloud run deploy` (ou nova revisão) aplica a troca.

## 7. Front-end (Angular 22)

Convenções:
- Componentes standalone (padrão, sem `standalone: true`). Signals para estado, `@if`/`@for` no template, `inject()` para DI.
- TypeScript estrito. Textos da interface em português do Brasil. Nomes de código em inglês, seguindo o `CONTEXT.md`.
- `HttpClient` com `withCredentials` desnecessário (mesma origem). O SSE usa `EventSource` com a URL do Cloud Run (`environment.sseBaseUrl`).

Rotas:
| Rota | Componente | Guarda |
|---|---|---|
| `/` | `LandingPage` | redireciona para `/minhas-listas` se logado |
| `/l/:shareCode` | `GuestListPage` | — |
| `/minhas-listas` | `MyListsPage` | `hostGuard` |
| `/minhas-listas/:id` | `ListEditorPage` | `hostGuard` |
| `/privacidade` | `PrivacyPage` | — |

Serviços:
- `SessionService`: signal `host` a partir de `/api/me`, `logout()`, `deleteAccount()`.
- `PublicListService`: carrega a List pelo Share link, `claim()` e `reduce()`. Assina o `EventSource` e expõe os signals `list`, `items`, `loading`, `error`.
- `HostListService`: CRUD da List e dos Items, uploads e move.
- `GuestDeviceService`: `localStorage`, com toda leitura e escrita em `try/catch`.
  - `casa-nova:guest-name`: o nome.
  - `casa-nova:claims`: `{ [claimId]: cancelToken }`.
  - `ownedUnits(group)`: soma as quantidades dos Claims do grupo cujo id está salvo. `reduceTarget(group)`: o Claim próprio mais recente do grupo.

Tipos compartilhados (`shared/src/index.ts`):

```ts
export interface ClaimRef { id: string; quantity: number }
export interface ClaimGroup {
  guest_name: string;
  guest_name_key: string;
  quantity: number;
  claims: ClaimRef[];
}
export interface ItemStatus {
  id: string;
  list_id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  quantity_needed: number;
  quantity_claimed: number;
  quantity_remaining: number;
  sort_order: number;
  groups: ClaimGroup[];
}
export interface PublicList {
  title: string;
  event_at: string | null;
  location: string | null;
  message: string | null;
  cover_url: string | null;
  closed: boolean;
  items: ItemStatus[];
}
```

Estilo: componentes do NG-ZORRO (importados um a um, standalone), visual limpo e acolhedor. Cores do tema padrão do NG-ZORRO, sem personalização; quando um estilo próprio precisar de cor, usar as variáveis Less do tema (`@primary-color`, `@border-color-split` etc.), nunca valores fixos. Layout com Flex, Grid e Space do NG-ZORRO e CSS por componente, sem Tailwind. Mobile-first (coluna única, largura máxima de ~672 px centralizada), conferido em ~375 px. Antes de usar um componente, consultar a documentação dele em `https://ng.ant.design/components/<componente>.en.md`. Renderizar nomes e textos com interpolação do Angular, sem `innerHTML` nem `bypassSecurityTrust*`.

`vercel.json`:

```json
{
  "rewrites": [
    { "source": "/api/:path*", "destination": "https://<servico>.southamerica-east1.run.app/api/:path*" },
    { "source": "/auth/:path*", "destination": "https://<servico>.southamerica-east1.run.app/auth/:path*" },
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

## 8. Setup

Supabase:
1. Pausar o projeto `list-ai` (o plano Free permite 2 projetos ativos). Feito em 15/10/2026.
2. Criar o projeto `potluck` em `sa-east-1` e aplicar as migrations de `supabase/migrations/` (que também criam o bucket `images`). Feito em 15/10/2026 pelo MCP do Supabase.
3. Colocar `SUPABASE_URL` e `SUPABASE_SECRET_KEY` no `backend/.env` (a chave secreta vem do painel: Project Settings → API Keys).
4. Lembrete: projetos Free pausam após ~7 dias sem uso. Acessar perto da data de cada evento ou manter o tráfego.

Google Cloud (projeto novo):
1. Ativar Cloud Run, Artifact Registry, Cloud Build e Secret Manager.
2. Tela de consentimento OAuth "Externo", com escopos `openid email profile`, link para `/privacidade` e domínio autorizado da Vercel. Publicar em produção quando o app for aberto a outras pessoas (em modo Teste, só até 100 usuários cadastrados).
3. OAuth Client "Aplicativo da Web", com URIs de redirecionamento `http://localhost:4200/auth/google/callback` e `https://<projeto>.vercel.app/auth/google/callback`.
4. Secrets da seção 6.1 no Secret Manager e deploy em `southamerica-east1`.

Local:
```bash
npm install                                  # na raiz (workspaces)
npm run dev -w backend                       # Express em :3000
npm run start -w frontend                    # ng serve em :4200, com proxy.conf.json para /api e /auth
```
- Front: `ng-zorro-antd` instalado no workspace `frontend`, com o tema padrão (sem trocar cores) e o idioma `pt_BR` configurado em `app.config.ts`.
- Vercel: diretório raiz `frontend/`, comando de build `ng build`, saída `dist/frontend/browser`.

## 9. Segurança

- Credenciais do Supabase só no Node. A RLS fica ligada sem policies, e o acesso é revogado para `anon` e `authenticated`.
- A autorização por Host é checada no Node em **toda** rota `/api/lists`, `/api/items` e `/api/claims` (buscando a List e comparando o `host_id`).
- As invariantes ficam no banco: quantidades, Closed, proteção de Claims e tamanho dos campos.
- O token de Cancellation é guardado só como hash. O Share link tem 16 caracteres aleatórios e pode ser regenerado.
- As imagens são reencodadas pelo `sharp` (remove EXIF/GPS e bloqueia arquivos que não são imagem).
- Cookie `httpOnly` + `SameSite=Lax` + checagem de `Origin`.
- Limite de requisições por IP e limites de Lists e Items por Host.

## 10. Fora de escopo agora

- Avisos ao Host (e-mail) sobre Claims e Cancellations.
- Vários Hosts por List (tabela de membros + convite).
- Domínio próprio (entra direto na Vercel, sem mudar o Cloud Run).
- Fechamento automático da List pela data.

## 11. Critérios de aceite

Host
- [ ] Login com Google cria o Host e leva a "Minhas listas". O login continua valendo depois de o Cloud Run escalar para zero.
- [ ] Criar a List com só o título funciona. A 6ª List é recusada com mensagem clara.
- [ ] Capa e imagem de Item de uma foto de celular de ~8 MB chegam ao Storage em WebP ≤ 1200 px e sem EXIF.
- [ ] ↑/↓ muda a ordem, e a visão do Guest reflete na hora.
- [ ] Reduzir o Needed abaixo do Claimed e apagar um Item com Claims são recusados com a mensagem da regra 11.
- [ ] Apagar a List (com o título digitado) remove Items, Claims e imagens do Storage.
- [ ] "Gerar novo link" faz o link antigo mostrar "não existe" e derruba os streams antigos.
- [ ] Um Host não consegue ler nem alterar a List de outro Host (testar trocando ids nas rotas).
- [ ] "Excluir minha conta" apaga tudo do Host, inclusive as imagens.

Guest
- [ ] Share link abre sem login e mostra o pedido de nome com "Só quero olhar".
- [ ] Um Claim de 1 de 3 mantém o Item disponível com Remaining 2. Três Claims de 1 fecham o Item ("Completo ✓"), e ele vai para o fim da lista.
- [ ] Tentar mais que o Remaining é recusado pelo banco com mensagem clara, e a tela mostra o saldo real.
- [ ] Dois navegadores disputando a última unidade: só um consegue.
- [ ] Claims "Maria" e "maria " no mesmo Item aparecem como um chip "Maria (2)".
- [ ] "−1" reduz, e na última unidade o botão vira "Desfazer" e remove. Outro aparelho não vê esses botões no chip.
- [ ] Numa List Closed, "Vou levar", "−1" e "Desfazer" somem e o back-end recusa as chamadas.
- [ ] Um Claim num navegador aparece no outro sem recarregar, e o mesmo vale para uma edição feita à mão no Table Editor.
- [ ] Mais de 10 Claims por minuto do mesmo IP recebem 429.

Geral
- [ ] Chamar o Supabase direto com a chave publicável não lê nem grava nada.
- [ ] Layout utilizável em ~375 px.
- [ ] `ng build` e `tsc` do back-end sem erros nem warnings de tipo.

## 12. Como trabalhar comigo neste projeto

- Ler este briefing, o `CONTEXT.md` e os ADRs antes de gerar código.
- Antes de codar, listar o que for ambíguo.
- Priorizar simplicidade: é um app pequeno, de uso pontual.
- Escrever os comentários de código em português. Nomes de código em inglês, seguindo o glossário.
- Decisão nova que seja difícil de desfazer, surpreendente e resultado de um trade-off real → registrar como ADR em `docs/adr/`.
