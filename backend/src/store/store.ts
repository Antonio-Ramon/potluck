// Única porta do domínio para os dados. Cresce a cada ticket.
// Implementações: em memória (testes e desenvolvimento) e Supabase (fase do banco).
export interface Store {
  // Cria o Host no primeiro login ou atualiza nome, e-mail e foto nos seguintes
  upsertHost(profile: GoogleProfile): Promise<Host>;
  findHost(id: string): Promise<Host | null>;
  // Exclusão da conta: apaga o Host com as Lists, os Items e os Claims dele (o banco não apaga o Storage)
  deleteHost(id: string): Promise<void>;

  // Lança ShareCodeTakenError se o código já pertence a outra List
  createList(input: NewList): Promise<List>;
  // Lists do Host, da mais nova para a mais antiga
  listsOfHost(hostId: string): Promise<ListSummary[]>;
  findList(id: string): Promise<List | null>;
  // Devolve null se a List não existe
  updateList(id: string, changes: ListChanges): Promise<List | null>;
  // Apaga a List com seus Items e Claims
  deleteList(id: string): Promise<void>;
  // Encerra (closed = true) ou reabre a List. Encerrar de novo mantém a data original. Devolve null se a List não existe
  setListClosed(id: string, closed: boolean): Promise<List | null>;
  // Troca o código do Share link; o antigo deixa de achar a List na hora.
  // Devolve null se a List não existe. Lança ShareCodeTakenError se o código já pertence a outra List
  changeShareCode(id: string, shareCode: string): Promise<List | null>;

  // Cria o Item no fim da ordem da List (sortOrder = máximo + 1). A List precisa existir.
  createItem(input: NewItem): Promise<Item>;
  // Items da List na ordem definida pelo Host
  itemsOfList(listId: string): Promise<Item[]>;
  findItem(id: string): Promise<Item | null>;
  // Devolve null se o Item não existe. Lança ClaimsProtectedError se o Needed ficaria abaixo do Claimed.
  updateItem(id: string, changes: ItemChanges): Promise<Item | null>;
  // Lança ClaimsProtectedError se o Item tem Claims
  deleteItem(id: string): Promise<void>;
  // Troca a posição com o vizinho na direção (-1 = subir, 1 = descer); na ponta, não faz nada
  moveItem(id: string, direction: MoveDirection): Promise<void>;

  // List do Share link; null se o código não existe (ou já foi trocado)
  findListByShareCode(shareCode: string): Promise<List | null>;
  // Items da List com Claimed, Remaining e chips por Guest name, na ordem do Host (a view item_status)
  itemStatusesOfList(listId: string): Promise<ItemStatus[]>;

  // Claim atômico (a função claim_item): confere e grava sem intervalo, então Claimed nunca passa do Needed.
  // Grava o Guest name limpo e a chave do chip. Devolve o id do Claim.
  // Lança ItemNotFoundError (Item inexistente ou de outra List), ListClosedError ou QuantityUnavailableError.
  claimItem(input: NewClaim): Promise<string>;
  // Claim pelo id; null se não existe (ou já foi apagado)
  findClaim(id: string): Promise<Claim | null>;
  // Reduction atômica (a função reduce_claim): tira 1 unidade do Claim e, na última, apaga (Cancellation).
  // Sem asHost, exige o hash do token de Cancellation do Claim e a List aberta.
  // Lança ClaimNotFoundError, ClaimNotYoursError (token ausente ou errado) ou ListClosedError.
  reduceClaim(input: ReduceClaim): Promise<void>;
  // Grava o caminho da capa no Storage (null = sem capa). Devolve null se a List não existe
  setListCover(id: string, path: string | null): Promise<List | null>;
  // Grava o caminho da imagem do Item no Storage (null = sem imagem). Devolve null se o Item não existe
  setItemImage(id: string, path: string | null): Promise<Item | null>;

