# NG-ZORRO como biblioteca de componentes do front, sem Tailwind

O front usa o NG-ZORRO (`ng-zorro-antd`, a Ant Design para Angular) para os componentes de interface: formulários, botões, cards, modais de confirmação, upload, mensagens e layout. O briefing original previa Tailwind CSS v4 com componentes feitos à mão. A troca vem da preferência do autor, que já conhece e gosta da biblioteca, e do ganho de tempo: formulários com validação, upload com prévia e confirmações de exclusão já vêm prontos e acessíveis. O NG-ZORRO segue a versão major do Angular (a 22.x exige `@angular/core ^22`), então acompanha o Angular 22 do projeto.

## Considered Options

- **Tailwind v4 com componentes à mão** (o plano original): bundle menor e controle total do visual, mas cada formulário, modal e upload teria de ser construído e testado do zero.
- **NG-ZORRO + Tailwind só para layout** (sem o preflight, que quebra os estilos do NG-ZORRO): descartado para não manter dois sistemas de estilo; o layout sai dos componentes Flex, Grid e Space do próprio NG-ZORRO e de CSS por componente.

## Consequences

- O Tailwind sai do projeto, e com ele a paleta própria do briefing original (ação em verde `emerald-600`). Fica o tema padrão do NG-ZORRO, sem trocar cores, por escolha do autor; estilos próprios usam as variáveis Less do tema.
- O visual da Ant Design é pensado para desktop; as telas do Guest, abertas no celular, precisam ser conferidas em ~375 px. Os componentes são importados um a um (standalone), para o bundle levar só o que é usado. Mesmo assim o CSS do NG-ZORRO é grande sem compressão (comprime ~10×), então o orçamento do bundle inicial no `angular.json` é de 700 kB (aviso) e 1 MB (erro), acima dos 500 kB padrão do Angular; o que pesa para o usuário é o tamanho transferido.
- Não há MCP oficial do NG-ZORRO (o da Ant Design é só para React). A referência para agentes é a documentação oficial no padrão LLMs.txt, lida por componente em `https://ng.ant.design/components/<componente>.en.md` antes de usar cada um.
