import { Injectable, signal } from '@angular/core';

// Estado da conexão em tempo real que o cabeçalho mostra: conectado ou reconectando
export type LiveState = 'connected' | 'reconnecting';

// A tela que abre o stream (Guest ou Host) informa aqui o estado; o cabeçalho mostra o indicador "ao vivo".
// null = a tela atual não tem tempo real. Ao sair, a tela volta para null.
@Injectable({ providedIn: 'root' })
export class LiveStatus {
  readonly state = signal<LiveState | null>(null);
}
