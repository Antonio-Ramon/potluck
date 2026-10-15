-- Schema do Potluck (briefing.md, seção 5), com três ajustes em relação ao briefing:
-- 1. view list_summary para "Minhas listas" (itens completos e número de convidados);
-- 2. views com security_invoker, como pede o verificador de segurança do Supabase;
-- 3. search_path fixo (vazio) nas funções, com nomes qualificados pelo schema.
--
-- Todo acesso ao banco é feito pelo Node com a chave secreta, que ignora a RLS.
-- A RLS fica ligada e sem policies, para que as chaves publicáveis não acessem nada.

create extension if not exists unaccent with schema extensions;

-- Normaliza o Guest name para agrupamento: sem acento, minúsculo, espaços colapsados
create or replace function public.guest_name_key(p_name text)
returns text
language sql
stable
set search_path = ''
as $$
  select lower(extensions.unaccent(regexp_replace(trim(p_name), '\s+', ' ', 'g')))
$$;

create table public.hosts (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email text not null,
  name text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table public.lists (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.hosts(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  event_at timestamptz,
  location text check (char_length(location) <= 200),
  message text check (char_length(message) <= 1000),
  cover_image_path text,
  share_code text not null unique check (share_code ~ '^[a-z0-9]{16}$'),
  closed_at timestamptz,                       -- não nulo = Closed
  created_at timestamptz not null default now()
);

create index on public.lists (host_id);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text check (char_length(description) <= 500),
  image_path text,
  quantity_needed int not null check (quantity_needed between 1 and 999),
  sort_order int not null,
  created_at timestamptz not null default now()
);

create index on public.items (list_id, sort_order);

create table public.claims (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,   -- desnormalizado para rotear eventos do Realtime
  -- "no action" (padrão), não "restrict": apagar a List apaga Items e Claims no mesmo comando
  -- e a checagem só acontece no fim; apagar um Item com Claims continua falhando
  item_id uuid not null references public.items(id),
  guest_name text not null check (char_length(trim(guest_name)) between 2 and 80),
  guest_name_key text not null,
  quantity int not null check (quantity > 0),
  cancel_token_hash text not null,
  created_at timestamptz not null default now()
);

create index on public.claims (item_id);
create index on public.claims (list_id);

-- Proteção dos Claims: Needed nunca abaixo do Claimed
create or replace function public.items_guard_needed()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_claimed int;
begin
  if new.quantity_needed < old.quantity_needed then
    select coalesce(sum(quantity), 0) into v_claimed from public.claims where item_id = new.id;
    if new.quantity_needed < v_claimed then
      raise exception 'Já há % unidade(s) escolhida(s). Cancele as escolhas antes.', v_claimed;
    end if;
  end if;
  return new;
end;
$$;

create trigger items_guard_needed
before update of quantity_needed on public.items
for each row execute function public.items_guard_needed();

-- Claim atômico: trava o Item, confere List aberta e Remaining, e só então grava
create or replace function public.claim_item(
  p_list_id uuid,
  p_item_id uuid,
  p_guest_name text,
  p_quantity int,
  p_cancel_token_hash text
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_item public.items%rowtype;
  v_closed_at timestamptz;
  v_claimed int;
  v_id uuid;
begin
  select * into v_item from public.items where id = p_item_id and list_id = p_list_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  select closed_at into v_closed_at from public.lists where id = p_list_id;
  if v_closed_at is not null then
    raise exception 'Esta lista foi encerrada.';
  end if;

  select coalesce(sum(quantity), 0) into v_claimed from public.claims where item_id = p_item_id;

  if p_quantity < 1 or p_quantity > (v_item.quantity_needed - v_claimed) then
    raise exception 'Quantidade indisponível. Restam apenas % unidade(s).', (v_item.quantity_needed - v_claimed);
  end if;

  insert into public.claims (list_id, item_id, guest_name, guest_name_key, quantity, cancel_token_hash)
  values (
    p_list_id,
    p_item_id,
    regexp_replace(trim(p_guest_name), '\s+', ' ', 'g'),
    public.guest_name_key(p_guest_name),
    p_quantity,
    p_cancel_token_hash
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Reduction: tira 1 unidade de um Claim; chegando a 0, é Cancellation (apaga)
-- p_as_host = true só é passado pelo Node depois de conferir que a sessão é do Host da List
create or replace function public.reduce_claim(p_claim_id uuid, p_cancel_token_hash text, p_as_host boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_claim public.claims%rowtype;
  v_closed_at timestamptz;
begin
  select * into v_claim from public.claims where id = p_claim_id for update;
  if not found then
    raise exception 'Escolha não encontrada.';
  end if;

  if not p_as_host then
    if p_cancel_token_hash is null or v_claim.cancel_token_hash <> p_cancel_token_hash then
      raise exception 'Você não pode alterar esta escolha.';
    end if;
    select closed_at into v_closed_at from public.lists where id = v_claim.list_id;
    if v_closed_at is not null then
      raise exception 'Esta lista foi encerrada.';
    end if;
  end if;

  if v_claim.quantity > 1 then
    update public.claims set quantity = quantity - 1 where id = p_claim_id;
  else
    delete from public.claims where id = p_claim_id;
  end if;
end;
$$;

-- Troca a posição do Item com o vizinho (direction: -1 = subir, 1 = descer)
create or replace function public.move_item(p_item_id uuid, p_direction int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_item public.items%rowtype;
  v_other public.items%rowtype;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  if p_direction < 0 then
    select * into v_other from public.items
    where list_id = v_item.list_id and sort_order < v_item.sort_order
    order by sort_order desc limit 1 for update;
  else
    select * into v_other from public.items
    where list_id = v_item.list_id and sort_order > v_item.sort_order
    order by sort_order asc limit 1 for update;
  end if;

  if not found then
    return;  -- já está na ponta
  end if;

  update public.items set sort_order = v_other.sort_order where id = v_item.id;
  update public.items set sort_order = v_item.sort_order where id = v_other.id;
end;
$$;

-- Estado de cada Item com os chips agrupados por Guest name
create view public.item_status
with (security_invoker = true)
as
with groups as (
  select
    item_id,
    guest_name_key,
    (array_agg(guest_name order by created_at))[1] as guest_name,
    sum(quantity)::int as quantity,
    min(created_at) as first_at,
    json_agg(json_build_object('id', id, 'quantity', quantity) order by created_at) as claims
  from public.claims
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
  i.created_at,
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
from public.items i
left join groups g on g.item_id = i.id
group by i.id;

-- "Minhas listas": cada List com "X de Y Items completos" e o número de Guests distintos (por Guest name)
create view public.list_summary
with (security_invoker = true)
as
select
  l.*,
  (select count(*) from public.items i where i.list_id = l.id)::int as item_count,
  (
    select count(*)
    from public.items i
    where i.list_id = l.id
      and i.quantity_needed <= (select coalesce(sum(c.quantity), 0) from public.claims c where c.item_id = i.id)
  )::int as complete_item_count,
  (select count(distinct c.guest_name_key) from public.claims c where c.list_id = l.id)::int as guest_count
from public.lists l;

-- Acesso: só o Node (chave secreta). Chaves publicáveis não enxergam nada.
alter table public.hosts enable row level security;
alter table public.lists enable row level security;
alter table public.items enable row level security;
alter table public.claims enable row level security;

revoke all on public.hosts, public.lists, public.items, public.claims, public.item_status, public.list_summary
  from anon, authenticated;
revoke execute on function public.guest_name_key(text) from public, anon, authenticated;
revoke execute on function public.claim_item(uuid, uuid, text, int, text) from public, anon, authenticated;
revoke execute on function public.reduce_claim(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.move_item(uuid, int) from public, anon, authenticated;

-- Realtime: o Node escuta as três tabelas. "replica identity full" faz o DELETE trazer list_id.
alter table public.items replica identity full;
alter table public.claims replica identity full;
alter publication supabase_realtime add table public.lists, public.items, public.claims;

-- Storage: bucket público com caminhos imprevisíveis (lists/<listId>/...). O Node grava só WebP já reduzido.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', true, 5242880, array['image/webp']);
