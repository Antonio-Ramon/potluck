// Data e hora da List montadas à mão, porque o DatePipe em pt-BR abrevia com ponto e minúsculas
// ("sáb.", "nov.") e escreve a hora como "16:00". Fuso do aparelho.
const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

// Hora cheia sem minutos ("16h"); senão com eles ("16h30")
function time(date: Date): string {
  const minutes = date.getMinutes();
  return `${date.getHours()}h${minutes ? String(minutes).padStart(2, '0') : ''}`;
}

// Formato curto, como nos cards de "Minhas listas": "Sáb, 15 de nov · 16h"
export function shortEventDate(iso: string): string {
  const date = new Date(iso);
  return `${WEEKDAYS[date.getDay()]!.slice(0, 3)}, ${date.getDate()} de ${MONTHS[date.getMonth()]!.slice(0, 3)} · ${time(date)}`;
}

// Formato longo, como na tela do Guest: "Sábado, 15 de novembro às 16h"
export function longEventDate(iso: string): string {
  const date = new Date(iso);
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} de ${MONTHS[date.getMonth()]} às ${time(date)}`;
}
