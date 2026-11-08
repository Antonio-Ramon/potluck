# Skills de design vendorizadas

Duas skills de terceiros (MIT) que evitam UI com cara de gerada por IA. Copiadas do
`pip-matrix` (commit `828a1c5d`), que por sua vez as fixou nestas versões upstream:

| skill | upstream | fixada em | o que é |
|---|---|---|---|
| `avoid-ai-design` | github.com/funboy322/avoid-ai-design | `2b7c71836b06` | Regras de auditoria e reescrita, e um scanner sem dependências (`scripts/detect.mjs`, só `fs`/`path`). |
| `taste-skill` (`design-taste-frontend`) | github.com/Leonxlnx/taste-skill | `f6b76575f949` | Direção de arte para páginas públicas, com checker em Chrome headless. |

As demais skills desta pasta vêm do `npx skills` e estão em `skills-lock.json`. Estas duas
não: foram copiadas à mão, então não atualize pelo CLI.

## Uso

Gate antes de entregar UI (exit 2 = achado P0; o exit considera só o que foi reportado):

```bash
node .claude/skills/avoid-ai-design/scripts/detect.mjs <caminhos alterados> --min=P0
```

Revisão completa: troque por `--min=P1` (ou omita para incluir P2). Neste repo o exit vira 2
em todo template por causa do K7 abaixo, então leia a saída em vez de confiar no exit code.

Para manter uma escolha deliberada, use `avoid-ai-design-ignore: <ID>` na linha (ou logo acima).

## Falsos positivos conhecidos neste repo

- **K7 (sem foco de teclado visível)**: o foco é global em `frontend/src/styles.less`
  (`:focus-visible` com `@primary-color`). O scanner olha arquivo por arquivo e não enxerga isso.
- **SD4d (metadados com ponto médio)** em `app.routes.ts`: são títulos de aba
  (`Página · Potluck`), convenção de `<title>`, não enfeite de layout.
- Achados em `*.spec.ts` são fixtures de teste.

## Não vendorizado

`taste-skill/assets/` (38 MB de fotos, ícones, shaders) ficou de fora. Baixe só quando uma
tarefa precisar, para a pasta ignorada `.taste-skill/`:

```bash
git clone -q --depth 1 https://github.com/Leonxlnx/taste-skill /tmp/ts && cp -r /tmp/ts/skills/taste-skill/assets .taste-skill/assets
```

Os scripts da `taste-skill` pedem Node 22+ e Chrome (`CHROME_PATH`) e só escrevem em `.taste-skill/`.

## Hook de Stop da `taste-skill`

O frontmatter do `SKILL.md` declara um hook `Stop` que roda `scripts/gate.mjs --hook claude`
enquanto a skill está ativa. Sem `.taste-skill/build.json` (build armado) ele libera o Stop.
Só bloqueia se achar um `index.html` modificado nas últimas 24 h com
`<meta name="page-type">` e nenhum build armado. O `frontend/src/index.html` não tem essa meta.

O comando do hook é sintaxe bash. Se aparecer erro de sintaxe no Stop no Windows enquanto a
skill estiver ativa, é porque o hook rodou fora do Git Bash.

## Auditoria (2026-11-08)

Lido antes de copiar; as cópias são idênticas às do `pip-matrix` (`diff -r`).

- `detect.mjs`: importa só `node:fs` e `node:path`. Sem rede, sem `child_process`, sem `eval`.
- `detect.test.mjs`: usa `spawnSync` para rodar o próprio scanner. No Windows o teste falha
  inteiro porque monta o caminho com `new URL(...).pathname` (vira `/C:/...`); o scanner em si
  funciona (conferido numa fixture com gradiente roxo: 2 P0, 1 P1, exit 2).
- `taste-skill/scripts`: `spawn` só de Chrome headless, `node` (os próprios scripts),
  `taskkill` (encerrar o Chrome) e `ffmpeg` (converter fotos). `rmSync` só em perfis temporários
  do Chrome e em arquivos de saída dentro de `.taste-skill/`. Rede: os checkers (`gate`,
  `consistency`, `effects`, `shoot`, `perf`, `moments`) só acessam a página local em teste e o
  DevTools em `127.0.0.1`; `photos.mjs` baixa fotos da API do Wikimedia Commons, de
  `upload.wikimedia.org` e de `picsum.photos`; `icons.mjs` baixa ícones do jsDelivr
  (npm e `gilbarbara/logos`). Nenhum envia dados do projeto. Nenhum `postinstall`, nenhuma dependência.
- `consistency.mjs` (1 MB) é código-fonte legível (11 mil linhas), não bundle ofuscado.

Refaça a auditoria antes de trocar a versão fixada.
