// Data e hora da List em formato curto, como nos cards de "Minhas listas": "Sáb, 15 de nov · 16h".
// Montada à mão porque o DatePipe em pt-BR abrevia com ponto e minúsculas ("sáb.", "nov.").
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// Hora cheia sem minutos ("16h"); senão com eles ("16h30"). Fuso do aparelho.
export function shortEventDate(iso: string): string {
  const date = new Date(iso);
  const minutes = date.getMinutes();
  const time = `${date.getHours()}h${minutes ? String(minutes).padStart(2, '0') : ''}`;
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} de ${MONTHS[date.getMonth()]} · ${time}`;
}
