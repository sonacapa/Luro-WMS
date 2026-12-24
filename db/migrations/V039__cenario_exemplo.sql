-- V039: cenário fictício para demonstração e teste. Enquanto não há integração com o sistema de origem, os dados vêm daqui.
-- Cada chamada cria uma remessa nova: um contêiner em cada etapa da desova, travas e avarias no estoque e agendamentos.
-- Esta migração só define a função. Para criar os dados: npm run db:cenario (ou SELECT fn_criar_cenario_exemplo()).
CREATE OR REPLACE FUNCTION fn_criar_cenario_exemplo()
RETURNS TEXT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_foto CONSTANT BYTEA := decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDACQZGyAbFyQgHiApJyQrNls7NjIyNm9PVEJbhHSKiIF0f32Ro9GxkZrFnX1/tve4xdje6uzqja////7j/9Hl6uH/wAALCACMAMgBAREA/8QAGgABAAMBAQEAAAAAAAAAAAAAAAMEBQIGAf/EADQQAAEDAgMGAwcDBQAAAAAAAAABAgMEERITcjM0U4GSsSEx0RQiMkNRocEFQUJSYWNxkf/aAAgBAQAAPwDRAAAAAAAAAAAAAAAAAAAAAAAAAAPPgAAAAAAAAG5T7vFoTsSAAHnwATUm8M59jRAOJti/SplmjSbuzn3JgCjXbZNPqVgAblPu8WhOxIAAefABNSbwzn2NEA4m2L9KmWaNJu7OfcmAKNdtk0+pWABuU+7xaE7EgAB58AE1JvDOfY0QDibYv0qZZo0m7s59yYAo122TT6lYAG5T7vFoTsSAAHnwATUm8M59jRAOJti/SplmjSbuzn3JgCjXbZNPqVgAblPu8WhOxIAAefAAAAAAAAANyn3eLQnYkAAPPg1wAZc22fqUs0HzOX5LYBWrtimr1KJrgAy5ts/UpwblPu8WhOxIAAefBrgAy5ts/UpZoPmcvyWwCtXbFNXqUTXABlzbZ+pTg3Kfd4tCdiQAA8+DXABlzbZ+pSzQfM5fktgFau2KavUomuADLm2z9SnBuU+7xaE7EgAB58GuADLm2z9Slmg+Zy/JbAK1dsU1epRNcAGXNtn6lODcp93i0J2JAADz4AAAAAAAABuU+7xaE7EgABHkQ8KPpQZEPCj6UGRDwo+lBkQ8KPpQZEPCj6UGRDwo+lBkQ8KPpQZEPCj6UGRDwo+lBkQ8KPpQZEPCj6UGRDwo+lBkQ8KPpQZEPCj6UGRDwo+lBkQ8KPpQZEPCj6UGRDwo+lBkQ8KPpQkREREREsieSIAACnHWTytxR0uJt7XzEQklqlbLlRRLLIiXVEWyJzPjat0jXIyFVlYtnRq5E53Oaeqlnfb2ezUdhc7Gngo9sc5XLDA6RjVsrr2/59SxDK2eJJGeSlVtdI6NZfZly083I9F+xJNV4EhWKPMzfL3rHcMkz3KksGWlvBcaLc4nqXxztijhzHK3F8Vj7nTpC97qfCrfFG40W5yytbK+JkTcSvS7vH4UPiVcz5JGxU2NGOwquNEFRWOp2Rq+H3n3u3F5H2etSKeONGYsdvG9rXU5WslV8qMp8bY1VFXH+Dv2xqpArW3SZbeK+RPLI2KNz3rZrU8Sr7a5rUfJTuZEv8r3+xcRbpdAAAZ36fT44kfmyts5fda6yHavSkrZXyoqRyIlnWv5fsdUt5auWoRqpGqI1t08/wC4oEuydP8AK4jpqhtJDkzI5HtVbIifF/on/T43R03vpZXKrrfQp01VEyifEqqsi4kRqIvjcTsyYqNsrnMte6t80LVG+FXubFUSyra9nqq2+xDWqxK5iySPjbl/ExfHzJIqmCKnkeyZ8uH+tVvf9kIaVH0kzVlaiJOnmifCv0OEdC2oqM2oliXMWyMVfH7E06MmWlax6va5HIjnea+FitHiexkj/NJWMTkhYhp0nmqcUkjUzFRUa6yKdVeXTPpP4sY5TqokZW0sjKd2NyWW1lQ4nqmz02TG1yyuREw28i9G3BG1q+NkRDoAAAAAAAAAAAAAAAAAAAAAAAAAH//Z', 'base64');
    v_remessa INTEGER;
    v_sessao UUID;
    v_lote UUID;
    v_ag UUID;
    v_un RECORD;
    v_aberto TIMESTAMPTZ;
    v_fim TIMESTAMPTZ;
    v_tudo BOOLEAN;
    v_fora INTEGER;
    v_seq INTEGER;
    v_ano TEXT := to_char(NOW() AT TIME ZONE 'America/Sao_Paulo', 'YYYY');
    v_codigo TEXT;
    c RECORD;
    b RECORD;
    a RECORD;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('cenario-exemplo'));
    SELECT COALESCE(MAX(substring(master_bl FROM '^MBLDEMO([0-9]{2,})[0-9]{2}$')::INTEGER), 0) + 1 INTO v_remessa
    FROM devanning_sessions WHERE master_bl LIKE 'MBLDEMO%';

    -- Etapas: 0 aguardando documentação, 1 liberado, 2 etiquetado, 3 lacre divergente, 4 em conferência, 5 falta vistoria, 6 finalizado.
    -- `previsto` e `aberto` em horas a partir de agora. Nos BLs: q = volumes, v = volumes por etiqueta.
    FOR c IN SELECT * FROM (VALUES
        (1, 0, 26, 0, 'MV Atlântico Exemplo', 'Shanghai', 'DOCA-01', '[{"c":"Eletro Aurora Importadora","r":"IMPORTACAO","q":40,"v":10,"e":"PALETE","m":"Eletrodomésticos"},{"c":"Casa Lume Comercial","r":"IMPORTACAO","q":12,"v":1,"e":"CAIXA","m":"Luminárias"},{"c":"TecnoVale Componentes","r":"DTA","q":18,"v":1,"e":"CAIXA","m":"Placas eletrônicas"}]'),
        (2, 0, 30, 0, 'MV Serra Exemplo', 'Hamburg', 'DOCA-02', '[{"c":"Metalúrgica Pinheiral","r":"NACIONAL","q":8,"v":1,"e":"BOBINA","m":"Bobina de aço"}]'),
        (3, 0, 50, 0, 'MV Atlântico Exemplo', 'Ningbo', 'DOCA-03', '[{"c":"Têxtil Rio Claro Exemplo","r":"ENTREPOSTO","q":30,"v":5,"e":"FARDO","m":"Tecido em rolo"},{"c":"Brinquedos Pipa","r":"IMPORTACAO","q":24,"v":4,"e":"CAIXA","m":"Brinquedos"}]'),
        (4, 1, 2, 0, 'MV Litoral Exemplo', 'Rotterdam', 'DOCA-04', '[{"c":"Química Horizonte Exemplo","r":"IMPORTACAO","q":10,"v":1,"e":"TAMBOR","m":"Aditivo industrial"},{"c":"Agro Campo Novo","r":"DTA","q":20,"v":5,"e":"SACO","m":"Sementes tratadas"}]'),
        (5, 2, 3, 0, 'MV Litoral Exemplo', 'Antwerp', 'DOCA-05', '[{"c":"Móveis Jacarandá Exemplo","r":"NACIONAL","q":6,"v":1,"e":"CAIXA_MADEIRA","m":"Ferragens para móveis"},{"c":"Bike Mundo","r":"IMPORTACAO","q":9,"v":1,"e":"CAIXA","m":"Bicicletas desmontadas"}]'),
        (6, 3, 1, 0, 'MV Serra Exemplo', 'Santos', 'DOCA-06', '[{"c":"Papelaria Central Exemplo","r":"NACIONAL","q":16,"v":4,"e":"CAIXA","m":"Material escolar"}]'),
        (7, 4, -1, 1, 'MV Horizonte Exemplo', 'Busan', 'DOCA-07', '[{"c":"Auto Peças Trevo","r":"IMPORTACAO","q":5,"v":1,"e":"CAIXA","m":"Peças automotivas"},{"c":"Ferramentas Bravo","r":"IMPORTACAO","q":8,"v":1,"e":"CAIXA","m":"Ferramentas manuais"},{"c":"Clínica Vida Exemplo","r":"DTA","q":4,"v":1,"e":"CAIXA_MADEIRA","m":"Equipamento de fisioterapia"},{"c":"Loja Maré Alta","r":"NACIONAL","q":20,"v":5,"e":"FARDO","m":"Confecções"}]'),
        (8, 5, -3, 3, 'MV Horizonte Exemplo', 'Yokohama', 'DOCA-08', '[{"c":"Som e Imagem Exemplo","r":"IMPORTACAO","q":6,"v":1,"e":"CAIXA","m":"Caixas de som"},{"c":"Vidraçaria Cristal Exemplo","r":"IMPORTACAO","q":4,"v":1,"e":"ENGRADADO","m":"Vidro temperado"}]'),
        (9, 6, -6, 6, 'MV Baía Exemplo', 'Valencia', 'DOCA-01', '[{"c":"Vinhos do Vale Exemplo","r":"IMPORTACAO","q":10,"v":2,"e":"CAIXA","m":"Bebidas"},{"c":"Cerâmica Barro Vivo","r":"NACIONAL","q":6,"v":1,"e":"PALETE","m":"Revestimento cerâmico"}]'),
        (10, 6, -33, 33, 'MV Baía Exemplo', 'Genova', 'DOCA-02', '[{"c":"Máquinas Sul Exemplo","r":"IMPORTACAO","q":3,"v":1,"e":"CAIXA_MADEIRA","m":"Motores elétricos"}]')
    ) AS t(n, etapa, previsto, aberto, navio, porto, doca, bls)
    LOOP
        v_codigo := lpad(v_remessa::TEXT, 2, '0') || lpad(c.n::TEXT, 2, '0');
        v_aberto := NOW() - make_interval(hours => c.aberto);
        v_fim := v_aberto + INTERVAL '2 hours';
        INSERT INTO devanning_sessions (container_no, seal_number, seal_customs_declared, master_bl, ce_master, dock_code, scheduled_at, opened_by, opened_at,
                                        container_type, carrier_name, vessel_name, voyage, origin_port, gross_weight_kg, tare_kg, status)
        VALUES (fn_conteiner_com_digito('DEMU' || lpad((v_remessa * 100 + c.n)::TEXT, 6, '0')), 'LO' || v_codigo, 'RFB' || v_codigo, 'MBLDEMO' || v_codigo,
                '15260600000' || v_codigo, c.doca, NOW() + make_interval(hours => c.previsto), 'exemplo', LEAST(NOW(), v_aberto) - INTERVAL '1 day',
                '40HC', 'Armador de Exemplo', c.navio, '6' || v_codigo, c.porto, 14000 + c.n * 900, 3900, 'ABERTA')
        RETURNING id INTO v_sessao;

        FOR b IN SELECT x.*, o.ordem, jsonb_array_length(c.bls::JSONB) AS total
                 FROM jsonb_array_elements(c.bls::JSONB) WITH ORDINALITY AS o(bl, ordem)
                 CROSS JOIN LATERAL jsonb_to_record(o.bl) AS x(c TEXT, r customs_regime, q INTEGER, v INTEGER, e TEXT, m TEXT)
        LOOP
            -- Um BL só: carga direta, o BL é o próprio master.
            INSERT INTO devanning_lots (session_id, house_bl, ce_house, consignee_name, customs_regime, qty_declared, especie, dta_number, lote_codigo,
                                        cargo_description, shipping_marks, gross_weight_kg, wood_packaging)
            VALUES (v_sessao, CASE WHEN b.total = 1 THEN 'MBLDEMO' || v_codigo ELSE 'HBLDEMO' || v_codigo || b.ordem END, '1526070000' || v_codigo || b.ordem,
                    b.c, b.r, b.q, b.e, CASE WHEN b.r = 'DTA' THEN 'DTA-EX-' || v_codigo || b.ordem END, fn_proximo_lote(),
                    b.m, 'MARCA ' || b.ordem, b.q * 85, b.e IN ('PALETE', 'CAIXA_MADEIRA', 'ENGRADADO'))
            RETURNING id INTO v_lote;
            CONTINUE WHEN c.etapa < 2;

            INSERT INTO inventory_units (customs_regime, dta_number, devanning_session_id, devanning_lot_id, status, lote_codigo, volumes, bl_number,
                                         aguarda_conferencia, dados_exemplo)
            SELECT l.customs_regime, l.dta_number, v_sessao, v_lote, 'DESOVA_PENDENTE', l.lote_codigo, b.v, l.house_bl, TRUE, TRUE
            FROM devanning_lots l CROSS JOIN generate_series(1, b.q / b.v) WHERE l.id = v_lote;
            CONTINUE WHEN c.etapa < 4;

            -- Em conferência: o primeiro BL está pronto, o segundo pela metade e os outros não começaram.
            v_tudo := c.etapa >= 5 OR b.ordem = 1;
            UPDATE inventory_units u
            SET aguarda_conferencia = FALSE, embalagem = b.e, conferida_por = 'exemplo',
                conferida_em = v_aberto + make_interval(mins => (b.ordem * 10 + x.n)::INTEGER)
            FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY lpn) AS n FROM inventory_units WHERE devanning_lot_id = v_lote) x
            WHERE u.id = x.id AND (v_tudo OR (b.ordem = 2 AND x.n <= b.q / b.v / 2));
            IF v_tudo THEN
                INSERT INTO devanning_photos (session_id, lot_id, kind, image_jpeg, taken_by, taken_at)
                VALUES (v_sessao, v_lote, 'CARGA', v_foto, 'exemplo', v_aberto + make_interval(mins => (b.ordem * 10 + 9)::INTEGER));
            END IF;

            SELECT id, lpn, volumes INTO v_un FROM inventory_units WHERE devanning_lot_id = v_lote AND NOT aguarda_conferencia ORDER BY lpn LIMIT 1;
            -- Avaria completa: foto, motivo, peso, medidas e trava.
            IF b.ordem = 2 AND c.etapa IN (4, 5) THEN
                INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, qty_counted, notes, idempotency_key, scanned_by, damage_type,
                                             weight_kg, length_cm, width_cm, height_cm, measured_by, measured_at)
                VALUES (v_sessao, v_lote, v_un.id, v_un.lpn, 'AVARIA', v_un.volumes, 'Canto amassado, embalagem aberta', gen_random_uuid(), 'exemplo', 'AMASSADA',
                        22.5, 60, 40, 45, 'exemplo', v_aberto + INTERVAL '25 minutes');
                INSERT INTO devanning_photos (session_id, kind, unit_id, image_jpeg, taken_by, taken_at)
                VALUES (v_sessao, 'AVARIA', v_un.id, v_foto, 'exemplo', v_aberto + INTERVAL '25 minutes');
                INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by)
                SELECT v_un.id, 'BLOQ_AVARIA', container_no, 'Avaria na desova: Canto amassado, embalagem aberta', 'exemplo' FROM devanning_sessions WHERE id = v_sessao;
            END IF;
            -- Finalizado com lote pendente: carga não identificada, aguardando o despachante.
            IF b.ordem = 1 AND c.etapa = 6 AND b.total > 1 THEN
                INSERT INTO devanning_requests (session_id, lot_id, unit_id, kind, notes, requested_by, requested_at)
                VALUES (v_sessao, v_lote, v_un.id, 'DESPACHANTE', 'Marca da caixa não confere com o BL', 'exemplo', v_aberto + INTERVAL '30 minutes');
                INSERT INTO devanning_photos (session_id, lot_id, kind, unit_id, image_jpeg, taken_by, taken_at)
                VALUES (v_sessao, v_lote, 'IDENTIFICACAO', v_un.id, v_foto, 'exemplo', v_aberto + INTERVAL '30 minutes');
            END IF;
            -- Finalizado com falta: um volume não veio e a etiqueta dele saiu de uso.
            IF b.ordem = 2 AND c.etapa = 6 THEN
                UPDATE inventory_units SET status = 'CANCELADA', aguarda_conferencia = TRUE, embalagem = NULL, conferida_por = NULL, conferida_em = NULL WHERE id = v_un.id;
                INSERT INTO devanning_scans (session_id, lot_id, unit_id, lpn, divergence_type, qty_counted, notes, idempotency_key, scanned_by, scanned_at)
                VALUES (v_sessao, v_lote, v_un.id, v_un.lpn, 'FALTA', v_un.volumes, 'Volume não veio no contêiner', gen_random_uuid(), 'exemplo', v_aberto + INTERVAL '40 minutes');
            END IF;
        END LOOP;

        IF c.etapa >= 1 THEN
            UPDATE devanning_sessions
            SET customs_check_type = CASE WHEN jsonb_array_length(c.bls::JSONB) = 1 THEN 'DIRETO' ELSE 'CONSOLIDADO' END,
                customs_check_reference = 'Consulta fictícia ' || v_codigo, customs_checked_by = 'exemplo', customs_checked_at = LEAST(NOW(), v_aberto) - INTERVAL '2 hours'
            WHERE id = v_sessao;
        END IF;
        IF c.etapa >= 3 THEN
            UPDATE devanning_sessions
            SET seal_found = CASE WHEN c.etapa = 3 THEN 'LO9999' ELSE seal_number END, seal_customs_found = seal_customs_declared,
                seal_condition = CASE WHEN c.etapa = 3 THEN 'DIVERGENTE' ELSE 'INTEGRO' END,
                status = CASE WHEN c.etapa = 3 THEN 'DIVERGENCIA' ELSE 'EM_ANDAMENTO' END::devanning_status
            WHERE id = v_sessao;
            INSERT INTO seal_events (seal_number, session_id, event_type, actor_user, occurred_at)
            SELECT seal_found, id, 'VERIFICADO', 'exemplo', v_aberto - INTERVAL '10 minutes' FROM devanning_sessions WHERE id = v_sessao;
            INSERT INTO devanning_photos (session_id, kind, image_jpeg, taken_by, taken_at) VALUES (v_sessao, 'LACRE', v_foto, 'exemplo', v_aberto - INTERVAL '10 minutes');
        END IF;
        IF c.etapa >= 4 THEN
            UPDATE devanning_sessions SET seal_broken_at = v_aberto, seal_broken_by = 'exemplo' WHERE id = v_sessao;
            INSERT INTO seal_events (seal_number, session_id, event_type, actor_user, occurred_at) VALUES ('LO' || v_codigo, v_sessao, 'ROMPIDO', 'exemplo', v_aberto);
            SELECT COALESCE(SUM(volumes), 0) INTO v_fora FROM inventory_units
            WHERE devanning_session_id = v_sessao AND NOT aguarda_conferencia AND conferida_em <= v_aberto + INTERVAL '19 minutes';
            INSERT INTO devanning_photos (session_id, kind, image_jpeg, taken_by, taken_at, stage, volumes_out, notes) VALUES
                (v_sessao, 'DESOVA', v_foto, 'exemplo', v_aberto + INTERVAL '2 minutes', 'CHEIO', 0, NULL),
                (v_sessao, 'DESOVA', v_foto, 'exemplo', v_aberto + INTERVAL '19 minutes', 'PARCIAL', v_fora, 'Primeira fileira');
        END IF;
        IF c.etapa >= 5 THEN
            INSERT INTO devanning_photos (session_id, kind, image_jpeg, taken_by, taken_at, stage, volumes_out)
            SELECT v_sessao, 'DESOVA', v_foto, 'exemplo', v_aberto + INTERVAL '1 hour', 'VAZIO', SUM(volumes)
            FROM inventory_units WHERE devanning_session_id = v_sessao AND NOT aguarda_conferencia AND status <> 'CANCELADA';
        END IF;
        IF c.etapa = 6 THEN
            INSERT INTO devanning_inspections (session_id, point_no, is_ok, inspected_by, inspected_at)
            SELECT v_sessao, p, TRUE, 'exemplo', v_fim - INTERVAL '30 minutes' FROM generate_series(1, 7) p;
            INSERT INTO devanning_photos (session_id, kind, image_jpeg, taken_by, taken_at)
            SELECT v_sessao, 'PONTO_' || p, v_foto, 'exemplo', v_fim - INTERVAL '30 minutes' FROM generate_series(1, 7) p;
            UPDATE devanning_sessions
            SET status = 'CONCLUIDA', closed_at = v_fim, closed_by = 'exemplo',
                close_justification = CASE WHEN jsonb_array_length(c.bls::JSONB) > 1 THEN 'Falta de um volume e lote aguardando despachante' END
            WHERE id = v_sessao;
        END IF;
    END LOOP;

    -- Estoque: três avarias com ficha completa e uma trava de cada órgão, em carga de exemplo que está livre.
    FOR a IN
        SELECT u.id, u.current_slot_id, COALESCE(u.volumes, 1)::INTEGER AS volumes, t.*
        FROM (SELECT id, current_slot_id, volumes, ROW_NUMBER() OVER (ORDER BY (customs_regime <> 'DTA'), random()) AS n FROM inventory_units
              WHERE dados_exemplo AND status = 'DISPONIVEL' AND current_slot_id IS NOT NULL AND active_locks_count = 0) u
        JOIN (VALUES (1, 'BLOQ_DTA', NULL, 'DTA aguardando averbação'), (2, 'BLOQ_RFB', NULL, 'Selecionada para conferência física'),
                     (3, 'BLOQ_MAPA', NULL, 'Inspeção da embalagem de madeira'), (4, 'BLOQ_ANVISA', NULL, 'Aguardando licença'),
                     (5, 'BLOQ_COMERCIAL', NULL, 'Cliente com pendência comercial'), (6, 'BLOQ_AVARIA', 'MOLHADA', 'Base da caixa molhada'),
                     (7, 'BLOQ_AVARIA', 'RASGADA', 'Plástico rasgado na lateral'), (8, 'BLOQ_AVARIA', 'AMASSADA', 'Topo amassado')) AS t(ordem, trava, dano, motivo) ON t.ordem = u.n
    LOOP
        INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by) VALUES (a.id, a.trava::lock_type, 'EX-' || v_remessa, a.motivo, 'exemplo');
        IF a.dano IS NOT NULL THEN
            INSERT INTO unit_damages (unit_id, slot_id, damage_type, qty, notes, weight_kg, length_cm, width_cm, height_cm, photo_jpeg, reported_by)
            VALUES (a.id, a.current_slot_id, a.dano, a.volumes, a.motivo, 48.5, 80, 60, 70, v_foto, 'exemplo');
        END IF;
    END LOOP;

    -- Agendamentos de exemplo vencidos voltam para amanhã; mais cinco são criados, cada um com parte de um lote livre.
    UPDATE load_appointments
    SET scheduled_window_at = scheduled_window_at + make_interval(days => 1 + CEIL(EXTRACT(EPOCH FROM NOW() - scheduled_window_at) / 86400)::INTEGER), updated_at = NOW()
    WHERE status = 'AGENDADO' AND scheduled_window_at < NOW() AND appointment_code ~ '^AGD-(10K|LOTE)-';
    PERFORM pg_advisory_xact_lock(hashtext('agendamento-sequencia'));
    SELECT COALESCE(MAX(substring(appointment_code FROM '^AGD-[0-9]{4}-([0-9]+)$')::INTEGER), 0) INTO v_seq
    FROM load_appointments WHERE appointment_code LIKE 'AGD-' || v_ano || '-%';
    FOR a IN SELECT * FROM (VALUES
        (1, 'AGENDADO', 2, 'EXA1A01', 'Rota Clara Transportes', 'Carreta', 'DOCA-01'),
        (2, 'AGENDADO', 4, 'EXB2B02', 'Via Norte Exemplo', 'Truck', 'DOCA-02'),
        (3, 'AGENDADO', 24, 'EXC3C03', 'Expresso Modelo', 'Bitrem', 'DOCA-03'),
        (4, 'NO_PATIO', 0, 'EXD4D04', 'Carga Leve Exemplo', 'Toco', NULL),
        (5, 'EM_DOCA', 0, 'EXE5E05', 'Rota Clara Transportes', 'Carreta', 'DOCA-05')
    ) AS t(n, situacao, horas, placa, transp, veiculo, doca)
    LOOP
        INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at, arrived_at, called_to_dock_at, transportadora, veiculo)
        VALUES ('AGD-' || v_ano || '-' || lpad((v_seq + a.n)::TEXT, 5, '0'), a.placa, a.doca, a.situacao::appointment_status, NOW() + make_interval(hours => a.horas),
                CASE WHEN a.situacao <> 'AGENDADO' THEN NOW() - INTERVAL '40 minutes' END, CASE WHEN a.situacao = 'EM_DOCA' THEN NOW() - INTERVAL '10 minutes' END,
                a.transp, a.veiculo)
        RETURNING id INTO v_ag;
        WITH livres AS (
            SELECT id, lote_codigo, ROW_NUMBER() OVER (PARTITION BY lote_codigo ORDER BY lpn) AS n FROM inventory_units u
            WHERE dados_exemplo AND status = 'DISPONIVEL' AND current_slot_id IS NOT NULL AND active_locks_count = 0
              AND NOT EXISTS (SELECT 1 FROM appointment_items ai WHERE ai.unit_id = u.id)
        ), lote AS (SELECT lote_codigo FROM livres GROUP BY lote_codigo HAVING COUNT(*) >= 6 ORDER BY random() LIMIT 1
        ), itens AS (
            INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty)
            SELECT v_ag, id, 1, 0 FROM livres WHERE lote_codigo = (SELECT lote_codigo FROM lote) AND n <= 6
            RETURNING unit_id)
        UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE id IN (SELECT unit_id FROM itens);
    END LOOP;

    INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
    VALUES ('cenario', v_remessa::TEXT, 'CENARIO_EXEMPLO_CRIADO', 'exemplo', 'Dados de exemplo', jsonb_build_object('remessa', v_remessa));
    RETURN format('Remessa %s: 10 contêineres, 8 travas (3 avarias) e 5 agendamentos fictícios.', v_remessa);
END;
$$;

-- Só quem administra o banco cria dados de exemplo: nenhum papel público da nuvem executa a função.
REVOKE ALL ON FUNCTION fn_criar_cenario_exemplo() FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION fn_criar_cenario_exemplo() FROM anon, authenticated;
    END IF;
END $$;
