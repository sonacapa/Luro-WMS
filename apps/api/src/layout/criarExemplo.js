// Cria o armazém de exemplo: zera só o exemplo anterior (zonas CORR_*, estoque LPN-10K e agendamentos AGD-10K-*)
// e importa o novo. Os dados do cenário de desenvolvimento (RUA1..RUA3, LPN-DEV, LPN-OPS) não são tocados.
import { inTransaction } from './service.js';
import { importEditorLayout } from './importar.js';
import { gerarArmazemExemplo } from './exemplo.js';

const ZONAS = ['CORR_ALF', 'CORR_NAO'];

async function apagarExemploAnterior(client) {
  await client.query(`DELETE FROM load_appointments WHERE appointment_code LIKE 'AGD-10K-%'`);
  await client.query(`DELETE FROM inventory_units WHERE lpn LIKE 'LPN-10K-%'`);
  await client.query(
    `DELETE FROM warehouse_slots WHERE zone_id IN (SELECT id FROM warehouse_zones WHERE zone_code = ANY($1))`, [ZONAS]);
  await client.query(
    `DELETE FROM warehouse_racks WHERE street_id IN (
       SELECT st.id FROM warehouse_streets st JOIN warehouse_zones z ON z.id = st.zone_id WHERE z.zone_code = ANY($1))`, [ZONAS]);
  await client.query(
    `DELETE FROM warehouse_streets WHERE zone_id IN (SELECT id FROM warehouse_zones WHERE zone_code = ANY($1))`, [ZONAS]);
}

export async function criarArmazemExemplo(actor) {
  await inTransaction(actor, apagarExemploAnterior);
  return importEditorLayout(gerarArmazemExemplo(), actor);
}
