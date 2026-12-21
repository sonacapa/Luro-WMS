-- Publica uma nova versão do layout com a área Heap (local de separação, sem limite de itens).
-- Copia a versão atual e acrescenta a área. Posição fora dos corredores (que começam em x = 100).
INSERT INTO layout_versions (version_no, published_by, snapshot)
SELECT MAX(lv.version_no) + 1, 'sistema',
       (SELECT snapshot FROM layout_versions WHERE snapshot ? 'versao' ORDER BY version_no DESC LIMIT 1)
       || jsonb_build_object('areas', jsonb_build_array(jsonb_build_object(
            'id', 'heap', 'nome', 'Heap', 'tipo', 'SEPARACAO', 'zoneCode', 'HEAP',
            'x', 40, 'y', 0, 'largura', 40, 'profundidade', 18)))
FROM layout_versions lv
WHERE NOT EXISTS (
  SELECT 1 FROM layout_versions v
  WHERE v.snapshot ? 'areas' AND v.snapshot->'areas' @> '[{"zoneCode":"HEAP"}]'
);
