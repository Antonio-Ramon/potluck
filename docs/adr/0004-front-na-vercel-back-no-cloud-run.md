# Front na Vercel, back-end no Cloud Run, como dois projetos

O Angular é publicado como site estático na Vercel e o Node roda no Google Cloud Run. São dois projetos separados. A Vercel sozinha não serve o back-end, porque ele precisa de um processo sempre ligado: o Node escuta o Realtime do Supabase e envia as mudanças por SSE, guarda na memória a contagem do limite por IP e processa imagens grandes com `sharp`, e as funções serverless da Vercel têm duração máxima e recusam requisições acima de 4,5 MB. A Vercel ficou com o front pela facilidade de deploy e de domínio.

## Considered Options

- **Tudo no Cloud Run** (o Express servindo o `dist/` do Angular): um deploy só e nenhum problema de origem cruzada. Descartado pela experiência de deploy e de domínio da Vercel.
- **Tudo na Vercel** com consulta periódica no lugar do SSE: descartado para manter o tempo real e o processamento de imagem no servidor.

## Consequences

- Para o cookie de sessão do Host continuar sendo de primeira parte (o Safari bloqueia cookies de terceiros), a Vercel repassa `/api/*` e `/auth/*` para o Cloud Run via rewrite. O navegador só enxerga o domínio da Vercel, a URL de retorno do Google fica nele e não há CORS nessas rotas.
- A exceção é o SSE dos Guests, uma conexão longa que vai direto ao Cloud Run, com CORS. Não precisa de cookie, porque os dados de uma List já são acessíveis a quem tem o Share link.
- Pelo rewrite, o Cloud Run recebe as requisições vindas da Vercel. O IP real do Guest, usado no limite por requisições, precisa ser lido do cabeçalho de encaminhamento que a Vercel envia.
