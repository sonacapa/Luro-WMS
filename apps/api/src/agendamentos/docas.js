// Docas do terminal: cadastro (só ADM), quem está em cada uma agora e a escolha feita na liberação do veículo.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';

const MODOS = ['AUTOMATICA', 'ESCOLHIDA', 'SEM_DOCA'];
const USOS = ['CARREGAMENTO', 'DESOVA', 'MISTA'];
const MAX_NOME = 20;
const MAX_POR_VEZ = 50;
// Uma doca com contêiner marcado para as próximas horas só é usada pela escolha automática se não houver outra.
const FOLGA_DESOVA_H = 2;
const COM_VEICULO = ['EM_DOCA', 'CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'];
const ordem = (a, b) => a.localeCompare(b, 'pt-BR', { numeric: true });
const invalido = (detail) => new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
const conflito = (title) => new DomainError({ status: 409, code: 'DOCA_EM_USO', title });

// Uma mudança na agenda por vez: não repete o número do agendamento nem dá a mesma doca a dois veículos.
export const travarAgenda = (client) => client.query("SELECT pg_advisory_xact_lock(hashtext('agendamento-sequencia'))");

export async function situacaoDasDocas(client = pool) {
  const { rows: docas } = await client.query('SELECT id, nome AS doca, uso FROM terminal_docks');
  const { rows: veiculos } = await client.query(
    'SELECT dock_code AS doca, plate AS placa, appointment_code AS agendamento, status FROM load_appointments WHERE dock_code IS NOT NULL AND status::text = ANY($1) ORDER BY called_to_dock_at', [COM_VEICULO]);
  const { rows: conteineres } = await client.query(
    `SELECT dock_code AS doca, container_no AS conteiner, status <> 'ABERTA' AS "naDoca" FROM devanning_sessions
     WHERE dock_code IS NOT NULL AND master_bl IS NOT NULL
       AND (status IN ('EM_ANDAMENTO', 'DIVERGENCIA') OR (status = 'ABERTA' AND scheduled_at BETWEEN NOW() - INTERVAL '1 hour' AND NOW() + make_interval(hours => $1)))`, [FOLGA_DESOVA_H]);
  return docas.sort((a, b) => ordem(a.doca, b.doca)).map((d) => {
    const veiculo = veiculos.find((v) => v.doca === d.doca);
    const daDoca = conteineres.filter((c) => c.doca === d.doca);
    return { ...d, placa: veiculo?.placa ?? null, agendamento: veiculo?.agendamento ?? null, status: veiculo?.status ?? null,
      desova: daDoca.find((c) => c.naDoca)?.conteiner ?? null, desovaPerto: daDoca.find((c) => !c.naDoca)?.conteiner ?? null };
  });
}

// ---- Cadastro
const lerNome = (v) => {
  const nome = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().toUpperCase() : '';
  if (nome.length > MAX_NOME) throw invalido(`O nome da doca pode ter até ${MAX_NOME} caracteres: ${nome.slice(0, MAX_NOME)}…`);
  return nome;
};
const lerUso = (v) => { if (!USOS.includes(v)) throw invalido('Diga se a doca é para carregamento, desova ou mista.'); return v; };

// Uma ou várias de uma vez, todas com o mesmo uso. Ou entram todas, ou nenhuma.
export function criarDocas(body, ator) {
  const nomes = [...new Set((Array.isArray(body?.nomes) ? body.nomes : []).map(lerNome).filter(Boolean))];
  const uso = lerUso(body?.uso);
  if (nomes.length === 0) throw invalido('Informe o nome da doca.');
  if (nomes.length > MAX_POR_VEZ) throw invalido(`Cadastre até ${MAX_POR_VEZ} docas por vez.`);
  return inTransaction(ator, async (client) => {
    await travarAgenda(client);
    const { rows: ja } = await client.query('SELECT nome FROM terminal_docks WHERE nome = ANY($1) ORDER BY nome', [nomes]);
    if (ja.length > 0) throw new DomainError({ status: 409, code: 'DOCA_JA_EXISTE', title: ja.length === 1 ? `A ${ja[0].nome} já está cadastrada.` : `Já estão cadastradas: ${ja.map((d) => d.nome).join(', ')}.` });
    await client.query('INSERT INTO terminal_docks (nome, uso, updated_by) SELECT n, $2, $3 FROM unnest($1::text[]) n', [nomes, uso, ator.login]);
    for (const nome of nomes) await auditar(client, 'terminal_docks', nome, 'DOCA_CRIADA', ator, null, { uso });
    return { criadas: nomes };
  });
}

async function docaTravada(client, id) {
  await travarAgenda(client);
  const { rows: [d] } = /^[0-9a-f-]{36}$/i.test(id) ? await client.query('SELECT id, nome, uso FROM terminal_docks WHERE id = $1 FOR UPDATE', [id]) : { rows: [] };
  if (!d) throw new DomainError({ status: 404, code: 'DOCA_NAO_ENCONTRADA', title: 'Esta doca não existe mais. Atualize a lista.' });
  const { rows: [v] } = await client.query('SELECT plate AS placa FROM load_appointments WHERE dock_code = $1 AND status::text = ANY($2) LIMIT 1', [d.nome, COM_VEICULO]);
  const { rows: [c] } = await client.query("SELECT container_no AS conteiner FROM devanning_sessions WHERE dock_code = $1 AND status IN ('ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA') LIMIT 1", [d.nome]);
  return { ...d, placa: v?.placa, conteiner: c?.conteiner };
}

