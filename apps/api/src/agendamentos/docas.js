// Docas do terminal e a escolha feita na liberação do veículo.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';

export const MODOS = ['AUTOMATICA', 'ESCOLHIDA', 'SEM_DOCA'];
// Uma doca com contêiner marcado para as próximas horas só é usada pela escolha automática se não houver outra.
const FOLGA_DESOVA_H = 2;
const COM_VEICULO = ['EM_DOCA', 'CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'];
const ordem = (a, b) => a.localeCompare(b, 'pt-BR', { numeric: true });

// Cada doca com quem está nela agora. `temDocas` falso: o terminal informou que não usa doca.
export async function situacaoDasDocas(client = pool) {
  const { rows: [perfil] } = await client.query('SELECT docas FROM terminal_profile');
  const { rows: veiculos } = await client.query(
    'SELECT dock_code AS doca, plate AS placa, appointment_code AS agendamento, status FROM load_appointments WHERE dock_code IS NOT NULL AND status::text = ANY($1) ORDER BY called_to_dock_at', [COM_VEICULO]);
  const { rows: conteineres } = await client.query(
    `SELECT dock_code AS doca, container_no AS conteiner, status <> 'ABERTA' AS "naDoca" FROM devanning_sessions
     WHERE dock_code IS NOT NULL AND master_bl IS NOT NULL
       AND (status IN ('EM_ANDAMENTO', 'DIVERGENCIA') OR (status = 'ABERTA' AND scheduled_at BETWEEN NOW() - INTERVAL '1 hour' AND NOW() + make_interval(hours => $1)))`, [FOLGA_DESOVA_H]);
  const informadas = perfil?.docas ?? null;
  const usadas = informadas ? [] : (await client.query('SELECT dock_code AS doca FROM load_appointments WHERE dock_code IS NOT NULL UNION SELECT dock_code FROM devanning_sessions WHERE dock_code IS NOT NULL')).rows.map((r) => r.doca);
  // Doca retirada da lista continua aparecendo enquanto houver veículo nela.
  const nomes = [...new Set([...(informadas ?? usadas), ...veiculos.map((v) => v.doca)])].sort(ordem);
  return {
    temDocas: informadas === null || informadas.length > 0,
    informadas,
    docas: nomes.map((doca) => {
      const veiculo = veiculos.find((v) => v.doca === doca);
      const daDoca = conteineres.filter((c) => c.doca === doca);
      return { doca, placa: veiculo?.placa ?? null, agendamento: veiculo?.agendamento ?? null, status: veiculo?.status ?? null,
        desova: daDoca.find((c) => c.naDoca)?.conteiner ?? null, desovaPerto: daDoca.find((c) => !c.naDoca)?.conteiner ?? null };
    }),
  };
}

export function parseLiberacao(body) {
  const doca = typeof body?.doca === 'string' ? body.doca.trim().toUpperCase().slice(0, 20) || null : null;
  const modo = body?.modo ?? (doca ? 'ESCOLHIDA' : null);
  if (!MODOS.includes(modo)) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Diga como definir a doca: automática, escolhida ou sem doca.' });
  if (modo === 'ESCOLHIDA' && !doca) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: 'Escolha a doca.' });
  return { modo, doca: modo === 'ESCOLHIDA' ? doca : null };
}

// Chame com a trava da agenda já feita: duas liberações ao mesmo tempo não pegam a mesma doca.
export async function definirDoca(client, { modo, doca }, agendamento) {
  if (modo === 'SEM_DOCA') return null;
  const { docas, informadas } = await situacaoDasDocas(client);
  const livre = (d) => !d.agendamento || d.agendamento === agendamento;
  if (modo === 'AUTOMATICA') {
    const livres = docas.filter((d) => livre(d) && !d.desova && (!informadas || informadas.includes(d.doca)));
    const escolhida = livres.find((d) => !d.desovaPerto) ?? livres[0];
    if (!escolhida) throw new DomainError({ status: 409, code: 'SEM_DOCA_LIVRE', title: 'Nenhuma doca livre agora. Espere uma vagar ou libere sem doca.' });
    return escolhida.doca;
  }
  if (informadas && !informadas.includes(doca)) throw new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail: `A ${doca} não está na lista de docas do terminal.` });
  const ocupada = docas.find((d) => d.doca === doca && !livre(d));
  if (ocupada) throw new DomainError({ status: 409, code: 'DOCA_OCUPADA', title: `O veículo ${ocupada.placa} ainda está na ${doca}. Escolha outra doca ou espere ele sair.` });
  return doca;
}
