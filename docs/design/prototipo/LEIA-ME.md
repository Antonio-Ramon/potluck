# Potluck — protótipo do redesign (referência visual)

Coloque esta pasta em `frontend/design/` (ou onde preferir) e abra `00 Índice.dc.html` no navegador.
Os arquivos são HTML autônomos; só precisam ficar juntos (dependem de `support.js`, `pl-icons.js` e `image-slot.js`).
Ícones e QR Code vêm da internet (Iconify e qrserver), então é preciso estar online.

- `00 Índice` — mapa de tudo
- `01`–`05` — as cinco telas; mude `estado`, `tela` e `tema` pelo painel de ajustes (ou no `data-props` de cada arquivo)
- `06 Variações` — opções comparadas (escolhidas: 1a, 2b, 3a)
- `07 Documentação` — mapa de componentes NG-ZORRO, tokens Less para `styles.less`, ícones por rota, interação
- `Potluck atual` — as telas de hoje, para comparar

Na implementação, use `07 Documentação` como fonte: tokens em Less, componentes e props por elemento, e textos fixos.
