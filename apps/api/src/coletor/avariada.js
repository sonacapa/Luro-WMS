// Carga avariada pode ir para a quadra, mas só com o registro completo: foto, motivo, peso e medidas. A trava continua e impede a saída.
// Devolve { motivo, mensagem } quando a trava impede mover a etiqueta, ou null.
const SO_IMPEDEM_SAIDA = ['BLOQ_PAGAMENTO', 'BLOQ_FRETE', 'BLOQ_ICMS', 'BLOQ_AFRMM', 'BLOQ_FMA'];
export async function impedimentoDaTrava(client, unidade) {
  if (Number(unidade.active_locks_count) === 0) return null;
  const { rows: ativas } = await client.query('SELECT lock_type AS tipo FROM unit_locks WHERE unit_id = $1 AND is_active', [unidade.id]);
  // Pagamento, frete, impostos e abandono impedem a saída, não a mudança de posição dentro do armazém.
  const impedem = ativas.filter((t) => !SO_IMPEDEM_SAIDA.includes(t.tipo));
  if (impedem.length === 0) return null;
  if (impedem.some((t) => t.tipo !== 'BLOQ_AVARIA')) return { motivo: 'UNIDADE_BLOQUEADA', mensagem: 'LPN bloqueado. Não pode ser movido.' };
  const { rows: [r] } = await client.query(
    `SELECT COUNT(*)::int AS registros,
            COALESCE(bool_or(NULLIF(trim(d.notes), '') IS NULL), FALSE) AS "semMotivo",
            COALESCE(bool_or(d.weight_kg IS NULL), FALSE) AS "semPeso",
            COALESCE(bool_or(d.length_cm IS NULL OR d.width_cm IS NULL OR d.height_cm IS NULL), FALSE) AS "semMedidas",
            NOT EXISTS (SELECT 1 FROM devanning_photos f WHERE f.unit_id = $1 AND f.kind = 'AVARIA' AND NOT f.cancelada) AS "semFoto"
     FROM devanning_scans d WHERE d.unit_id = $1 AND d.divergence_type = 'AVARIA' AND NOT d.cancelada`,
    [unidade.id],
  );
  if (r.registros === 0) {
    // Avaria registrada no armazém (V036) já nasce completa.
    const { rowCount } = await client.query('SELECT 1 FROM unit_damages WHERE unit_id = $1 LIMIT 1', [unidade.id]);
    return rowCount > 0 ? null : { motivo: 'AVARIA_SEM_REGISTRO', mensagem: 'Etiqueta travada por avaria sem foto, motivo, peso e medidas. Use Coletor > Registrar avaria.' };
  }
  const falta = [r.semFoto && 'foto', r.semMotivo && 'motivo', r.semPeso && 'peso', r.semMedidas && 'medidas'].filter(Boolean);
  if (falta.length === 0) return null;
  return { motivo: 'AVARIA_INCOMPLETA', mensagem: `Carga avariada: falta ${falta.join(', ')}. Complete na Desova antes de guardar.` };
}
