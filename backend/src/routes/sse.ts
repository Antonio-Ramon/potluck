import type { PublicList } from '@potluck/shared';
import { Router } from 'express';
import { LIST_GONE, SHARE_CODE } from '../public-list.js';
import type { Realtime } from '../realtime.js';
import type { Store } from '../store/store.js';

export interface SseOptions {
  // Origem da Vercel: a única liberada no CORS, e só nestas rotas
  corsOrigin: string;
  pingMs: number;
}

// Tempo real (direto no Cloud Run, sem passar pela Vercel). Guest e Host usam o mesmo stream, pelo Share link.
export function sseRouter(store: Store, realtime: Realtime, { corsOrigin, pingMs }: SseOptions) {
  const router = Router();

  // Envia o estado completo ao conectar e a cada mudança na List. O EventSource do navegador
  // reconecta sozinho, e a reconexão recebe o estado completo de novo.
  router.get('/sse/lists/:shareCode', async (req, res) => {
    // CORS só para a origem da Vercel. Não precisa de cookie: quem tem o Share link já vê a List.
    res.vary('Origin');
    if (req.get('Origin') === corsOrigin) res.set('Access-Control-Allow-Origin', corsOrigin);

    // A conexão pode cair enquanto a List é buscada, e o 'close' não se repete: é ouvido desde já
    let closed = false;
    let cleanup = () => {};
    res.on('close', () => {
      closed = true;
      cleanup();
    });

    const shareCode = req.params.shareCode;
    const list = SHARE_CODE.test(shareCode) ? await store.findListByShareCode(shareCode) : null;
    // O cliente já foi embora: nada de ping nem de entrar na List
    if (closed) return;
    if (!list) {
      res.status(404).json(LIST_GONE);
      return;
    }

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Pede a proxies que não segurem os eventos em buffer
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    const write = (text: string) => {
      if (!res.writableEnded && !res.destroyed) res.write(text);
    };
    const send = (state: PublicList) => write(`data: ${JSON.stringify(state)}\n\n`);

    // Comentário que mantém a conexão viva nos proxies e no Cloud Run
    const ping = setInterval(() => write(': ping\n\n'), pingMs);
    // Entrar na List já envia o estado atual. A leitura dele começa depois da entrada,
    // então nenhuma mudança feita nesse meio-tempo se perde.
    const leave = realtime.join(list.id, { shareCode, send, close: () => res.end() });
    cleanup = () => {
      clearInterval(ping);
      leave();
    };
  });

  return router;
}
