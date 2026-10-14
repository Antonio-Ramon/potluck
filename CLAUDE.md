# Potluck

Lista de chá de casa nova compartilhada por link. Antes de codar, leia:

- `briefing.md`: especificação (regras, fluxos, schema, rotas, critérios de aceite).
- `CONTEXT.md`: glossário do domínio. Use esses termos em inglês no código.
- `docs/adr/`: decisões de arquitetura e o porquê.

Convenções: comentários de código em português, textos da interface em pt-BR, nomes de código em inglês.

Front-end com NG-ZORRO (ADR 0005). Antes de usar um componente, leia a documentação dele em `https://ng.ant.design/components/<componente>.en.md` (ex.: `button`, `form`, `upload`). Não carregue o `llms-full.txt` inteiro.

## Agent skills

### Issue tracker

Issues e specs ficam no GitHub (`Antonio-Ramon/potluck`, privado), via `gh`. Ver `docs/agents/issue-tracker.md`.

### Triage labels

Os cinco rótulos canônicos, com os nomes padrão. Ver `docs/agents/triage-labels.md`.

### Domain docs

Contexto único: `CONTEXT.md` e `docs/adr/` na raiz. Ver `docs/agents/domain.md`.
