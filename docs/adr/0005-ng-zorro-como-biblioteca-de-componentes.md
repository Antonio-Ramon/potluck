# NG-ZORRO como biblioteca de componentes do front, sem Tailwind

O front usa o NG-ZORRO (`ng-zorro-antd`, a Ant Design para Angular) para os componentes de interface: formulários, botões, cards, modais de confirmação, upload, mensagens e layout. O briefing original previa Tailwind CSS v4 com componentes feitos à mão. A troca vem da preferência do autor, que já conhece e gosta da biblioteca, e do ganho de tempo: formulários com validação, upload com prévia e confirmações de exclusão já vêm prontos e acessíveis. O NG-ZORRO segue a versão major do Angular (a 22.x exige `@angular/core ^22`), então acompanha o Angular 22 do projeto.

## Considered Options

- **Tailwind v4 com componentes à mão** (o plano original): bundle menor e controle total do visual, mas cada formulário, modal e upload teria de ser construído e testado do zero.
- **NG-ZORRO + Tailwind só para layout** (sem o preflight, que quebra os estilos do NG-ZORRO): descartado para não manter dois sistemas de estilo; o layout sai dos componentes Flex, Grid e Space do próprio NG-ZORRO e de CSS por componente.

## Consequences

- O Tailwind sai do projeto, e com ele a paleta própria do briefing original (ação em verde `emerald-600`). Fica o tema padrão do NG-ZORRO, sem trocar cores, por escolha do autor; estilos próprios usam as variáveis Less do tema.
- O visual da Ant Design é pensado para desktop; as telas do Guest, abertas no celular, precisam ser conferidas em ~375 px. Os componentes são importados um a um (standalone), para o bundle levar só o que é usado. Mesmo assim o CSS do NG-ZORRO é grande sem compressão (comprime ~10×), então o orçamento do bundle inicial no `angular.json` é de 700 kB (aviso) e 1 MB (erro), acima dos 500 kB padrão do Angular; o que pesa para o usuário é o tamanho transferido.
- Não há MCP oficial do NG-ZORRO (o da Ant Design é só para React). A referência para agentes é a documentação oficial no padrão LLMs.txt, lida por componente em `https://ng.ant.design/components/<componente>.en.md` antes de usar cada um.

## Atualização: redesign com protótipo de referência (issue #28)

- **Protótipo como referência visual.** O redesign do front segue o protótipo em `docs/design/prototipo/` (abrir `00 Índice.dc.html`). A fonte da verdade é `07 Documentação.dc.html`: componente NG-ZORRO e props por elemento, tokens, ícones por rota, animações e o que fica em loading em cada ação. Onde o protótipo desenha algo à mão, entra o componente NG-ZORRO correspondente.
- **Tokens de tema.** A cor primária e as cores de estado continuam as do tema padrão. O que muda são as variáveis Less do tema (raios maiores, alturas de 40/44 px, sombras de card, tipografia) e uma única cor nova: o fundo da página levemente quente (`#f7f5f1`, em `@body-background` e `@layout-body-background`). Os tokens ficam em `frontend/src/theme/tokens.less`, importado no fim do `styles.less` (no Less vale a última definição) e no `.less` de cada componente, que usa só essas variáveis para cores. O tema escuro do protótipo é opcional e não foi implementado; por vir tudo de variáveis, dá para acrescentá-lo depois.
- **Ícones com moderação.** Antes o front não usava ícones. Agora usa os do Ant Design (outline) onde ajudam a ler a tela, só os listados na documentação, registrados de forma estática: os da moldura em `provideNzIcons` no `app.config.ts` (`frontend/src/app/icons.ts`) e os de cada tela com `provideNzIconsPatch` no próprio componente lazy, para não pesarem no bundle inicial. Ícone decorativo leva `aria-hidden="true"`; botão só com ícone leva `aria-label`.
- **Bundle inicial.** O menu da conta (Dropdown, Menu, Modal) e o indicador "ao vivo" ficam em blocos `@defer` da moldura, fora do bundle inicial. O orçamento de 700 kB continua; o CSS dos componentes entra todo no `styles.less`, então cada componente novo precisa caber nele.
