// Tipos compartilhados entre front e back (formatos da API).

// Um Claim dentro de um chip: o front guarda o cancelToken pelo id
export interface ClaimRef {
  id: string;
  quantity: number;
}

// Chip "Maria (2)": os Claims de um Item com o mesmo Guest name, somados
export interface ClaimGroup {
  // Nome digitado no primeiro Claim do grupo
  guest_name: string;
  // Guest name normalizado (sem acento, minúsculo, espaços colapsados)
  guest_name_key: string;
  quantity: number;
  // Do mais antigo para o mais novo
  claims: ClaimRef[];
}

// Item como o Guest vê: Needed, Claimed, Remaining e os chips
export interface ItemStatus {
  id: string;
  list_id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  quantity_needed: number;
  quantity_claimed: number;
  quantity_remaining: number;
  sort_order: number;
  groups: ClaimGroup[];
}

// List vista pelo Share link (GET /api/public/lists/:shareCode)
export interface PublicList {
  title: string;
  event_at: string | null;
  location: string | null;
  message: string | null;
  cover_url: string | null;
  closed: boolean;
  // Primeiro os Items com Remaining > 0, depois os Complete, cada grupo na ordem do Host
  items: ItemStatus[];
}
