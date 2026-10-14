import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

// Host da sessão, como o GET /api/me devolve
export interface Host {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
  // Limite de Lists por Host: "Nova lista" fica bloqueado ao atingi-lo
  maxLists: number;
}

// Sessão do Host: quem está logado, sair e excluir a conta.
// A sessão em si é o cookie `sid` do back-end; aqui só guardamos quem ele é.
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);

  // undefined = ainda não consultado; null = sem sessão
  private readonly current = signal<Host | null | undefined>(undefined);
  readonly host = this.current.asReadonly();

  private loading: Promise<Host | null> | null = null;

  // Consulta o /api/me uma vez e reaproveita a resposta. 401 = sem sessão.
  load(): Promise<Host | null> {
    this.loading ??= firstValueFrom(this.http.get<Host>('/api/me')).then(
      (host) => {
        this.current.set(host);
        return host;
      },
      (error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          this.current.set(null);
          return null;
        }
        // Falha de rede ou do servidor: a próxima chamada tenta de novo
        this.loading = null;
        throw error;
      },
    );
    return this.loading;
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/auth/logout', null));
    this.signedOut();
  }

  // Apaga o Host com todas as Lists, Claims e imagens. O e-mail digitado confirma a exclusão.
  async deleteAccount(confirmEmail: string): Promise<void> {
    await firstValueFrom(this.http.delete('/api/me', { body: { confirmEmail } }));
    this.signedOut();
  }

  private signedOut() {
    this.current.set(null);
    this.loading = Promise.resolve(null);
  }
}
