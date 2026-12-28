// "Resolver agora" da tela inicial: cada item que pede atenção, com o motivo e a tela que resolve.
// A regra é a mesma do número "Pedem atenção" (inicio.js): problema, ou 1 minuto depois do horário sem começar.
import { getTodayDevanning, getTodayLoads } from './kpis.js';
import { pool } from '../db.js';
import { prazosPerto } from '../aduana/service.js';

const MIN_MS = 60_000;
const HORA_MIN = 60;
const NAO_COMECOU = ['AGENDADO', 'NO_PATIO', 'EM_DOCA'];
const LUGAR = { AGENDADO: 'O veículo ainda não chegou.', NO_PATIO: 'O veículo está no terminal, esperando liberação.', EM_DOCA: 'O veículo foi liberado e o carregamento não começou.' };

function ha(desde, agora) {
  const min = Math.max(1, Math.floor((agora - new Date(desde)) / MIN_MS));
  if (min < HORA_MIN) return `${min} min`;
  const dias = Math.floor(min / (HORA_MIN * 24));
  if (dias > 0) return dias === 1 ? '1 dia' : `${dias} dias`;
  const resto = min % HORA_MIN;
  return `${Math.floor(min / HORA_MIN)} h${resto ? ` ${resto} min` : ''}`;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export function pendenciaDoCarregamento(l, agora) {
  const base = { id: l.agendamento, tela: 'agendamentos' };
  const doca = l.doca ? `, ${l.doca}` : '';
  if (l.status === 'RETIDO_BLOQUEIO') return { ...base, ordem: 0, tipo: 'Bloqueado', titulo: `${l.placa} retido${doca}`, texto: 'Há etiqueta com trava ativa. Baixe a trava para o veículo sair.', tela: 'travas', acao: 'Ver travas' };
  if (l.status === 'NO_SHOW') return { ...base, ordem: 3, tipo: 'Não veio', titulo: `${l.placa} não compareceu`, texto: 'A carga está livre para outro agendamento.', acao: 'Ver agenda' };
  const passou = NAO_COMECOU.includes(l.status) && !l.inicio && agora - new Date(l.agendadoPara) >= MIN_MS;
  if (!passou) return null;
  return { ...base, ordem: 1, tipo: 'Atrasado', titulo: `${l.placa} atrasado há ${ha(l.agendadoPara, agora)}${doca}`, texto: LUGAR[l.status], acao: l.status === 'NO_PATIO' ? 'Liberar veículo' : 'Ver agenda' };
}

export function pendenciaDaDesova(d, agora) {
  const base = { id: d.id, tela: 'desovas', acao: 'Abrir desova' };
  const doca = d.doca ?? 'Sem doca';
  if (d.status === 'LACRE_DIVERGENTE') return { ...base, ordem: 0, tipo: 'Bloqueado', titulo: `Lacre não confere no contêiner ${d.conteiner}`, texto: `${doca}. O conferente está parado, aguardando a coordenação.`, acao: 'Analisar lacre' };
  if (d.status !== 'AGUARDANDO_LACRE' || !d.previsto || agora - new Date(d.previsto) < MIN_MS) return null;
  const carga = `${plural(d.lotes, 'BL', 'BLs')}, ${plural(d.declarado, 'volume', 'volumes')}.`;
  if (d.semDocumento) return { ...base, ordem: 2, tipo: 'Documento', titulo: `${d.conteiner} previsto há ${ha(d.previsto, agora)}, sem liberação`, texto: `${carga} Aguardando a documentação.`, tela: 'documentacao', acao: 'Abrir contêiner' };
  return { ...base, ordem: 1, tipo: 'Atrasado', titulo: `Desova do ${d.conteiner} atrasada há ${ha(d.previsto, agora)}`, texto: `${doca}. ${carga}`, acao: 'Abrir desova' };
}

// Abandono: avisa 30 dias antes. Vencido ou com até 15 dias sobe para o topo.
export function pendenciaDoPrazo(l) {
  const { dias, regime, nivel } = l.prazo;
  const oque = regime ? 'Entreposto do' : 'Prazo de abandono do';
  const quando = dias < 0 ? `venceu há ${plural(-dias, 'dia', 'dias')}` : dias === 0 ? 'vence hoje' : `vence em ${plural(dias, 'dia', 'dias')}`;
  return { id: `prazo-${l.lote}`, tela: 'situacao', ordem: nivel === 'aviso' ? 3 : 1, tipo: 'Prazo', titulo: `${oque} lote ${l.lote} ${quando}`,
    texto: [l.consignatario, plural(l.etiquetas, 'etiqueta', 'etiquetas')].filter(Boolean).join(', ') + '.', acao: 'Ver situação' };
}

// Carga que alguém procurou e não estava na posição. Sai da lista quando a etiqueta é movida.
const DIAS_NAO_ACHEI = 7;
async function naoEncontradas() {
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (a.entity_id) a.entity_id AS etiqueta, a.details->>'posicao' AS posicao, a.details->>'motivo' AS motivo, a.occurred_at AS quando, a.actor_name AS quem
     FROM audit_logs a JOIN inventory_units u ON u.lpn = a.entity_id
     WHERE a.action = 'CARGA_NAO_ENCONTRADA' AND a.entity = 'inventory_units' AND a.occurred_at > NOW() - INTERVAL '${DIAS_NAO_ACHEI} days'
       AND u.status IN ('DISPONIVEL', 'RESERVADA_CARGA') AND (u.last_movement_at IS NULL OR u.last_movement_at < a.occurred_at)
     ORDER BY a.entity_id, a.occurred_at DESC`);
  return rows;
}
export const pendenciaDaNaoEncontrada = (e, agora) => ({ id: `nao-achei-${e.etiqueta}`, tela: 'rastreio', ordem: 1, tipo: 'Não achada', titulo: `${e.etiqueta} não estava em ${e.posicao ?? 'nenhuma posição'}`,
  texto: `${e.motivo === 'OUTRA_CARGA' ? 'Havia outra carga no lugar' : 'A posição estava vazia'}. ${e.quem} avisou há ${ha(e.quando, agora)}.`, acao: 'Ver rastreio' });

// Lote que ficou pela metade: uma parte tem posição e a outra foi esquecida sem guardar.
const ESQUECIDO_MIN = 60;
async function lotesPelaMetade() {
  const { rows } = await pool.query(
    `SELECT u.lote_codigo AS lote, COUNT(*) FILTER (WHERE u.current_slot_id IS NULL)::int AS faltam, COUNT(*)::int AS total, MAX(u.last_movement_at) AS ultimo
     FROM inventory_units u WHERE u.lote_codigo IN (SELECT x.lote_codigo FROM inventory_units x WHERE x.current_slot_id IS NULL AND NOT x.aguarda_conferencia AND x.status IN ('DESOVA_PENDENTE', 'DISPONIVEL'))
       AND u.status IN ('DESOVA_PENDENTE', 'DISPONIVEL', 'RESERVADA_CARGA') AND NOT u.aguarda_conferencia
     GROUP BY u.lote_codigo HAVING COUNT(*) FILTER (WHERE u.current_slot_id IS NOT NULL) > 0 AND MAX(u.last_movement_at) < NOW() - INTERVAL '${ESQUECIDO_MIN} minutes'`);
  return rows;
}
export const pendenciaDoLotePelaMetade = (l, agora) => ({ id: `metade-${l.lote}`, tela: 'coletor', ordem: 2, tipo: 'Sem posição', titulo: `Lote ${l.lote} ficou pela metade`,
  texto: `${l.faltam} de ${plural(l.total, 'etiqueta', 'etiquetas')} sem posição. A última foi guardada há ${ha(l.ultimo, agora)}.`, acao: 'Abrir Tarefas' });

export async function pendenciasDoInicio(agora = new Date()) {
  const [cargas, { desovas }, prazos, sumidas, metade] = await Promise.all([getTodayLoads(), getTodayDevanning(), prazosPerto(agora), naoEncontradas(), lotesPelaMetade()]);
  return [...cargas.map((l) => pendenciaDoCarregamento(l, agora)), ...desovas.map((d) => pendenciaDaDesova(d, agora)), ...prazos.map(pendenciaDoPrazo), ...sumidas.map((e) => pendenciaDaNaoEncontrada(e, agora)), ...metade.map((l) => pendenciaDoLotePelaMetade(l, agora))]
    .filter(Boolean).sort((a, b) => a.ordem - b.ordem).map(({ ordem, ...p }) => p);
}
