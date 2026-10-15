import type { PublicList } from '@potluck/shared';
import type { PublicListLoader } from './public-list.js';
import type { Store } from './store/store.js';

export interface RealtimeTimings {
  // Janela em que as mudanças de uma List se juntam num estado só
  debounceMs: number;
  // Intervalo do comentário `: ping` que mantém a conexão viva
  pingMs: number;
}

export const DEFAULT_REALTIME_TIMINGS: RealtimeTimings = { debounceMs: 200, pingMs: 25_000 };

// Um stream SSE aberto com um Share link
export interface ListStream {
  // Share code usado para abrir o stream; se a List trocar de código, o stream é encerrado
  shareCode: string;
  send(state: PublicList): void;
  close(): void;
}

export interface Realtime {
  // Registra o stream na List e envia a ele o estado atual. Devolve a função que o tira
  // (chamada quando a conexão fecha)
  join(listId: string, stream: ListStream): () => void;
}

// Distribui as mudanças do Store aos streams SSE desta instância (ver briefing, seção 6.4).
// A cada mudança numa List com streams abertos, espera a janela do debounce, recarrega o estado e
// envia a todos os streams dela. A janela começa na primeira mudança e não é estendida pelas seguintes,
// para uma List movimentada não ficar sem atualização. O feed do Store só fica assinado enquanto houver
// stream aberto na instância, e cada stream novo espera o feed estar ligado antes de ler o estado inicial.
//
// Ordem dos envios: cada leitura do estado (a inicial de um stream e as das mudanças) recebe um número
// crescente antes de começar. Uma leitura que começou depois enxerga tudo o que a anterior enxergou,
// então cada stream só aceita resultado de número maior que o do último que recebeu. Assim, uma leitura
// lenta que termina depois de uma mais nova é descartada e o cliente não volta a um estado antigo.
export function createRealtime(store: Store, loadPublicList: PublicListLoader, { debounceMs }: Pick<RealtimeTimings, 'debounceMs'>): Realtime {
  // Streams abertos por List, com o número da última leitura que cada um já recebeu (ou ignorou)
  const streamsByList = new Map<string, Map<ListStream, number>>();
  const pending = new Set<string>();
  let lastRead = 0;
  // Assinatura do feed do Store: existe enquanto houver stream aberto nesta instância
  let unsubscribe: (() => void) | null = null;

  const leave = (listId: string, stream: ListStream) => {
    const streams = streamsByList.get(listId);
    if (!streams) return;
    streams.delete(stream);
    if (streams.size === 0) streamsByList.delete(listId);
    if (streamsByList.size === 0 && unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  };

  const close = (listId: string, stream: ListStream) => {
    leave(listId, stream);
    stream.close();
  };

  // Streams que ainda aceitam o resultado da leitura `read`: os que seguem abertos e não receberam
  // nada mais novo. `only` restringe ao stream que acabou de entrar (envio inicial).
  const current = (listId: string, read: number, only?: ListStream) =>
    [...(streamsByList.get(listId) ?? [])]
      .filter(([stream, seen]) => read > seen && (!only || stream === only))
      .map(([stream]) => stream);

  // Recarrega a List e entrega o estado aos streams dela (ou só a `only`)
  async function deliver(listId: string, only?: ListStream) {
    const joined = streamsByList.get(listId);
    if (!joined || (only && !joined.has(only))) return;
    const read = ++lastRead;
    const list = await store.findList(listId);
    const targets = current(listId, read, only);
    // List apagada: ninguém mais vê o conteúdo dela
    if (!list) {
      for (const stream of targets) close(listId, stream);
      return;
    }
    // Share code substituído: os streams abertos com o código antigo são encerrados
    const open = targets.filter((stream) => {
      if (stream.shareCode === list.shareCode) return true;
      close(listId, stream);
      return false;
    });
    if (open.length === 0) return;
    const state = await loadPublicList(list);
    // Quem desconectou ou já recebeu um estado mais novo durante a leitura fica de fora
    const streams = streamsByList.get(listId);
    if (!streams) return;
    for (const stream of current(listId, read, only)) {
      if (stream.shareCode !== list.shareCode) continue;
      streams.set(stream, read);
      stream.send(state);
    }
  }

  const onChange = (listId: string) => {
    // Sem stream aberto desta List nesta instância, não há a quem avisar
    if (!streamsByList.has(listId) || pending.has(listId)) return;
    pending.add(listId);
    const timer = setTimeout(() => {
      pending.delete(listId);
      deliver(listId).catch((error: unknown) => console.error('Erro ao enviar o estado da List', listId, error));
    }, debounceMs);
    // O timer sozinho não segura o processo aberto
    timer.unref();
  };

  return {
    join(listId, stream) {
      // O primeiro stream da instância assina o feed (no Supabase, abre o canal do Realtime)
      if (!unsubscribe) unsubscribe = store.subscribeToChanges(onChange);
      let streams = streamsByList.get(listId);
      if (!streams) streamsByList.set(listId, (streams = new Map()));
      // Leituras que começaram antes de o stream entrar não chegam a ele: a inicial já é mais nova
      streams.set(stream, lastRead);
      // O estado inicial é lido com o feed já ligado (se o canal tinha caído, ele é reaberto aqui).
      // Sem o feed, o stream recebe ao menos o estado inicial; o próximo stream tenta religar.
      store
        .changeFeedReady()
        .catch((error: unknown) => console.error('Feed de mudanças indisponível ao abrir o stream da List', listId, error))
        .then(() => deliver(listId, stream))
        .catch((error: unknown) => {
          console.error('Erro ao enviar o estado inicial da List', listId, error);
          // Sem o estado inicial o stream não serve; o EventSource reconecta e tenta de novo
          close(listId, stream);
        });
      return () => leave(listId, stream);
    },
  };
}