export function editarDoca(id, body, ator) {
  const nome = lerNome(body?.nome);
  const uso = lerUso(body?.uso);
  if (!nome) throw invalido('Informe o nome da doca.');
  return inTransaction(ator, async (client) => {
    const d = await docaTravada(client, id);
    if (uso === 'DESOVA' && d.placa) throw conflito(`O veículo ${d.placa} está na ${d.nome}. Espere ele sair para deixar a doca só para desova.`);
    if (uso === 'CARREGAMENTO' && d.conteiner) throw conflito(`O contêiner ${d.conteiner} tem desova na ${d.nome}. Mude a desova antes de deixar a doca só para carregamento.`);
    if (nome !== d.nome) {
      const { rowCount } = await client.query('SELECT 1 FROM terminal_docks WHERE nome = $1', [nome]);
      if (rowCount > 0) throw new DomainError({ status: 409, code: 'DOCA_JA_EXISTE', title: `A ${nome} já está cadastrada.` });
      // Quem está na doca agora acompanha o nome novo. O que já terminou guarda o nome da época.
      await client.query('UPDATE load_appointments SET dock_code = $2, updated_at = NOW() WHERE dock_code = $1 AND status::text = ANY($3)', [d.nome, nome, COM_VEICULO]);
      await client.query("UPDATE devanning_sessions SET dock_code = $2 WHERE dock_code = $1 AND status IN ('ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA')", [d.nome, nome]);
    }
    await client.query('UPDATE terminal_docks SET nome = $2, uso = $3, updated_by = $4, updated_at = NOW() WHERE id = $1', [id, nome, uso, ator.login]);
    await auditar(client, 'terminal_docks', nome, 'DOCA_ALTERADA', ator, null, { antes: `${d.nome}, ${d.uso}`, depois: `${nome}, ${uso}` });
    return { id, nome, uso };
  });
}

export function excluirDoca(id, ator) {
  return inTransaction(ator, async (client) => {
    const d = await docaTravada(client, id);
    if (d.placa) throw conflito(`O veículo ${d.placa} está na ${d.nome}. Espere ele sair para excluir.`);
    if (d.conteiner) throw conflito(`O contêiner ${d.conteiner} tem desova na ${d.nome}. Mude a desova antes de excluir.`);
    await client.query('DELETE FROM terminal_docks WHERE id = $1', [id]);
    await auditar(client, 'terminal_docks', d.nome, 'DOCA_EXCLUIDA', ator, null, { uso: d.uso });
    return { excluida: d.nome };
  });
}

// Desova não vai para doca que é só de carregamento.
export async function recusarDocaDaDesova(client, doca) {
  if (!doca) return;
  const { rowCount } = await client.query("SELECT 1 FROM terminal_docks WHERE nome = UPPER($1) AND uso = 'CARREGAMENTO'", [doca]);
  if (rowCount > 0) throw invalido(`A ${doca} é só para carregamento. Escolha uma doca de desova ou mista.`);
}

// ---- Liberação do veículo
export function parseLiberacao(body) {
  const doca = typeof body?.doca === 'string' ? body.doca.trim().toUpperCase().slice(0, MAX_NOME) || null : null;
  const modo = body?.modo ?? (doca ? 'ESCOLHIDA' : null);
  if (!MODOS.includes(modo)) throw invalido('Diga como definir a doca: automática, escolhida ou sem doca.');
  if (modo === 'ESCOLHIDA' && !doca) throw invalido('Escolha a doca.');
  return { modo, doca: modo === 'ESCOLHIDA' ? doca : null };
}

// Chame com a trava da agenda já feita. Só entram docas de carregamento e mistas.
export async function definirDoca(client, { modo, doca }, agendamento) {
  if (modo === 'SEM_DOCA') return null;
  const docas = (await situacaoDasDocas(client)).filter((d) => d.uso !== 'DESOVA');
  const livre = (d) => !d.agendamento || d.agendamento === agendamento;
  if (modo === 'AUTOMATICA') {
    const livres = docas.filter((d) => livre(d) && !d.desova);
    const escolhida = livres.find((d) => !d.desovaPerto) ?? livres[0];
    if (!escolhida) throw new DomainError({ status: 409, code: 'SEM_DOCA_LIVRE', title: 'Nenhuma doca de carregamento livre agora. Espere uma vagar ou libere sem doca.' });
    return escolhida.doca;
  }
  const pedida = docas.find((d) => d.doca === doca);
  if (!pedida) throw invalido(`A ${doca} não está cadastrada para carregamento.`);
  if (!livre(pedida)) throw new DomainError({ status: 409, code: 'DOCA_OCUPADA', title: `O veículo ${pedida.placa} ainda está na ${doca}. Escolha outra doca ou espere ele sair.` });
  return doca;
}
