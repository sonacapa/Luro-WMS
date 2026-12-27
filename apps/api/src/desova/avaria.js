// Avaria do marcante: tipo, peso e medidas do volume avariado (sem m³), trava e separação da parte avariada.
// Peso, medidas e foto podem ser completados depois; a desova não fecha sem eles.
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar, negado } from '../coletor/service.js';
import { invalido, sessaoTravada, txt } from './comum.js';

const TIPOS_AVARIA = ['AMASSADA', 'MOLHADA', 'RASGADA', 'CONTAMINADA', 'OUTRA'];
const LIMITES = { peso: [0.001, 100000], comprimento: [0.1, 5000], largura: [0.1, 5000], altura: [0.1, 5000] };
const PODE_SEPARAR = ['DESOVA_PENDENTE', 'DISPONIVEL'];

// Medida vazia fica nula. Devolve null quando alguma foi preenchida errado.
export function lerMedidas(dados) {
  const medidas = {};
  for (const [campo, [minimo, maximo]] of Object.entries(LIMITES)) {
    const bruto = dados[campo];
    if (bruto === undefined || bruto === null || bruto === '') { medidas[campo] = null; continue; }
    const n = Number(bruto);
    if (!Number.isFinite(n) || n < minimo || n > maximo) return null;
    medidas[campo] = n;
  }
  return medidas;
}

// Motivo da recusa, ou null. `volumes` é a quantidade da etiqueta; null quando ela ainda não foi conferida.
export function recusaDaAvaria(dados, volumes) {
  if (dados.tipoAvaria && !TIPOS_AVARIA.includes(dados.tipoAvaria)) return negado('TIPO_AVARIA_INVALIDO', 'tipoAvaria', 'Tipo de avaria inválido.');
  if (!txt(dados.observacao, 500)) return negado('OBSERVACAO_OBRIGATORIA', 'observacao', 'Descreva o motivo da avaria.');
  if (!lerMedidas(dados)) return negado('MEDIDA_INVALIDA', 'peso', 'Peso ou medida inválida. Informe o peso em kg e as medidas em cm.');
  const qtd = Number(dados.quantidade);
  if (!Number.isInteger(qtd) || qtd < 1) return negado('QUANTIDADE_INVALIDA', 'quantidade', 'Informe quantos volumes estão avariados.');
  if (volumes !== null && qtd > volumes) return negado('AVARIA_ACIMA_DA_ETIQUETA', 'quantidade', `A etiqueta tem ${volumes} volume(s). Informe até ${volumes} avariado(s).`);
  return null;
}

