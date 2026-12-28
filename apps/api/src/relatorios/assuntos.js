// O que cada relatório pode mostrar. A pessoa escolhe entre estas colunas; o SQL é sempre escrito aqui, nunca vem da tela.
// Senhas, sessões e fotos ficam de fora de propósito. Todo JOIN é de um para um, para não repetir linha nem inflar soma.
import { CODIGO_CURTO_SQL } from '../coletor/service.js';

const posicao = (s, r) => CODIGO_CURTO_SQL.replaceAll(/\bs\./g, `${s}.`).replaceAll(/\br\./g, `${r}.`);
const texto = (nome, sql) => ({ nome, sql, tipo: 'texto' });
const numero = (nome, sql) => ({ nome, sql: `(${sql})::float8`, tipo: 'numero' });
const quando = (nome, sql) => ({ nome, sql, tipo: 'quando' });
const dia = (nome, sql) => ({ nome, sql, tipo: 'dia' });
const simNao = (nome, sql) => ({ nome, sql, tipo: 'sim' });
// `nomes`: lista de nomes que a tela usa no lugar do código.
const opcao = (nome, sql, nomes) => ({ nome, sql: `(${sql})::text`, tipo: 'opcao', nomes });

const CARGA = {
  etiqueta: texto('Etiqueta', 'u.lpn'), lote: texto('Lote', 'u.lote_codigo'), situacaoCarga: opcao('Situação da etiqueta', 'u.status', 'carga'),
  regime: opcao('Regime', 'u.customs_regime', 'regime'), volumes: numero('Volumes', 'u.volumes'), embalagem: opcao('Embalagem', 'u.embalagem', 'embalagem'),
};
const LOTE = {
  bl: texto('BL', 'l.house_bl'), consignatario: texto('Cliente', 'l.consignee_name'), mercadoria: texto('Mercadoria', 'l.cargo_description'), ncm: texto('NCM', 'l.ncm_code'),
};
const ADUANA = {
  situacaoAduaneira: opcao('Situação aduaneira', 'c.situacao', 'aduana'), documento: opcao('Documento', 'c.documento', 'documento'), numeroDocumento: texto('Número do documento', 'c.numero'),
  canal: opcao('Canal', 'c.canal', 'canal'), zona: opcao('Zona', 'c.zona', 'zona'),
};
const DO_LOTE = 'LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id LEFT JOIN devanning_sessions d ON d.id = l.session_id';

