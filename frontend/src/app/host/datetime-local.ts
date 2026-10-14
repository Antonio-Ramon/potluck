// Conversão entre o valor do <input type="datetime-local"> ("2026-11-20T19:00", no fuso do aparelho)
// e a data ISO em UTC que a API usa.

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Campo vazio (ou inválido) = sem data
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  // Sem fuso no texto, o Date lê no horário local do aparelho
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
