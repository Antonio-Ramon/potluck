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
├── package.json              # "workspaces": ["frontend", "backend", "shared"]
├── shared/                   # tipos compartilhados (formatos da API)
│   └── src/index.ts
├── backend/
│   ├── db/001_schema.sql     # rodado no SQL Editor do Supabase
│   ├── src/
│   │   ├── main.ts           # subida: lê a config, escolhe as implementações e escuta a porta
│   │   ├── app.ts            # fábrica do Express a partir das dependências (seam de teste)
│   │   ├── openapi.ts        # documento OpenAPI servido pelo Swagger UI em /docs
│   │   ├── config.ts         # leitura e validação das variáveis de ambiente
│   │   ├── store/            # interface de armazenamento + implementações em memória e Supabase
│   │   ├── auth/             # Passport Google, cookie de sessão, guarda requireHost
│   │   ├── routes/           # public.ts, host.ts, auth.ts, sse.ts
│   │   ├── realtime.ts       # escuta o Realtime do Supabase e distribui aos streams SSE
│   │   ├── images.ts         # sharp + upload/remoção no Storage
│   │   └── share-code.ts
│   └── Dockerfile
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

```sql
-- 001_schema.sql — rodar no SQL Editor do projeto Supabase novo

create extension if not exists unaccent with schema extensions;

-- Normaliza o Guest name para agrupamento: sem acento, minúsculo, espaços colapsados
create or replace function guest_name_key(p_name text)
returns text
language sql
stable
as $$
  select lower(extensions.unaccent(regexp_replace(trim(p_name), '\s+', ' ', 'g')))
$$;

create table hosts (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email text not null,
  name text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table lists (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references hosts(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  event_at timestamptz,
  location text check (char_length(location) <= 200),
  message text check (char_length(message) <= 1000),
  cover_image_path text,
  share_code text not null unique check (share_code ~ '^[a-z0-9]{16}$'),
  closed_at timestamptz,                       -- não nulo = Closed
  created_at timestamptz not null default now()
);

create index on lists (host_id);

create table items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references lists(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text check (char_length(description) <= 500),
  image_path text,
  quantity_needed int not null check (quantity_needed between 1 and 999),
  sort_order int not null,
  created_at timestamptz not null default now()
);

create index on items (list_id, sort_order);

create table claims (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references lists(id) on delete cascade,   -- desnormalizado para rotear eventos do Realtime
  -- "no action" (padrão), não "restrict": apagar a List apaga Items e Claims no mesmo comando
  -- e a checagem só acontece no fim; apagar um Item com Claims continua falhando
  item_id uuid not null references items(id),
  guest_name text not null check (char_length(trim(guest_name)) between 2 and 80),
  guest_name_key text not null,
  quantity int not null check (quantity > 0),
  cancel_token_hash text not null,
  created_at timestamptz not null default now()
);

create index on claims (item_id);
create index on claims (list_id);

-- Proteção dos Claims: Needed nunca abaixo do Claimed
create or replace function items_guard_needed()
returns trigger
language plpgsql
as $$
declare
  v_claimed int;
begin
  if new.quantity_needed < old.quantity_needed then
    select coalesce(sum(quantity), 0) into v_claimed from claims where item_id = new.id;
    if new.quantity_needed < v_claimed then
      raise exception 'Já há % unidade(s) escolhida(s). Cancele as escolhas antes.', v_claimed;
    end if;
  end if;
  return new;
end;
$$;

create trigger items_guard_needed
before update of quantity_needed on items
for each row execute function items_guard_needed();

-- Claim atômico: trava o Item, confere List aberta e Remaining, e só então grava
create or replace function claim_item(
  p_list_id uuid,
  p_item_id uuid,
  p_guest_name text,
  p_quantity int,
  p_cancel_token_hash text
)
returns uuid
language plpgsql
as $$
declare
  v_item items%rowtype;
  v_closed_at timestamptz;
  v_claimed int;
  v_id uuid;
begin
  select * into v_item from items where id = p_item_id and list_id = p_list_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  select closed_at into v_closed_at from lists where id = p_list_id;
  if v_closed_at is not null then
    raise exception 'Esta lista foi encerrada.';
  end if;

  select coalesce(sum(quantity), 0) into v_claimed from claims where item_id = p_item_id;

  if p_quantity < 1 or p_quantity > (v_item.quantity_needed - v_claimed) then
    raise exception 'Quantidade indisponível. Restam apenas % unidade(s).', (v_item.quantity_needed - v_claimed);
  end if;

  insert into claims (list_id, item_id, guest_name, guest_name_key, quantity, cancel_token_hash)
  values (
    p_list_id,
    p_item_id,
    regexp_replace(trim(p_guest_name), '\s+', ' ', 'g'),
    guest_name_key(p_guest_name),
    p_quantity,
    p_cancel_token_hash
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Reduction: tira 1 unidade de um Claim; chegando a 0, é Cancellation (apaga)
-- p_as_host = true só é passado pelo Node depois de conferir que a sessão é do Host da List
create or replace function reduce_claim(p_claim_id uuid, p_cancel_token_hash text, p_as_host boolean)
returns void
language plpgsql
as $$
declare
  v_claim claims%rowtype;
  v_closed_at timestamptz;
begin
  select * into v_claim from claims where id = p_claim_id for update;
  if not found then
    raise exception 'Escolha não encontrada.';
  end if;

  if not p_as_host then
    if p_cancel_token_hash is null or v_claim.cancel_token_hash <> p_cancel_token_hash then
      raise exception 'Você não pode alterar esta escolha.';
    end if;
    select closed_at into v_closed_at from lists where id = v_claim.list_id;
    if v_closed_at is not null then
      raise exception 'Esta lista foi encerrada.';
    end if;
  end if;

  if v_claim.quantity > 1 then
    update claims set quantity = quantity - 1 where id = p_claim_id;
  else
    delete from claims where id = p_claim_id;
  end if;
end;
$$;

-- Troca a posição do Item com o vizinho (direction: -1 = subir, 1 = descer)
create or replace function move_item(p_item_id uuid, p_direction int)
returns void
language plpgsql
as $$
declare
  v_item items%rowtype;
  v_other items%rowtype;
begin
  select * into v_item from items where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  if p_direction < 0 then
    select * into v_other from items
    where list_id = v_item.list_id and sort_order < v_item.sort_order
    order by sort_order desc limit 1 for update;
  else
    select * into v_other from items
    where list_id = v_item.list_id and sort_order > v_item.sort_order
    order by sort_order asc limit 1 for update;
  end if;

  if not found then
    return;  -- já está na ponta
  end if;

  update items set sort_order = v_other.sort_order where id = v_item.id;
  update items set sort_order = v_item.sort_order where id = v_other.id;
end;
$$;

-- Estado de cada Item com os chips agrupados por Guest name
create view item_status as
with groups as (
  select
    item_id,
    guest_name_key,
    (array_agg(guest_name order by created_at))[1] as guest_name,
    sum(quantity)::int as quantity,
    min(created_at) as first_at,
    json_agg(json_build_object('id', id, 'quantity', quantity) order by created_at) as claims
  from claims
  group by item_id, guest_name_key
)
select
  i.id,
  i.list_id,
  i.name,
  i.description,
  i.image_path,
  i.quantity_needed,
  i.sort_order,
  coalesce(sum(g.quantity), 0)::int as quantity_claimed,
  (i.quantity_needed - coalesce(sum(g.quantity), 0))::int as quantity_remaining,
  coalesce(
    json_agg(
      json_build_object(
        'guest_name', g.guest_name,
        'guest_name_key', g.guest_name_key,
        'quantity', g.quantity,
        'claims', g.claims
      )
      order by g.first_at
    ) filter (where g.item_id is not null),
    '[]'::json
  ) as groups
from items i
left join groups g on g.item_id = i.id
group by i.id;

-- Acesso: só o Node (chave secreta). Chaves publicáveis não enxergam nada.
alter table hosts enable row level security;
alter table lists enable row level security;
alter table items enable row level security;
alter table claims enable row level security;

revoke all on hosts, lists, items, claims, item_status from anon, authenticated;
revoke execute on function claim_item(uuid, uuid, text, int, text) from public, anon, authenticated;
revoke execute on function reduce_claim(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function move_item(uuid, int) from public, anon, authenticated;

-- Realtime: o Node escuta as três tabelas. "replica identity full" faz o DELETE trazer list_id.
alter table items replica identity full;
alter table claims replica identity full;
alter publication supabase_realtime add table lists, items, claims;
```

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
| `PORT` (3000) | porta HTTP (o Cloud Run define sozinho) |
| `STORE_DRIVER` (`memory`) | `memory` ou `supabase`; as variáveis do Supabase só são exigidas com `supabase` |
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
- Na subida, cada instância abre **um** canal do Supabase Realtime (`postgres_changes` em `lists`, `items`, `claims`) com a chave secreta.
- A cada evento, descobre o `list_id` (em `claims` e `items` pelo registro, em `lists` pelo `id`). Com um debounce de ~200 ms por List, recarrega o estado e envia a todos os streams daquela List naquela instância.
- Se o `share_code` de uma List mudar ou a List for apagada, encerra os streams abertos com o código antigo.
- A cada 25 s, envia um comentário `: ping` para manter a conexão viva. O `EventSource` do navegador reconecta sozinho, e a reconexão recebe o estado completo.
- Se o canal do Realtime cair (por exemplo, quando o Cloud Run reduz a CPU com a instância ociosa), o Node reconecta ao receber o próximo stream.

