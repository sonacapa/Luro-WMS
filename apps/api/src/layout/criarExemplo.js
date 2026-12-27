// Cria o armazém de exemplo: zera só o exemplo anterior (zonas CORR_*, estoque marcado como dados_exemplo,
// agendamentos AGD-10K-* e desovas fictícias de origem) e importa o novo. Os cenários de desenvolvimento não são tocados.
// Atenção: só para dados fictícios. Antes de operar com carga real, este recurso deve ser desativado.
import { DomainError } from '../http/problem.js';
import { inTransaction, layoutAtual } from './service.js';
import { importEditorLayout } from './importar.js';
import { gerarArmazemExemplo } from './exemplo.js';

const ZONAS = ['CORR_ALF', 'CORR_NAO'];
const EXEMPLO = 'SELECT id FROM inventory_units WHERE dados_exemplo';

async function apagarExemploAnterior(client) {
  await client.query(`DELETE FROM load_appointments WHERE appointment_code LIKE 'AGD-10K-%'`);
  await client.query(`DELETE FROM appointment_items WHERE unit_id IN (${EXEMPLO})`);
  await client.query(`DELETE FROM unit_movements WHERE unit_id IN (${EXEMPLO})`);
  await client.query(`DELETE FROM unit_locks WHERE unit_id IN (${EXEMPLO})`);
  await client.query(`UPDATE devanning_scans SET unit_id = NULL WHERE unit_id IN (${EXEMPLO})`);
  await client.query('DELETE FROM inventory_units WHERE dados_exemplo');
  await client.query(`DELETE FROM devanning_sessions WHERE master_bl LIKE 'MBL-EX-%'
    AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.devanning_session_id = devanning_sessions.id)`);
  await client.query(
    `DELETE FROM warehouse_slots WHERE zone_id IN (SELECT id FROM warehouse_zones WHERE zone_code = ANY($1))`, [ZONAS]);
  await client.query(
    `DELETE FROM warehouse_racks WHERE street_id IN (
       SELECT st.id FROM warehouse_streets st JOIN warehouse_zones z ON z.id = st.zone_id WHERE z.zone_code = ANY($1))`, [ZONAS]);
  await client.query(
    `DELETE FROM warehouse_streets WHERE zone_id IN (SELECT id FROM warehouse_zones WHERE zone_code = ANY($1))`, [ZONAS]);
}

// `substituir` é só para o script de desenvolvimento (infra/db/carregar-armazem-10k.mjs).
export async function criarArmazemExemplo(actor, { substituir = false } = {}) {
  // Só num armazém vazio: o exemplo apaga e refaz as zonas em que o editor desenha.
  if (!substituir && (await layoutAtual())?.ruas?.length > 0) {
    throw new DomainError({ status: 409, code: 'ARMAZEM_COM_LAYOUT', title: 'O armazém já tem corredores. O exemplo só pode ser criado num armazém vazio.' });
  }
  await inTransaction(actor, apagarExemploAnterior);
  return importEditorLayout(gerarArmazemExemplo(), actor);
}