export const ASSUNTOS = {
  estoque: {
    nome: 'Cargas e estoque', linha: 'etiqueta', periodo: 'entrada', padrao: ['etiqueta', 'lote', 'consignatario', 'posicao', 'situacaoCarga', 'volumes'], chave: 'u.id',
    de: `inventory_units u ${DO_LOTE} LEFT JOIN lot_customs c ON c.lote_codigo = u.lote_codigo
         LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id LEFT JOIN warehouse_racks r ON r.id = s.rack_id`,
    colunas: {
      ...CARGA, posicao: texto('Posição', `CASE WHEN s.id IS NOT NULL THEN ${posicao('s', 'r')} END`), area: texto('Área', 's.zone_code'), rua: texto('Rua', 's.street_code'),
      ...LOTE, conteiner: texto('Contêiner', 'd.container_no'), pesoLiquido: numero('Peso líquido (kg)', 'u.net_weight_kg'), ...ADUANA,
      travada: simNao('Com trava', 'u.active_locks_count > 0'), travas: numero('Travas ativas', 'u.active_locks_count'),
      entrada: quando('Data de registro', 'u.created_at'), ultimoMovimento: quando('Último movimento', 'u.last_movement_at'), dias: numero('Dias desde o registro', 'EXTRACT(EPOCH FROM NOW() - u.created_at)::int / 86400'),
      exemplo: simNao('Dado de exemplo', 'u.dados_exemplo'),
    },
  },
  lotes: {
    nome: 'Lotes e situação aduaneira', linha: 'lote', periodo: 'abertura', padrao: ['lote', 'bl', 'consignatario', 'conteiner', 'situacaoAduaneira', 'documento', 'numeroDocumento'], chave: 'l.id',
    de: 'devanning_lots l JOIN devanning_sessions d ON d.id = l.session_id LEFT JOIN lot_customs c ON c.lote_codigo = l.lote_codigo',
    colunas: {
      lote: texto('Lote', 'l.lote_codigo'), ...LOTE, cnpjCliente: texto('CNPJ do cliente', 'l.consignee_tax_id'), ceHouse: texto('CE House', 'l.ce_house'), conteiner: texto('Contêiner', 'd.container_no'),
      regime: opcao('Regime', 'l.customs_regime', 'regime'), dta: texto('DTA', 'l.dta_number'), especie: opcao('Espécie', 'l.especie', 'embalagem'), volumesDeclarados: numero('Volumes declarados', 'l.qty_declared'), pesoBruto: numero('Peso bruto (kg)', 'l.gross_weight_kg'),
      madeira: simNao('Embalagem de madeira', 'l.wood_packaging'), imo: texto('Classe IMO', 'l.imo_class'), ...ADUANA,
      contagem: dia('Contagem desde', 'c.contagem_desde'), entreposto: dia('Entreposto até', 'c.entreposto_ate'), abertura: quando('Data de registro', 'd.opened_at'),
    },
  },
  desovas: {
    nome: 'Desovas', linha: 'contêiner', periodo: 'abertura', padrao: ['conteiner', 'situacao', 'doca', 'abertura', 'fechamento', 'lotes', 'etiquetas'], chave: 'd.id',
    de: 'devanning_sessions d',
    colunas: {
      conteiner: texto('Contêiner', 'd.container_no'), tipoConteiner: texto('Tipo de contêiner', 'd.container_type'), situacao: opcao('Situação', 'd.status', 'desova'), regime: opcao('Regime', 'd.customs_regime', 'regime'), doca: texto('Doca', 'd.dock_code'),
      masterBl: texto('BL Master', 'd.master_bl'), ceMaster: texto('CE Master', 'd.ce_master'), dta: texto('DTA', 'd.dta_number'), armador: texto('Armador', 'd.carrier_name'), navio: texto('Navio', 'd.vessel_name'), viagem: texto('Viagem', 'd.voyage'), porto: texto('Porto de origem', 'd.origin_port'),
      lacre: opcao('Conferência do lacre', 'd.seal_condition', 'lacre'), pesoBruto: numero('Peso bruto (kg)', 'd.gross_weight_kg'),
      lotes: numero('Lotes', 'SELECT COUNT(*) FROM devanning_lots x WHERE x.session_id = d.id'), etiquetas: numero('Etiquetas', "SELECT COUNT(*) FROM inventory_units x WHERE x.devanning_session_id = d.id AND x.status <> 'CANCELADA'"),
      programada: quando('Programada para', 'd.scheduled_at'), abertura: quando('Data de registro', 'd.opened_at'), fechamento: quando('Fechada em', 'd.closed_at'), abertaPor: texto('Registrada por', 'd.opened_by'), fechadaPor: texto('Fechada por', 'd.closed_by'),
    },
  },
  ocorrencias: {
    nome: 'Avarias e divergências', linha: 'ocorrência', periodo: 'registradaEm', padrao: ['registradaEm', 'tipo', 'tipoAvaria', 'etiqueta', 'lote', 'quantidade', 'onde', 'observacao'], chave: 'o.chave',
    de: `(SELECT 'D' || x.id AS chave, x.unit_id, x.lot_id, x.lpn, x.divergence_type AS tipo, x.damage_type, x.qty_counted AS qtd,
                 x.notes, x.weight_kg, x.scanned_by AS quem, x.scanned_at AS em, 'DESOVA' AS onde FROM devanning_scans x WHERE x.divergence_type <> 'OK' AND NOT x.cancelada
          UNION ALL SELECT 'A' || x.id, x.unit_id, NULL, NULL, 'AVARIA', x.damage_type, x.qty, x.notes, x.weight_kg, x.reported_by, x.reported_at, 'ARMAZEM' FROM unit_damages x) o
         LEFT JOIN inventory_units u ON u.id = o.unit_id LEFT JOIN devanning_lots l ON l.id = COALESCE(o.lot_id, u.devanning_lot_id) LEFT JOIN devanning_sessions d ON d.id = l.session_id`,
    colunas: {
      registradaEm: quando('Registrada em', 'o.em'), tipo: opcao('Ocorrência', 'o.tipo', 'ocorrencia'), tipoAvaria: opcao('Tipo de avaria', 'o.damage_type', 'avaria'), onde: opcao('Identificada', 'o.onde', 'onde'),
      etiqueta: texto('Etiqueta', 'COALESCE(u.lpn, o.lpn)'), lote: texto('Lote', 'COALESCE(u.lote_codigo, l.lote_codigo)'), quantidade: numero('Volumes na ocorrência', 'o.qtd'), pesoAvaria: numero('Peso avariado (kg)', 'o.weight_kg'),
      observacao: texto('Observação', 'o.notes'), bl: LOTE.bl, consignatario: LOTE.consignatario, conteiner: texto('Contêiner', 'd.container_no'), quem: texto('Registrada por', 'o.quem'),
    },
  },
  // O que o conferente marcou em Separar > Não achei. A carga conta como encontrada quando alguém registra um movimento dela depois disso.
  naoEncontradas: {
    nome: 'Cargas não encontradas', linha: 'registro', periodo: 'quando', padrao: ['quando', 'etiqueta', 'lote', 'posicao', 'motivo', 'placa', 'quem', 'encontrada', 'encontradaEm', 'encontradaPara'], chave: 'a.id',
    de: `(SELECT x.id, x.entity_id AS lpn, x.occurred_at, x.details, x.actor_name, x.actor_user FROM audit_logs x WHERE x.entity = 'inventory_units' AND x.action = 'CARGA_NAO_ENCONTRADA') a
         JOIN inventory_units u ON u.lpn = a.lpn ${DO_LOTE}
         LEFT JOIN LATERAL (SELECT y.occurred_at, y.to_slot_id, y.actor_user FROM unit_movements y WHERE y.unit_id = u.id AND y.occurred_at > a.occurred_at ORDER BY y.occurred_at LIMIT 1) m ON TRUE
         LEFT JOIN warehouse_slots s ON s.id = m.to_slot_id LEFT JOIN warehouse_racks r ON r.id = s.rack_id`,
    colunas: {
      quando: quando('Data e hora', 'a.occurred_at'), ...CARGA, posicao: texto('Posição onde deveria estar', "a.details->>'posicao'"), motivo: opcao('O que aconteceu', "a.details->>'motivo'", 'naoAchei'),
      agendamento: texto('Agendamento', "a.details->>'agendamento'"), placa: texto('Placa', "a.details->>'placa'"), quem: texto('Quem procurou', 'COALESCE(a.actor_name, a.actor_user)'),
      encontrada: simNao('Encontrada', 'm.occurred_at IS NOT NULL'), encontradaEm: quando('Encontrada em', 'm.occurred_at'), encontradaPara: texto('Movida para', `CASE WHEN s.id IS NOT NULL THEN ${posicao('s', 'r')} END`), encontradaPor: texto('Movida por', 'm.actor_user'),
      horas: numero('Horas até encontrar', 'ROUND(EXTRACT(EPOCH FROM m.occurred_at - a.occurred_at)::numeric / 3600, 1)'),
      bl: LOTE.bl, consignatario: LOTE.consignatario, conteiner: texto('Contêiner', 'd.container_no'),
    },
  },
  travas: {
    nome: 'Travas', linha: 'trava', periodo: 'aplicadaEm', padrao: ['etiqueta', 'lote', 'tipo', 'ativa', 'motivo', 'aplicadaPor', 'aplicadaEm'], chave: 'k.id',
    de: `unit_locks k JOIN inventory_units u ON u.id = k.unit_id ${DO_LOTE}`,
    colunas: {
      tipo: opcao('Trava', 'k.lock_type', 'trava'), ativa: simNao('Ativa', 'k.is_active'), motivo: texto('Motivo', 'k.reason'), referencia: texto('Referência', 'k.reference_code'),
      ...CARGA, bl: LOTE.bl, consignatario: LOTE.consignatario, conteiner: texto('Contêiner', 'd.container_no'),
      aplicadaPor: texto('Aplicada por', 'k.applied_by'), aplicadaEm: quando('Aplicada em', 'k.applied_at'), baixadaPor: texto('Baixada por', 'k.released_by'), baixadaEm: quando('Baixada em', 'k.released_at'), motivoBaixa: texto('Motivo da baixa', 'k.unlock_reason'),
      diasTravada: numero('Dias travada', 'EXTRACT(EPOCH FROM COALESCE(k.released_at, NOW()) - k.applied_at)::int / 86400'),
    },
  },
  carregamentos: {
    nome: 'Carregamentos', linha: 'carregamento', periodo: 'agendado', padrao: ['agendamento', 'situacao', 'placa', 'transportadora', 'doca', 'agendado', 'etiquetas', 'volumes'], chave: 'a.id',
    de: 'load_appointments a',
    colunas: {
      agendamento: texto('Agendamento', 'a.appointment_code'), situacao: opcao('Situação', 'a.status', 'agendamento'), placa: texto('Placa', 'a.plate'), transportadora: texto('Transportadora', 'a.transportadora'), veiculo: texto('Veículo', 'a.veiculo'), doca: texto('Doca', 'a.dock_code'),
      lotes: numero('Lotes', 'SELECT COUNT(DISTINCT x.lote_codigo) FROM appointment_items i JOIN inventory_units x ON x.id = i.unit_id WHERE i.appointment_id = a.id'),
      etiquetas: numero('Etiquetas', 'SELECT COUNT(*) FROM appointment_items i WHERE i.appointment_id = a.id'),
      volumes: numero('Volumes', 'SELECT COALESCE(SUM(x.volumes), 0) FROM appointment_items i JOIN inventory_units x ON x.id = i.unit_id WHERE i.appointment_id = a.id'),
      agendado: quando('Agendado para', 'a.scheduled_window_at'), chegada: quando('Chegada', 'a.arrived_at'), chamada: quando('Liberado em', 'a.called_to_dock_at'), inicio: quando('Início do carregamento', 'a.loading_started_at'), fim: quando('Fim do carregamento', 'a.loading_finished_at'),
      minutos: numero('Minutos carregando', 'ROUND(EXTRACT(EPOCH FROM a.loading_finished_at - a.loading_started_at) / 60)'), iniciadoPor: texto('Iniciado por', 'a.loading_started_by'),
    },
  },
  itens: {
    nome: 'Cargas dos carregamentos', linha: 'etiqueta', periodo: 'agendado', padrao: ['agendamento', 'placa', 'etiqueta', 'lote', 'consignatario', 'volumes', 'coletadaEm'], chave: 'i.id',
    de: `appointment_items i JOIN load_appointments a ON a.id = i.appointment_id JOIN inventory_units u ON u.id = i.unit_id ${DO_LOTE}`,
    colunas: {
      agendamento: texto('Agendamento', 'a.appointment_code'), situacao: opcao('Situação do carregamento', 'a.status', 'agendamento'), placa: texto('Placa', 'a.plate'), transportadora: texto('Transportadora', 'a.transportadora'), doca: texto('Doca', 'a.dock_code'),
      ...CARGA, ...LOTE, conteiner: texto('Contêiner', 'd.container_no'), agendado: quando('Agendado para', 'a.scheduled_window_at'), coletada: simNao('Coletada', 'i.picked_qty > 0'), coletadaPor: texto('Coletada por', 'i.picked_by'), coletadaEm: quando('Coletada em', 'i.picked_at'),
    },
  },
  movimentos: {
    nome: 'Movimentos no armazém', linha: 'movimento', periodo: 'quando', exigePeriodo: true, padrao: ['quando', 'tipo', 'etiqueta', 'lote', 'origem', 'destino', 'quem'], chave: 'm.id',
    de: `unit_movements m JOIN inventory_units u ON u.id = m.unit_id ${DO_LOTE} LEFT JOIN warehouse_slots so ON so.id = m.from_slot_id LEFT JOIN warehouse_racks ro ON ro.id = so.rack_id
         LEFT JOIN warehouse_slots sd ON sd.id = m.to_slot_id LEFT JOIN warehouse_racks rd ON rd.id = sd.rack_id`,
    colunas: {
      quando: quando('Data e hora', 'm.occurred_at'), tipo: opcao('Movimento', 'm.movement_type', 'movimento'), origem: texto('De', `CASE WHEN so.id IS NOT NULL THEN ${posicao('so', 'ro')} END`), destino: texto('Para', `CASE WHEN sd.id IS NOT NULL THEN ${posicao('sd', 'rd')} END`),
      ...CARGA, bl: LOTE.bl, consignatario: LOTE.consignatario, quem: texto('Feito por', 'm.actor_user'), aparelho: texto('Aparelho', 'm.device_id'),
    },
  },
  acoes: {
    nome: 'Ações das pessoas', linha: 'ação', periodo: 'quando', exigePeriodo: true, padrao: ['quando', 'nome', 'acao', 'item', 'detalhe'], chave: 'a.id',
    de: `audit_logs a LEFT JOIN inventory_units u ON u.id = CASE WHEN a.entity = 'unit_locks' THEN (a.details->>'unit_id')::uuid END
         LEFT JOIN app_users p ON a.entity = 'app_users' AND p.id::text = a.entity_id`,
    colunas: {
      quando: quando('Data e hora', 'a.occurred_at'), nome: texto('Pessoa', "COALESCE(a.actor_name, a.actor_user, 'Sistema')"), login: texto('Login', 'a.actor_user'), acao: opcao('Ação', 'a.action', 'acao'),
      item: texto('Item', "CASE a.entity WHEN 'unit_locks' THEN u.lpn WHEN 'app_users' THEN COALESCE(p.login, a.entity_id) WHEN 'collector_operations' THEN NULL ELSE COALESCE(a.details->>'lpn', a.entity_id) END"),
      detalhe: texto('Detalhe', "SELECT LEFT(string_agg(x.key || ': ' || x.value, ', '), 300) FROM jsonb_each_text(CASE WHEN jsonb_typeof(a.details) = 'object' THEN a.details ELSE '{}' END) x WHERE x.value <> '' AND x.key NOT LIKE '%\\_id'"),
      aparelho: texto('Aparelho', 'a.device_id'),
    },
  },
};
// Subconsulta precisa de parênteses para caber em qualquer lugar da consulta.
for (const a of Object.values(ASSUNTOS)) for (const c of Object.values(a.colunas)) c.sql = `(${c.sql})`;