### 6.5 Imagens
- `multer` em memória, com limite de **10 MB** e só `image/*`.
- `sharp`: `rotate()` (respeita o EXIF), redimensiona para no máximo 1200 px de largura (`withoutEnlargement`) e converte para WebP com qualidade ~80. Remove os metadados, inclusive o GPS.
- O front também reduz a imagem antes de enviar (canvas, lado maior 1600 px, JPEG 0,85). Isso deixa o upload leve no 4G (uma foto reduzida costuma ter menos de 1 MB). O `sharp` continua sendo a validação final.
- Limite de corpo no rewrite da Vercel (verificado em 14/10/2026): a documentação de [rewrites](https://vercel.com/docs/routing/rewrites) e de [limites](https://vercel.com/docs/limits) não fixa um tamanho máximo de corpo para o rewrite a um destino externo; para ele, só documenta o tempo máximo de 120 s por requisição. O único limite de corpo publicado é o de **4,5 MB** das [Vercel Functions](https://vercel.com/docs/functions/limitations#request-body-size), que o rewrite não usa. Por precaução, o front trata 4,5 MB como teto: não envia imagem que, depois de reduzida, passe de **4 MB**, e avisa o Host para escolher outra foto.
- Fora de produção, com as imagens em memória, o back-end serve os arquivos em `GET /dev/images/<caminho>` (rota só de desenvolvimento, fora do OpenAPI e dos limites de requisição), e o `ng serve` repassa `/dev` ao back-end. Em produção a rota não existe, e as URLs vêm do Supabase Storage.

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
- `Dockerfile` multi-stage com Node 24. O `sharp` precisa da imagem Debian (não Alpine) ou dos binários certos.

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
1. Pausar o projeto `list-ai` (o plano Free permite 2 projetos ativos).
2. Criar um projeto novo em `sa-east-1` e rodar `backend/db/001_schema.sql` no SQL Editor.
3. Criar o bucket `images` no Storage.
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
