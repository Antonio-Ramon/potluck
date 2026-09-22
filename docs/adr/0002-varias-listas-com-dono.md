# Várias Lists, cada uma com seu Host

O briefing original descrevia uma única lista, a do chá do próprio autor, editada pelo Table Editor do Supabase. Decidimos transformar o app em multi-lista: qualquer pessoa faz login com o Google, cria a própria List, cadastra os Items (com imagem, quantidade e descrição) e compartilha um link próprio com os Guests. Cada List é isolada das outras.

## Considered Options

- **Uma lista só, com e-mails autorizados a editar**: bem menos trabalho e suficiente para um único evento. Descartada porque o objetivo passou a ser permitir que outras pessoas usem o app nos seus próprios chás.

## Consequences

- Todo dado (Items, Claims, imagens) passa a pertencer a uma List, e toda consulta e toda regra de acesso é filtrada por List.
- Os limites do plano gratuito do Supabase (banco, Storage, usuários de Auth) são divididos entre todas as Lists.
