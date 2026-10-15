import type { ListChangeListener } from './store.js';

// Tabelas cujas mudanças interessam às telas abertas (ver briefing, seção 6.4)
export const CHANGE_TABLES = ['lists', 'items', 'claims'] as const;
export type ChangeTable = (typeof CHANGE_TABLES)[number];

// Registro como o Realtime entrega em postgres_changes: `new` vazio no DELETE, `old` com o que a RLS deixa
// (no DELETE, só a chave primária)
export interface ChangeRecords {
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}

// Lists afetadas por uma mudança: em `lists`, o próprio id; em `items` e `claims`, o list_id do registro.
// Um UPDATE que troca o list_id (só à mão, no Table Editor) afeta as duas Lists. Sem o campo (DELETE em
// items ou claims, que chega só com o id), não há List a avisar: esse caso vem pelo Broadcast do trigger.
export function changedListIds(table: ChangeTable, records: ChangeRecords): string[] {
  const key = table === 'lists' ? 'id' : 'list_id';
  const ids = [records.new[key], records.old[key]].filter((id): id is string => typeof id === 'string');
  return [...new Set(ids)];
}

// Como o canal informa o estado da assinatura (os status do supabase-js)
export type ChannelStatus = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR';

export interface ChannelHandlers {
  // Mudança numa List
  change(listId: string): void;
  status(status: ChannelStatus, error?: Error): void;
}

// Abre um canal do Realtime e devolve a função que o fecha
export type OpenChannel = (handlers: ChannelHandlers) => () => void;

export interface ChangeFeed {
  subscribe(listener: ListChangeListener): () => void;
  ready(): Promise<void>;
}

interface Connection {
  state: 'joining' | 'joined' | 'failed';
  // Resolve na assinatura confirmada (ou no fechamento); rejeita se ela falhar antes disso
  joined: Promise<void>;
  settle(error?: Error): void;
  close(): void;
}

// Feed de mudanças do Store Supabase. O canal abre com a primeira assinatura e fecha com a última
// (as do realtime.ts duram enquanto há stream aberto). Se o canal cair, ready() reabre: é chamado a cada
// stream novo, antes da leitura do estado inicial (briefing, seção 6.4).
export function createChangeFeed(openChannel: OpenChannel): ChangeFeed {
  const listeners = new Set<ListChangeListener>();
  let connection: Connection | null = null;

  // A gravação já aconteceu: um ouvinte com erro não pode impedir os outros
  const notify = (listId: string) => {
    for (const listener of [...listeners]) {
      try {
        listener(listId);
      } catch (error) {
        console.error('Erro ao avisar mudança na List', listId, error);
      }
    }
  };

  function connect(): Connection {
    let settle: (error?: Error) => void = () => {};
    const joined = new Promise<void>((resolve, reject) => {
      settle = (error) => (error ? reject(error) : resolve());
    });
    // Quem espera em ready() trata a falha; sem ninguém esperando, ela não vira rejeição solta
    joined.catch(() => {});
    const conn: Connection = { state: 'joining', joined, settle, close: () => {} };
    // Antes de abrir: o canal pode avisar algo já na abertura
    connection = conn;
    conn.close = openChannel({
      // Avisos de um canal substituído ou fechado não valem mais
      change: (listId) => {
        if (connection === conn) notify(listId);
      },
      status: (status, error) => {
        if (connection !== conn) return;
        if (status === 'SUBSCRIBED') {
          conn.state = 'joined';
          conn.settle();
          return;
        }
        // O supabase-js pode se recuperar sozinho (e avisar SUBSCRIBED de novo); até lá, o próximo stream reabre
        conn.state = 'failed';
        console.error(`Realtime: canal de mudanças ${status}`, error?.message ?? '');
        conn.settle(new Error(`Realtime: canal de mudanças ${status}`));
      },
    });
    return conn;
  }

  function disconnect() {
    const conn = connection;
    if (!conn) return;
    connection = null;
    // Quem esperava a assinatura não tem mais o que esperar
    conn.settle();
    conn.close();
  }

  return {
    subscribe(listener) {
      // Embrulha para a mesma função poder assinar duas vezes e cancelar cada assinatura em separado
      const subscription: ListChangeListener = (listId) => listener(listId);
      listeners.add(subscription);
      if (!connection) connect();
      return () => {
        if (!listeners.delete(subscription)) return;
        if (listeners.size === 0) disconnect();
      };
    },

    async ready() {
      // Sem assinatura, não há canal a esperar
      if (listeners.size === 0) return;
      let conn = connection;
      if (!conn || conn.state === 'failed') {
        disconnect();
        conn = connect();
      }
      await conn.joined;
    },
  };
}
