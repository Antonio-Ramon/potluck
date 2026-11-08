# Potluck

Lista de chá de casa nova compartilhada por link. Antes de codar, leia:

- `briefing.md`: especificação (regras, fluxos, schema, rotas, critérios de aceite).
- `CONTEXT.md`: glossário do domínio. Use esses termos em inglês no código.
- `docs/adr/`: decisões de arquitetura e o porquê.

Convenções: comentários de código em português, textos da interface em pt-BR, nomes de código em inglês.

Front-end com NG-ZORRO (ADR 0005). Antes de usar um componente, leia a documentação dele em `https://ng.ant.design/components/<componente>.en.md` (ex.: `button`, `form`, `upload`). Não carregue o `llms-full.txt` inteiro.

## Design: sem cara de IA (obrigatório)

Toda mudança de UI roda o scanner nos arquivos tocados e não deixa P0 novo (exit 0 = sem P0, exit 2 = tem P0):

```bash
node .claude/skills/avoid-ai-design/scripts/detect.mjs <caminhos alterados> --min=P0
```

Com `--min=P1` ele também lista P1, mas sai com 2 em todo template por causa do K7 (falso positivo, ver abaixo); leia os P1 e não use o exit code.

Use a skill `avoid-ai-design` nas telas do app e a `taste-skill` só na landing (`pages/landing`). As duas cedem ao briefing e ao ADR 0005: o tema do NG-ZORRO é escolha deliberada, não default a remover. Falsos positivos conhecidos e procedência em `.claude/skills/README.md`.

## Agent skills

### Issue tracker

Issues e specs ficam no GitHub (`Antonio-Ramon/potluck`, privado), via `gh`. Ver `docs/agents/issue-tracker.md`.

### Triage labels

Os cinco rótulos canônicos, com os nomes padrão. Ver `docs/agents/triage-labels.md`.

### Domain docs

Contexto único: `CONTEXT.md` e `docs/adr/` na raiz. Ver `docs/agents/domain.md`.
