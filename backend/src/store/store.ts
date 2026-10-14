// Única porta do domínio para os dados. Cresce a cada ticket.
// Implementações: em memória (testes e desenvolvimento) e Supabase (fase do banco).
export interface Store {
  // Cria o Host no primeiro login ou atualiza nome, e-mail e foto nos seguintes
  upsertHost(profile: GoogleProfile): Promise<Host>;
  findHost(id: string): Promise<Host | null>;

  // Lança ShareCodeTakenError se o código já pertence a outra List
  createList(input: NewList): Promise<List>;
  // Lists do Host, da mais nova para a mais antiga
  listsOfHost(hostId: string): Promise<ListSummary[]>;
  findList(id: string): Promise<List | null>;
  // Devolve null se a List não existe
  updateList(id: string, changes: ListChanges): Promise<List | null>;
  // Apaga a List com seus Items e Claims
  deleteList(id: string): Promise<void>;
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

// Campos que o Host edita na List
export interface ListFields {
  title: string;
  eventAt: Date | null;
  location: string | null;
  message: string | null;
}

// Campo ausente (ou undefined) não muda
export type ListChanges = { [K in keyof ListFields]?: ListFields[K] | undefined };

export interface NewList extends ListFields {
  hostId: string;
  shareCode: string;
}

export interface List extends NewList {
  id: string;
  // null = aberta; data = Closed
  closedAt: Date | null;
  createdAt: Date;
}

// List com a contagem de "X de Y Items completos" de "Minhas listas"
export interface ListSummary extends List {
  itemCount: number;
  completeItemCount: number;
}
