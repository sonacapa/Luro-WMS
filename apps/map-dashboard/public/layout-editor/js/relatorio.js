// relatorio.js: relatório do estoque em CSV (sem DOM). Separador ";" e BOM, para abrir direto no Excel em português.
export const COLUNAS = [
  ['posicao', 'Posição'],
  ['endereco', 'Endereço'],
  ['lpn', 'Etiqueta (LPN)'],
  ['lote', 'Lote'],
  ['volumes', 'Volumes'],
  ['embalagem', 'Embalagem'],
  ['regime', 'Regime'],
  ['status', 'Status'],
  ['agendamento', 'Agendamento'],
  ['agendaEm', 'Data e hora do agendamento'],
  ['transportadora', 'Transportadora'],
  ['veiculo', 'Veículo'],
  ['placa', 'Placa'],
  ['bloqueada', 'Bloqueada'],
];

// Data e hora no padrão brasileiro (dd/mm/aaaa hh:mm), como no painel.
export function formatarDataHora(iso) {
  if (!iso) return '';
  const data = new Date(iso);
  const dia = data.toLocaleDateString('pt-BR');
  const hora = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${dia} ${hora}`;
}

const SEPARADOR = ';';
const BOM = '﻿';

export function escaparCampo(valor) {
  if (valor === null || valor === undefined) return '';
  const texto = String(valor);
  if (/[;"\n\r]/.test(texto)) return `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

// Uma linha por carga ocupada. Campos ausentes saem vazios.
export function gerarCsv(cargas) {
  const cabecalho = COLUNAS.map(([, titulo]) => escaparCampo(titulo)).join(SEPARADOR);
  const linhas = cargas.map((carga) => COLUNAS.map(([campo]) => {
    if (campo === 'posicao') return escaparCampo(carga.codigoCurto);
    if (campo === 'bloqueada') return escaparCampo(carga.bloqueada ? 'sim' : 'não');
    if (campo === 'agendaEm') return escaparCampo(formatarDataHora(carga.agendaEm));
    return escaparCampo(carga[campo]);
  }).join(SEPARADOR));
  return BOM + [cabecalho, ...linhas].join('\r\n') + '\r\n';
}
