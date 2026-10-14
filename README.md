# Potluck

![Status](https://img.shields.io/badge/status-fase%201%3A%20back--end-orange)
![Node](https://img.shields.io/badge/Node-24-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![Vitest](https://img.shields.io/badge/testes-Vitest-6E9F18?logo=vitest&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)
![NG-ZORRO](https://img.shields.io/badge/NG--ZORRO-22-1890FF?logo=antdesign&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3FCF8E?logo=supabase&logoColor=white)
![Cloud Run](https://img.shields.io/badge/Cloud%20Run-southamerica--east1-4285F4?logo=googlecloud&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-front-000000?logo=vercel&logoColor=white)

Lista de chá de casa nova compartilhada por link. O anfitrião entra com a conta Google, monta a lista e manda o link. Os convidados, sem login, escolhem o que vão levar e todo mundo vê em tempo real o que ainda falta.

## Como funciona

- **Anfitrião (Host):** entra com Google, cria até 5 listas, cadastra os itens com quantidade, descrição e foto, e pode encerrar a lista ou trocar o link.
- **Convidado (Guest):** abre o link, informa só o nome e escolhe quantas unidades de cada item vai levar. Pode diminuir ou desfazer a escolha pelo mesmo aparelho.
- **Tempo real:** quem está com a lista aberta vê as escolhas dos outros na hora.

## Stack

| Camada | Tecnologia | Onde roda |
|---|---|---|
| Front-end | Angular 22 + NG-ZORRO | Vercel |
| Back-end | Node 24 + Express 5 + TypeScript estrito | Google Cloud Run |
| Dados | Supabase (Postgres, Storage e Realtime), acessado só pelo back-end | Supabase |
| Login | Google OAuth 2.0 via Passport, com sessão em cookie assinado | no próprio back-end |

## Andamento

O projeto é construído em quatro fases, nesta ordem:

1. **Back-end** (concluído): API completa rodando sobre implementações em memória.
2. **Front-end** (próxima): telas em Angular com NG-ZORRO, conversando com o back-end em memória.
3. **Banco de dados:** schema no Supabase e implementação Supabase do armazenamento, das imagens e do tempo real.
4. **Deploy:** back-end no Cloud Run e front na Vercel.

## Rodando localmente

Requer Node 24.

```bash
npm install                     # na raiz (npm workspaces)
cp backend/.env.example backend/.env
npm run dev -w backend          # API em http://localhost:3000
npm start -w frontend           # app em http://localhost:4200 (repassa /api e /auth ao back-end)
npm test                        # testes de todos os workspaces
npm run typecheck
```

Com o back-end no ar, a documentação interativa da API (Swagger) fica em <http://localhost:3000/docs>. As variáveis de ambiente estão explicadas em [`backend/.env.example`](backend/.env.example).

Para entrar como Host sem configurar o Google, ponha `DEV_LOGIN=true` no `backend/.env`: o botão "Criar minha lista" passa a usar o login de desenvolvimento (`/auth/dev-login?email=...&name=...` simula outros Hosts). Os dados ficam em memória e somem quando o back-end reinicia.

Se a porta 4200 estiver ocupada, use `npm start -w frontend -- --port 4300` e `PUBLIC_BASE_URL=http://localhost:4300` no `backend/.env`, senão as escritas são recusadas pela checagem de origem.

## Documentação

- [`briefing.md`](briefing.md): especificação técnica (regras, schema, rotas, setup).
- [`CONTEXT.md`](CONTEXT.md): glossário do domínio.
- [`docs/adr/`](docs/adr/): decisões de arquitetura.
