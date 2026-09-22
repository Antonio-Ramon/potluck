# Login com Google feito pelo próprio Node, sem Supabase Auth

O login do Host com Google é implementado no Node (Passport, `passport-google-oauth20`) com sessão própria; o Supabase é usado só como banco e Storage. Escolhido para o Node ter controle total do fluxo de autenticação, mesmo com o Supabase Auth disponível de graça.

## Considered Options

- **Supabase Auth com provedor Google, conduzido pelo Node** (`@supabase/ssr`, PKCE): menos código de sessão e renovação para manter. Descartado em favor de controle próprio.
- **Login direto no front com `supabase-js`**: violaria o [ADR 0001](./0001-node-como-unica-porta-para-o-supabase.md).

## Consequences

- O projeto mantém a própria tabela de Hosts (identificados pelo `sub` do Google) em vez de `auth.users`.
- O Node acessa o banco com a `service_role`, que ignora a RLS; a regra "só o Host de uma List mexe nela" vive no Node, não em policies do Postgres.
- As sessões não podem viver na memória do processo: o Cloud Run desliga e troca instâncias.