  // Feed de mudanças: avisa o id da List a cada gravação nela, nos seus Items ou nos seus Claims
  // (inclusive quando a List é apagada ou troca de Share code). Em memória, avisa a cada método que grava;
  // no Supabase, vem do Realtime (`postgres_changes` em lists, items e claims, e o Broadcast dos DELETE em
  // items e claims), num canal que abre com a primeira assinatura e fecha com a última. Devolve a função que cancela.
  subscribeToChanges(listener: ListChangeListener): () => void;
  // Espera o feed estar ligado. Chamado a cada stream novo, antes de ler o estado inicial, para nenhuma
  // mudança feita depois da leitura escapar. No Supabase, reabre o canal do Realtime se ele caiu e espera
  // a assinatura ser confirmada (rejeita se ela falhar); em memória, o feed está sempre ligado.
  changeFeedReady(): Promise<void>;
}

export type ListChangeListener = (listId: string) => void;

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
  // Caminho da capa no Storage (`lists/<listId>/cover-<uuid>.webp`); as respostas levam a URL pública
  coverImagePath: string | null;
  createdAt: Date;
}

// List com a contagem de "X de Y Items completos" e de Guests de "Minhas listas"
export interface ListSummary extends List {
  itemCount: number;
  completeItemCount: number;
  // Guests distintos (por Guest name) com Claim em algum Item da List
  guestCount: number;
}

// Campos que o Host edita no Item
export interface ItemFields {
  name: string;
  // Needed: inteiro de 1 a 999
  needed: number;
  description: string | null;
}

// Campo ausente (ou undefined) não muda
export type ItemChanges = { [K in keyof ItemFields]?: ItemFields[K] | undefined };

export interface NewItem extends ItemFields {
  listId: string;
}

export interface Item extends NewItem {
  id: string;
  // Posição na ordem do Host (crescente). Pode ter buracos: só a ordem relativa importa.
  sortOrder: number;
  // Caminho da imagem no Storage (`lists/<listId>/items/<itemId>-<uuid>.webp`); as respostas levam a URL pública
  imagePath: string | null;
  createdAt: Date;
}

export type MoveDirection = -1 | 1;

// Chip "Maria (2)": os Claims de um Item com o mesmo Guest name, somados
export interface ClaimGroup {
  // Nome digitado no primeiro Claim do grupo
  guestName: string;
  // Guest name normalizado (sem acento, minúsculo, espaços colapsados): a chave do agrupamento
  guestNameKey: string;
  quantity: number;
  // Claims do grupo, do mais antigo para o mais novo
  claims: { id: string; quantity: number }[];
}

// Item com a soma dos Claims e os chips, como na view item_status
export interface ItemStatus extends Item {
  claimed: number;
  // Needed - Claimed; 0 = Complete
  remaining: number;
  // Do chip mais antigo para o mais novo
  groups: ClaimGroup[];
}

// Claim feito pelo Guest (os dados de entrada da função claim_item)
export interface NewClaim {
  listId: string;
  itemId: string;
  // Como o Guest digitou: o Store grava limpo (sem espaços extras) e calcula a chave do chip
  guestName: string;
  quantity: number;
  // SHA-256 do token de Cancellation; o token em si nunca chega ao Store
  cancelTokenHash: string;
}

// Claim gravado, sem o hash do token (que só o Store confere)
export interface Claim {
  id: string;
  listId: string;
  itemId: string;
  // Como foi gravado: limpo, sem espaços extras
  guestName: string;
  guestNameKey: string;
  quantity: number;
  createdAt: Date;
}

// Reduction (os dados de entrada da função reduce_claim)
export interface ReduceClaim {
  claimId: string;
  // SHA-256 do token que o Guest enviou; null = não enviou
  cancelTokenHash: string | null;
  // true só depois de o Node conferir que a sessão é do Host da List: dispensa token e vale com a List Closed
  asHost: boolean;
}