export async function inserirOcorrencia(client, s, { loteId, unidade, tipo, quantidade, observacao, tipoAvaria }, ator, dispositivo, medidas = {}) {
  const { peso = null, comprimento = null, largura = null, altura = null } = medidas;
  const medido = [peso, comprimento, largura, altura].some((m) => m !== null);
  await client.query(
    `INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, qty_counted, notes, idempotency_key, scanned_by, device_id, damage_type,
                                  weight_kg, length_cm, width_cm, height_cm, measured_by, measured_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, gen_random_uuid(), $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [s.id, loteId, unidade?.id ?? null, unidade?.lpn ?? '-', tipo, quantidade, observacao, ator.login, dispositivo, tipoAvaria ?? null,
      peso, comprimento, largura, altura, medido ? ator.login : null, medido ? new Date() : null],
  );
}

// Só parte da etiqueta está avariada: os volumes avariados saem para outra etiqueta e o resto fica livre.
// Na desova a nova sai sem posição; no armazém ela fica na mesma posição da original.
export async function separarAvariados(client, u, quantidade, { conteiner, status = 'DESOVA_PENDENTE', slotId = null }, ator, dispositivo) {
  const { rows: [nova] } = await client.query(
    `INSERT INTO inventory_units (customs_regime, dta_number, devanning_session_id, devanning_lot_id, status, lote_codigo, volumes, bl_number, ncm_code,
                                  aguarda_conferencia, conferida_em, conferida_por, client_id, embalagem, uom, net_weight_kg, dados_exemplo, lpn_anterior,
                                  current_slot_id, last_movement_at)
     SELECT customs_regime, dta_number, devanning_session_id, devanning_lot_id, $3::unit_status, lote_codigo, $2, bl_number, ncm_code,
            FALSE, conferida_em, conferida_por, client_id, embalagem, uom, round(net_weight_kg * $2::numeric / volumes, 3), dados_exemplo, lpn,
            $4::uuid, last_movement_at
     FROM inventory_units WHERE id = $1 RETURNING id, lpn, created_at`,
    [u.id, quantidade, status, slotId],
  );
  await client.query(
    `UPDATE inventory_units SET net_weight_kg = round(net_weight_kg * (volumes - $2::numeric) / volumes, 3), volumes = volumes - $2::numeric, updated_at = NOW() WHERE id = $1`,
    [u.id, quantidade],
  );
  await client.query(
    `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, evidence_url, applied_by, applied_at)
     SELECT $2, lock_type, reference_code, reason, evidence_url, applied_by, applied_at FROM unit_locks WHERE unit_id = $1 AND is_active
     ON CONFLICT DO NOTHING`,
    [u.id, nova.id],
  );
  const detalhes = { conteiner, de: u.lpn, para: nova.lpn, volumes: quantidade };
  await auditar(client, 'inventory_units', u.lpn, 'AVARIADOS_SEPARADOS', ator, dispositivo, detalhes);
  await auditar(client, 'inventory_units', nova.lpn, 'ETIQUETA_GERADA_PARA_AVARIA', ator, dispositivo, detalhes);
  return nova;
}

// Registra e trava. Chamar só depois de recusaDaAvaria. Devolve a etiqueta avariada e se ela é nova.
export async function registrarAvaria(client, s, u, dados, ator, dispositivo) {
  const quantidade = Number(dados.quantidade);
  const separar = !u.aguarda && quantidade < u.volumes;
  const alvo = separar ? await separarAvariados(client, u, quantidade, { conteiner: s.container_no }, ator, dispositivo) : u;
  const observacao = txt(dados.observacao, 500);
  await inserirOcorrencia(client, s, { loteId: u.loteId, unidade: alvo, tipo: 'AVARIA', quantidade, observacao, tipoAvaria: dados.tipoAvaria || null }, ator, dispositivo, lerMedidas(dados));
  await client.query(
    `INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by) VALUES ($1, 'BLOQ_AVARIA', $2, $3, $4) ON CONFLICT DO NOTHING`,
    [alvo.id, s.container_no, `Avaria na desova: ${observacao}`, ator.login],
  );
  return { etiqueta: alvo.lpn, separada: separar };
}

export const podeSeparar = (status) => PODE_SEPARAR.includes(status);

// Completa ou corrige peso e medidas de uma avaria já registrada.
export function medirAvaria(id, avariaId, dados, ator, dispositivo) {
  const m = lerMedidas(dados ?? {});
  if (!m || Object.values(m).some((v) => v === null)) throw invalido('Informe o peso em kg e comprimento, largura e altura em cm.');
  return inTransaction(ator, async (client) => {
    const s = await sessaoTravada(client, id);
    if (s.status !== 'EM_ANDAMENTO') throw new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: 'A desova não está em andamento' });
    const { rows } = await client.query(
      `UPDATE devanning_scans SET weight_kg = $3, length_cm = $4, width_cm = $5, height_cm = $6, measured_by = $7, measured_at = NOW()
       WHERE id = $1 AND session_id = $2 AND divergence_type = 'AVARIA' AND NOT cancelada RETURNING lpn`,
      [avariaId, id, m.peso, m.comprimento, m.largura, m.altura, ator.login],
    );
    if (rows.length === 0) throw new DomainError({ status: 404, code: 'AVARIA_NAO_ENCONTRADA', title: 'Avaria não encontrada' });
    await auditar(client, 'inventory_units', rows[0].lpn, 'AVARIA_MEDIDA', ator, dispositivo, { conteiner: s.container_no, ...m });
    return { id: avariaId, ...m };
  });
}
