// Planilha CSV que o Excel em português abre com acentos e colunas certas. Texto que começa com =, +, - ou @ não vira fórmula.
const celula = (v) => {
  const t = String(v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`;
};
export const montarPlanilha = (linhas) => `\uFEFF${linhas.map((l) => l.map(celula).join(';')).join('\r\n')}`;

export function baixarPlanilha(nome, linhas) {
  const url = URL.createObjectURL(new Blob([montarPlanilha(linhas)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
