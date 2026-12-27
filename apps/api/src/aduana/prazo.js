// Prazo de abandono da carga (Regulamento Aduaneiro, Decreto 6.759/2009, art. 642). Só conta e avisa: quem declara o abandono é a Receita.
const DIA_MS = 86_400_000;
export const DIAS_AVISO = 30;
export const DIAS_URGENTE = 15;
const DIAS = { PRIMARIA: 90, SECUNDARIA: 120, EXIGENCIA: 60, APOS_ENTREPOSTO: 45 };

const somar = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS);
const hojeEmBrasilia = (agora) => agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

// { limite, dias, nivel } ou { falta } quando não dá para contar, ou null quando não há prazo de abandono correndo.
export function prazoDeAbandono({ situacao, zona, contagemDesde, entrepostoAte }, agora = new Date()) {
  const hoje = hojeEmBrasilia(agora);
  let limite;
  if (situacao === 'AGUARDANDO_DESPACHO') {
    if (!zona || !contagemDesde) return { falta: !zona ? 'Informe a zona' : 'Informe a data' };
    limite = somar(contagemDesde, DIAS[zona]);
  } else if (situacao === 'EXIGENCIA') {
    if (!contagemDesde) return { falta: 'Informe a data' };
    limite = somar(contagemDesde, DIAS.EXIGENCIA);
  } else if (situacao === 'ENTREPOSTADA') {
    if (!entrepostoAte) return { falta: 'Informe a validade' };
    // Enquanto o regime vale, o que importa é a validade dele. Depois, correm os 45 dias.
    limite = hoje <= entrepostoAte ? entrepostoAte : somar(entrepostoAte, DIAS.APOS_ENTREPOSTO);
  } else return null;
  const dias = diasEntre(hoje, limite);
  const regime = situacao === 'ENTREPOSTADA' && hoje <= entrepostoAte;
  return { limite, dias, regime, nivel: dias < 0 ? 'vencido' : dias <= DIAS_URGENTE ? 'urgente' : dias <= DIAS_AVISO ? 'aviso' : 'normal' };
}
