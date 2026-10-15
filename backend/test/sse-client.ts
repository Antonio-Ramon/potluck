import type { PublicList } from '@potluck/shared';
import { expect } from 'vitest';

// Cliente SSE dos testes: abre o stream como o EventSource do navegador e lê os eventos em ordem

export type SseEvent = { kind: 'data'; data: string } | { kind: 'comment'; text: string };

// Um bloco do stream (separado por linha em branco): comentário (": ping") ou evento de dados
function parseBlock(block: string): SseEvent {
  const lines = block.split('\n');
  if (lines.every((l) => l.startsWith(':'))) return { kind: 'comment', text: lines.map((l) => l.slice(1).trim()).join('\n') };
  const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, ''));
  return { kind: 'data', data: data.join('\n') };
}

// Abre o stream como o EventSource do navegador e entrega os eventos em ordem
export async function openStream(baseUrl: string, shareCode: string, headers: Record<string, string> = {}) {
  const abort = new AbortController();
  const res = await fetch(`${baseUrl}/sse/lists/${shareCode}`, { headers, signal: abort.signal });
  const events: SseEvent[] = [];
  let ended = false;
  let wake = () => {};
  const changed = () => new Promise<void>((resolve) => (wake = resolve));

  const reading = (async () => {
    if (!res.body || !res.headers.get('content-type')?.startsWith('text/event-stream')) return;
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let end: number;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          events.push(parseBlock(buffer.slice(0, end)));
          buffer = buffer.slice(end + 2);
          wake();
        }
      }
    } catch {
      // conexão abortada pelo próprio teste
    }
    ended = true;
    wake();
  })();

  let cursor = 0;
  // Próximo evento; erro se o stream terminar ou nada chegar no prazo
  async function next(timeoutMs = 2000): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    while (cursor >= events.length) {
      if (ended) throw new Error('o stream foi encerrado');
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('nenhum evento chegou no prazo');
      await Promise.race([changed(), new Promise((resolve) => setTimeout(resolve, left))]);
    }
    return events[cursor++]!;
  }

  // Próximo estado da List, ignorando os pings
  async function nextState(timeoutMs = 2000): Promise<PublicList> {
    for (;;) {
      const event = await next(timeoutMs);
      if (event.kind === 'data') return JSON.parse(event.data) as PublicList;
    }
  }

  // Confere que nenhum estado novo chega no intervalo
  async function expectNoState(ms: number) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    expect(events.slice(cursor).filter((e) => e.kind === 'data')).toEqual([]);
  }

  // Resolve quando o servidor encerra o stream
  async function ended_(timeoutMs = 2000) {
    await Promise.race([
      reading,
      new Promise((_, reject) => setTimeout(() => reject(new Error('o stream não foi encerrado')), timeoutMs)),
    ]);
    expect(ended).toBe(true);
  }

  return { res, next, nextState, expectNoState, ended: ended_, close: () => abort.abort() };
}

