-- Tempo real: o DELETE em items e claims precisa chegar ao Node com o list_id.
-- Com RLS ligada, o Realtime (postgres_changes) entrega no DELETE só a chave primária do registro apagado,
-- mesmo com "replica identity full" (o filtro está em realtime.apply_rls). Por isso, ao fim de cada comando
-- de DELETE, um trigger avisa os list_id afetados por Broadcast, no tópico privado `list-changes`.
-- Tópico privado: só a chave secreta o assina (realtime.messages tem RLS e nenhuma policy).
-- realtime.send não lança erro (vira aviso): uma falha no aviso nunca desfaz o DELETE.
create function public.broadcast_deleted_list_ids()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  deleted_list_id uuid;
begin
  for deleted_list_id in select distinct d.list_id from deleted_rows d loop
    perform realtime.send(jsonb_build_object('list_id', deleted_list_id), 'deleted', 'list-changes', true);
  end loop;
  return null;
end;
$$;

revoke execute on function public.broadcast_deleted_list_ids() from public, anon, authenticated;

-- Por comando (não por linha): apagar a List leva todos os Items e Claims dela, e o aviso sai uma vez por List
create trigger items_broadcast_deletes
after delete on public.items
referencing old table as deleted_rows
for each statement execute function public.broadcast_deleted_list_ids();

create trigger claims_broadcast_deletes
after delete on public.claims
referencing old table as deleted_rows
for each statement execute function public.broadcast_deleted_list_ids();
