// Única porta do domínio para os dados. Cresce a cada ticket.
// Implementações: em memória (testes e desenvolvimento) e Supabase (fase do banco).
export interface Store {
  // Cria o Host no primeiro login ou atualiza nome, e-mail e foto nos seguintes
  upsertHost(profile: GoogleProfile): Promise<Host>;
  findHost(id: string): Promise<Host | null>;
}

// O que o login com Google entrega sobre a pessoa
export interface GoogleProfile {
  sub: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface Host {
  id: string;
  googleSub: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}
