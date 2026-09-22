# Node como única porta entre o front e o Supabase

O front Angular não fala com o Supabase: leitura da lista, atualização em tempo real e gravação de escolhas passam todas por um back-end Node, que é o único a conhecer as credenciais do Supabase. A garantia de não ultrapassar a quantidade necessária continua no Postgres (função `claim_item` com `for update`); o Node não a substitui.

## Considered Options

- **Sem Node** (Angular chamando a RPC direto com a chave anon): menos peças para hospedar, e era a recomendação inicial do briefing. Descartado por escolha do dono do projeto.
- **Node só na escrita**, com leitura e Realtime direto do Supabase: descartado em favor de um único ponto de acesso.

## Consequences

- O tempo real para o navegador precisa ser servido pelo Node, e não mais pelo Realtime do Supabase direto no cliente.
- A chave anon deixa de ir para o front; o papel `anon` pode perder o acesso às tabelas e à função.
- O Node precisa de hospedagem que aceite conexões longas.
