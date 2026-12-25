# LuRo WMS (armazém alfandegado 3PL): Especificação v3.1

Evolução da especificação inicial (v1). Inclui as correções de integridade, a modelagem dinâmica de prateleiras (ruas, racks, níveis e posições), o painel desktop com mapa 2D e 3D, e o coletor PWA para Zebra.

Versão 3.1: integra o fluxo aduaneiro completo (anexo A, `docs/fluxo-wms-alfandegado.md`) à especificação. Entram a fronteira com o YARD por 6 eventos (seção 3.4), a vistoria de 7 pontos, a câmera RFB por doca, a retificação `tipoOperacao = R`, a Outbox para a API-Recintos e os estados propostos (seção 7.3). Pontos que dependem de decisão ficam marcados como `[DECISÃO]` e listados na seção 16 (itens 16 a 20). A integração aduaneira deixa de estar fora de escopo.
Versão 3.0: seção 9.2 com busca unificada por LPN, endereço ou lote, filtro por agendamento, metas para 10.000 posições e operação com empilhadeiras; nova decisão em aberto sobre equipamentos (item 15).

Versão 2.9: nome do sistema definido como LuRo WMS, com logo na pasta `branding/` (verificação de marca pendente).

Versão 2.8: inclui a seção 18 (design visual, paleta e responsividade) e a autoria.

Versão 2.7: os logs de acesso (com IP e dispositivo) voltam a 6 meses, pela regra da necessidade (art. 6, III, da LGPD). As demais categorias da seção 12.4 permanecem em 5 anos.

Versão 2.6: todas as categorias de retenção passam a 5 anos, por decisão da empresa (seção 12.4). Backups seguem o mesmo prazo.

Versão 2.5: prazos conferidos nas fontes oficiais (Regulamento Aduaneiro, CLT e CF, Resolução CD/ANPD nº 15/2024); comunicação de incidente com prazos de 3 e 20 dias úteis.

Versão 2.4: retenção e base legal ajustadas para sistema interno (sem o Marco Civil, que vale para aplicações abertas ao público), com pseudonimização na operação e prazos marcados para confirmação.

Versão 2.3: o lote tem só quantidade, sem medidas, e o volume vem das unidades; a TV tem duas formas de acesso, escolhidas por dispositivo; retenção de dados conforme a LGPD (seção 12.4).

Versão 2.2: lote passa a ter quantidade e volume; o painel TV mostra veículos, lotes e volume do dia; a função TV passa a ser GESTOR; a senha expira a cada 90 dias, com recuperação por pergunta secreta e número de registro, e reset pelo gestor com registro em log (LGPD).

Versão 2.1: o modo TV passa a mostrar somente indicadores de carregamento do dia (sem mapa); o login passa a ser por usuário e senha, com nome e função do colaborador; o acesso por crachá RFID sai do escopo.

Autores: Ronaldo e Lucas. Nome do sistema: **LuRo WMS**. Marca pendente de verificação no INPI (classes 9, 42 e 39) antes de uso público. Logo: `branding/luro_wms_logo.svg`.

Status: **rascunho para validação com a operação.** Itens marcados com **[DECISÃO]** dependem de regra de negócio e precisam de confirmação antes de implementar.

---

## 0. Índice

1. Escopo e objetivos
2. Arquitetura geral
3. Modelo de armazém (ruas, racks, níveis, posições)
4. Correções da v1 (integridade)
5. Banco de dados (DDL e alterações)
6. Regras de negócio
7. Máquinas de estado
8. API (REST e WebSocket)
9. Painel desktop (mapa 2D, 3D, docas, desova, bloqueios)
10. Coletor PWA (Zebra)
11. Operação offline e sincronização
12. Segurança e RBAC
13. Qualidade, testes e metas
14. Estrutura do repositório
15. Roadmap por sprint
16. Decisões em aberto
17. Referências
18. Design visual, paleta e responsividade

---

## 1. Escopo e objetivos

Sistema de WMS para armazém alfandegado operado em modelo 3PL, com:

- **Armazenagem em prateleiras e racks** organizados em zonas e ruas, com layout definido por dados (não fixo no código).
- **Coletor Android (Zebra)** com bipagem 3-way (`Endereço` + `LPN` + `Doca`), operação offline e idempotência.
- **Painel desktop** com mapa interativo 2D (padrão) e 3D (opcional), filas de docas e indicadores em tempo real.
- **Painel TV** somente leitura, com os indicadores de carregamento do dia (seção 9.5).
- **Login por usuário e senha**, com nome e função de cada colaborador (seção 12.1).
- **Desova** de contêiner com lacre, regime aduaneiro e divergências (sobra, falta, avaria).
- **Bloqueios múltiplos simultâneos** por unidade (DTA, RFB, MAPA, ANVISA, avaria, lacre, comercial).
- **Trilha de auditoria** imutável para a aplicação.

Fora de escopo nesta versão: faturamento completo (apenas os dados base), roteirização de empilhadeiras. A integração aduaneira (YARD e API-Recintos) entra nesta versão como requisito (seção 3.4), com os pontos em aberto na seção 16.

---

## 2. Arquitetura geral

```
┌──────────────────┐      ┌──────────────────────┐      ┌────────────────────┐
│ Coletor (PWA)    │      │ Painel desktop e TV  │      │ Integrações        │
│ Zebra TC-series  │      │ mapa 2D + 3D, docas  │      │ manifesto, EDI,    │
│ IndexedDB + SW   │      │ React + SVG/Canvas   │      │ sistemas aduaneiros│
└───────┬──────────┘      └──────────┬───────────┘      └─────────┬──────────┘
        │ REST (idempotente)        │ REST + WebSocket           │
        └──────────────┬────────────┴──────────────┬─────────────┘
                       ▼                           ▼
              ┌──────────────────────────────────────────┐
              │ API (Node/TS ou FastAPI)                 │
              │ RBAC · validação · WebSocket gateway     │
              └───────────────────┬──────────────────────┘
                                  ▼
              ┌──────────────────────────────────────────┐
              │ PostgreSQL                               │
              │ tabelas · funções 3-way/fechamento       │
              │ v_warehouse_map_slots · v_rack_layout    │
              │ audit_logs (imutável) · outbox_events    │
              └──────────────────────────────────────────┘
```

Princípios:

- **Regra crítica fica no banco** (funções PL/pgSQL com `FOR UPDATE`), para que coletor, painel e integrações não possam contornar as validações.
- **O painel nunca recalcula ocupação no front-end.** Ele lê a view e recebe apenas deltas pelo WebSocket.
- **Toda mutação gera evento** gravado na mesma transação (`outbox_events`), e um worker publica no WebSocket.

Opção de stack a validar (seção 16): PostgreSQL gerenciado (Supabase ou similar) com API própria, ou tudo na mesma camada de API.

---

## 3. Modelo de armazém

### 3.1 Hierarquia

```
Cliente (tenant 3PL)
 └─ Zona (ex.: ALFANDEGADO_A, NAO_ALFANDEGADO, DOCAS, DESOVA)
     └─ Rua (corredor)
         └─ Rack / prateleira (estrutura com N níveis e M posições por nível)
             └─ Posição (slot): endereço único, ex.: A-R03-N04-P02
```

Cada posição tem um **endereço único** (`slot_code`) usado em etiquetas e na bipagem. Padrão sugerido: `ZONA-RUA-RACK-Nxx-Pxx`, por exemplo `A-R03-E12-N04-P02`.

- **Zona:** agrupa ruas e define regras (se é alfandegada, se é doca, se é área de desova).
- **Rua:** eixo físico com posição (x, y) e rotação no mapa.
- **Rack:** estrutura parametrizada (níveis, posições por nível, largura, profundidade, altura, capacidade). É a unidade que o usuário desenha no layout.
- **Posição:** gerada automaticamente a partir do rack. Recebe a unidade (LPN).

### 3.2 Layout dinâmico

O layout é **dado**, não código. O operador cria e altera o armazém no painel:

1. Cria a zona e a rua.
2. Adiciona um rack informando níveis, posições por nível, dimensões e capacidade. O sistema gera as posições (`fn_generate_rack_positions`).
3. Posiciona o rack no mapa 2D (arrastar com snap de grade, por exemplo 0,5 m) ou informa x/y.
4. Publica uma **versão do layout**, gravada na auditoria.

Regras do layout:

- Não é possível **remover ou regenerar** um rack que tenha unidades ou travas ativas.
- Não é possível sobrepor racks (validação de retângulo na função de gravação).
- Alterar o número de níveis ou posições exige que o rack esteja vazio, ou gera apenas novas posições (sem apagar as existentes).

### 3.3 Ajuste para a operação com prateleiras

- Prateleiras são modeladas com **níveis** (N01 a Nxx) e **posições** (P01 a Pxx). Cada posição tem `capacity_kg`, `width_m`, `depth_m`, `height_m`.
- Posição pode ser **bloqueada de forma permanente** (manutenção, rack danificado) sem usar a trava de unidade. Usar `is_active = false` na posição.
- Um rack pode ter **posições alfandegadas e não alfandegadas** apenas se a zona for diferente. A alfandegagem é atributo da **zona**, não da posição (ver regra R-03).

---

### 3.4 Integração aduaneira e fronteira com o YARD

O WMS não gerencia portaria, balança rodoviária nem pilha de contêineres no pátio. A troca com o YARD acontece somente por 6 eventos:

| # | Direção | Evento | Papel no ciclo |
|---|---------|--------|----------------|
| 1 | YARD → WMS | `unidade_liberada_doca` | Contêiner cheio ou caminhão DTA de entrada encostado na doca. |
| 2 | WMS → YARD | `unidade_desovada_vazia` | Contêiner mudou de cheio para vazio após a vistoria de 7 pontos, ou caminhão DTA descarregado. |
| 3 | YARD → WMS | `veiculo_chegou_terminal` | Veículo agendado fez check-in na portaria (`NO_TERMINAL`). |
| 4 | WMS → YARD | `veiculo_liberado_gate_out` | Carregamento 100% na doca, NF-e e lacre DTA validados, carregamento-lotes enfileirado. |
| 5 | YARD → WMS | `veiculo_gateout_rejeitado` | Exceção: balança ou portaria acusou divergência ou bloqueio. O caminhão volta à doca. |
| 6 | YARD → WMS | `veiculo_gateout_confirmado` | Caminhão cruzou a cancela. Baixa definitiva do estoque ativo para o histórico imutável. |

Regras de integração (todas gravadas na mesma transação quando o WMS for a origem):

- **Câmera RFB por doca:** o coletor bloqueia o início da desova se a câmera vinculada à doca estiver offline. `[DECISÃO]` item 17.
- **Anti-mistura:** 1 LPN = 1 lote = 1 BL. Nunca dois BLs ou dois lotes na mesma etiqueta.
- **Vistoria de 7 pontos:** contêiner só muda de cheio para vazio após 100% dos BLs desovados e registro fotográfico dos 7 pontos. Caminhão DTA exige foto da carroceria vazia.
- **Bloqueios em duas etapas:** o agendamento só é criado sem bloqueio aduaneiro ou financeiro, e a cada LPN bipada no carregamento a regra é validada de novo (hard-stop com putaway reverso).
- **Lacre:** obrigatório somente em saída sob regime DTA. Saídas por DI/DUIMP não exigem lacre RFB. `[DECISÃO]` item 16.
- **Carregamento 100%:** o coletor não encerra enquanto a quantidade bipada for menor que a prevista.
- **API-Recintos:** transmissão assíncrona por fila persistente (Outbox), com contingência offline e sincronismo NTP. Proibido DELETE: correções só com `tipoOperacao = "R"` (retificação). A baixa do estoque ativo só acontece após `veiculo_gateout_confirmado`.
- **Retenção do histórico:** o registro baixado fica no histórico imutável por no mínimo 5 anos (seção 12.4).
- **Relógio de abandono:** 60, 75, 85 e 90 dias por unidade, com alerta ao gestor. Prazos a validar pelo jurídico. `[DECISÃO]` item 18.

O detalhamento etapa a etapa (recebimento, desova, armazenagem, agendamento, separação, carregamento e gate-out) está no anexo A.

---

## 4. Correções da v1 (integridade)

| # | Problema na v1 | Correção nesta versão |
|---|---|---|
| C1 | `fn_sync_unit_locks` altera `status` para `BLOQUEADA` e volta sempre para `DISPONIVEL`. Uma unidade reservada ou em desova perde o estado ao ser travada e liberada. | Bloqueio vira **contador/flag** (`active_locks_count`). `status` fica só com o fluxo operacional. `BLOQUEADA` sai do enum. |
| C2 | Idempotência verificada antes dos locks. Chamadas simultâneas com a mesma key podem retornar DENY em vez do ALLOW gravado. | Ordem fixa: locks (`appointment` → `unit`) → checagem de idempotência → validações → gravação com `ON CONFLICT`. |
| C3 | DENY gravado com a key fica para sempre. Correção posterior com a mesma key devolve o erro antigo. | DENY é gravado com a key, e o **cliente gera nova key a cada nova tentativa** após correção. Documentado na API. |
| C4 | `fn_validate_3way_scan` não checa o status da unidade (aceitaria `DESOVA_PENDENTE` ou `EM_DESOVA` com slot). | Nova checagem `UNIDADE_STATUS_INVALIDO`: só aceita `DISPONIVEL`, `RESERVADA_CARGA` ou `EM_SEPARACAO`. |
| C5 | Baixa de trava via `DELETE`, incompatível com soft delete e auditoria. | `POST /api/v1/locks/{id}/release` com `unlock_reason` obrigatório. |
| C6 | `fn_close_appointment` tem defaults para ator (`coord.operacoes`). | Parâmetros de ator sem default. Obrigatórios. |
| C7 | Check-in usa `{id}` e close usa `{code}`. | Padronizado em `{id}` com aceitação de código como parâmetro de busca. |
| C8 | `slot_type` sem restrição (`DOCK` exigido pela função, `RACK` como default). | Enum/CHECK: `RACK`, `DOCK`, `DESOVA`, `BLOQUEIO`. |
| C9 | Defaults de regime divergentes (`DTA` na desova, `NACIONAL` na unidade). | Regra R-01 abaixo define o regime herdado da sessão de desova. |
| C10 | Auditoria "imutável" só por grant. | Trigger `BEFORE UPDATE OR DELETE` que lança exceção, mais auditoria genérica de `unit_locks` e de mudanças de status. |
| C11 | Migrações 001 a 004 não são reexecutáveis. | Migrações versionadas (ver seção 14). |
| C12 | `DUPLICATE` no enum `scan_outcome` nunca é usado. | Remover ou usar explicitamente na resposta de replay. |

---

## 5. Banco de dados

### 5.1 Ordem de execução

```
db/migrations/
  V001__core_enums.sql
  V002__clients_devices_users.sql
  V003__layout_zones_streets_racks.sql
  V004__inventory_units_appointments.sql
  V005__locks_flag_refactor.sql
  V006__devanning_seal_movements.sql
  V007__audit_outbox.sql
  V008__views_map_layout.sql
  V009__fn_validate_3way.sql
  V010__fn_close_appointment.sql
  V011__fn_generate_rack_positions.sql
  V012__indexes_constraints.sql
db/seed/seed_dev.sql        -- dados fictícios, nunca dados reais
db/tests/                   -- pgTAP
```

### 5.2 Enums (V001)

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE appointment_status AS ENUM (
    'AGENDADO', 'NO_PATIO', 'EM_DOCA', 'CARREGANDO',
    'CONFERIDO', 'FINALIZADO', 'RETIDO_BLOQUEIO', 'NO_SHOW', 'CANCELADO'
);

CREATE TYPE devanning_status AS ENUM (
    'ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA', 'CONCLUIDA', 'CANCELADA'
);

CREATE TYPE customs_regime AS ENUM (
    'NACIONAL', 'DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO'
);

-- Sem BLOQUEADA: bloqueio é flag (active_locks_count), não status.
CREATE TYPE unit_status AS ENUM (
    'DESOVA_PENDENTE', 'EM_DESOVA', 'DISPONIVEL',
    'RESERVADA_CARGA', 'EM_SEPARACAO', 'CARREGADA', 'EXPEDIDA'
);

CREATE TYPE lock_type AS ENUM (
    'BLOQ_DTA', 'BLOQ_RFB', 'BLOQ_MAPA', 'BLOQ_ANVISA',
    'BLOQ_AVARIA', 'BLOQ_LACRE', 'BLOQ_COMERCIAL'
);

CREATE TYPE scan_outcome AS ENUM ('ALLOW', 'DENY');   -- DUPLICATE removido (C12)

CREATE TYPE slot_type AS ENUM ('RACK', 'DOCK', 'DESOVA', 'BLOQUEIO');  -- C8

CREATE TYPE zone_type AS ENUM ('ARMAZENAGEM', 'DOCA', 'DESOVA', 'EXPEDICAO', 'BLOQUEIO');

CREATE TYPE rack_type AS ENUM ('PRATELEIRA', 'PORTA_PALLET', 'PALETE_SIMPLES', 'PICKING');
```

Observação sobre a migração do enum `unit_status`: como o PostgreSQL não remove valores de enum com facilidade, a V005 cria o tipo novo, migra a coluna (`USING status::text::unit_status_new`) e troca o nome.

### 5.3 Clientes, dispositivos e usuários (V002)

```sql
CREATE TABLE clients (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_code    VARCHAR(20)  NOT NULL UNIQUE,
    name           VARCHAR(120) NOT NULL,
    tax_id         VARCHAR(20),
    is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE devices (
    device_id      VARCHAR(80)  PRIMARY KEY,
    kind           VARCHAR(16)  NOT NULL CHECK (kind IN ('COLETOR', 'DESKTOP', 'TV')),
    label          VARCHAR(80),
    is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
    last_seen_at   TIMESTAMPTZ
);

CREATE TABLE app_users (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    login                VARCHAR(40)  NOT NULL UNIQUE
                         CHECK (login ~ '^[a-z0-9._-]{3,40}$'),
    full_name            VARCHAR(120) NOT NULL,            -- nome do colaborador (exibido no painel e no coletor)
    role                 VARCHAR(24)  NOT NULL             -- função do colaborador
                         CHECK (role IN ('COLETOR','OPERADOR','COORDENADOR','ADMIN','AUDITOR','GESTOR','GESTOR_TV')),
    responsible_user_id  UUID REFERENCES app_users(id),   -- gestor responsável pela conta GESTOR_TV
    password_hash        TEXT         NOT NULL,            -- argon2id ou bcrypt; nunca texto puro
    must_change_password BOOLEAN      NOT NULL DEFAULT TRUE,
    password_changed_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    password_expires_at  TIMESTAMPTZ  NOT NULL,            -- password_changed_at + 90 dias (definido na gravação)
    secret_question      VARCHAR(160),                     -- pergunta escolhida pelo colaborador
    secret_answer_hash   TEXT,                             -- hash da resposta (argon2id)
    registration_hash    TEXT,                             -- hash do número de registro (HMAC com chave do servidor)
    recovery_fail_count  SMALLINT     NOT NULL DEFAULT 0,
    anonymized_at        TIMESTAMPTZ,                      -- preenchido no desligamento (seção 12.3)
    failed_login_count   SMALLINT     NOT NULL DEFAULT 0,
    locked_until         TIMESTAMPTZ,
    last_login_at        TIMESTAMPTZ,
    is_active            BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE app_sessions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID        NOT NULL REFERENCES app_users(id),
    device_id    VARCHAR(80) REFERENCES devices(device_id),
    token_hash   TEXT        NOT NULL UNIQUE,                 -- só o hash do token
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ NOT NULL,
    revoked_at   TIMESTAMPTZ
);
CREATE INDEX idx_sessions_user_active ON app_sessions (user_id) WHERE revoked_at IS NULL;
```

### 5.4 Layout: zonas, ruas, racks e posições (V003)

```sql
CREATE TABLE warehouse_zones (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_code       VARCHAR(24)  NOT NULL UNIQUE,
    name            VARCHAR(80)  NOT NULL,
    zone_type       zone_type    NOT NULL DEFAULT 'ARMAZENAGEM',
    is_bonded       BOOLEAN      NOT NULL DEFAULT FALSE,   -- alfandegado (R-03)
    client_id       UUID REFERENCES clients(id),           -- NULL = área comum
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE warehouse_streets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_id         UUID         NOT NULL REFERENCES warehouse_zones(id),
    street_code     VARCHAR(24)  NOT NULL,
    pos_x           NUMERIC(10,2) NOT NULL DEFAULT 0,
    pos_y           NUMERIC(10,2) NOT NULL DEFAULT 0,
    rotation_deg    NUMERIC(6,2)  NOT NULL DEFAULT 0,
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    UNIQUE (zone_id, street_code)
);

CREATE TABLE warehouse_racks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    street_id           UUID         NOT NULL REFERENCES warehouse_streets(id),
    rack_code           VARCHAR(24)  NOT NULL,
    rack_type           rack_type    NOT NULL DEFAULT 'PRATELEIRA',
    levels_count        SMALLINT     NOT NULL CHECK (levels_count BETWEEN 1 AND 20),
    positions_per_level SMALLINT     NOT NULL CHECK (positions_per_level BETWEEN 1 AND 50),
    pos_x               NUMERIC(10,2) NOT NULL DEFAULT 0,   -- posição no mapa (m)
    pos_y               NUMERIC(10,2) NOT NULL DEFAULT 0,
    rotation_deg        NUMERIC(6,2)  NOT NULL DEFAULT 0,
    width_m             NUMERIC(6,2)  NOT NULL CHECK (width_m > 0),
    depth_m             NUMERIC(6,2)  NOT NULL CHECK (depth_m > 0),
    height_m            NUMERIC(6,2)  NOT NULL CHECK (height_m > 0),
    capacity_kg_pos     NUMERIC(12,2),                       -- capacidade por posição
    is_active           BOOLEAN       NOT NULL DEFAULT TRUE,
    UNIQUE (street_id, rack_code)
);

-- warehouse_slots da v1 passa a ser a tabela de posições
ALTER TABLE warehouse_slots
    ADD COLUMN zone_id      UUID REFERENCES warehouse_zones(id),
    ADD COLUMN rack_id      UUID REFERENCES warehouse_racks(id),
    ADD COLUMN level_no     SMALLINT,
    ADD COLUMN position_no  SMALLINT,
    ADD COLUMN capacity_kg  NUMERIC(12,2),
    ADD CONSTRAINT uq_slot_rack_pos UNIQUE (rack_id, level_no, position_no);

-- Tipo de slot com enum (C8). Em migração, converter a coluna slot_type.
ALTER TABLE warehouse_slots
    ALTER COLUMN slot_type TYPE slot_type USING slot_type::slot_type;
```

Observação: a v1 tinha `warehouse_slots.zone_code` como texto. Na V003 ele é mantido por compatibilidade e preenchido a partir de `zone_id`, até a remoção na V012.

### 5.5 Geração automática de posições (V011)

```sql
CREATE OR REPLACE FUNCTION fn_generate_rack_positions(p_rack_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    r        warehouse_racks%ROWTYPE;
    s        warehouse_streets%ROWTYPE;
    z        warehouse_zones%ROWTYPE;
    v_lvl    INTEGER;
    v_pos    INTEGER;
    v_total  INTEGER := 0;
    v_code   TEXT;
    v_x      NUMERIC(10,2);
    v_z      NUMERIC(10,2);
    v_wstep  NUMERIC;
    v_hstep  NUMERIC;
BEGIN
    SELECT * INTO r FROM warehouse_racks WHERE id = p_rack_id;
    IF r.id IS NULL THEN
        RAISE EXCEPTION 'RACK_NAO_ENCONTRADO';
    END IF;

    SELECT * INTO s FROM warehouse_streets WHERE id = r.street_id;
    SELECT * INTO z FROM warehouse_zones  WHERE id = s.zone_id;

    v_wstep := r.width_m / r.positions_per_level;
    v_hstep := r.height_m / r.levels_count;

    FOR v_lvl IN 1..r.levels_count LOOP
        FOR v_pos IN 1..r.positions_per_level LOOP
            v_code := format('%s-%s-N%s-P%s',
                             s.street_code, r.rack_code,
                             lpad(v_lvl::text, 2, '0'),
                             lpad(v_pos::text, 2, '0'));
            v_x := r.pos_x + (v_pos - 1) * v_wstep;
            v_z := (v_lvl - 1) * v_hstep;

            INSERT INTO warehouse_slots (
                zone_code, street_code, slot_code, slot_type,
                zone_id, rack_id, level_no, position_no,
                pos_x, pos_y, pos_z, capacity_kg, is_active
            ) VALUES (
                z.zone_code, s.street_code, v_code, 'RACK',
                z.id, r.id, v_lvl, v_pos,
                v_x, r.pos_y, v_z, r.capacity_kg_pos, r.is_active
            )
            ON CONFLICT (slot_code) DO NOTHING;

            IF FOUND THEN
                v_total := v_total + 1;
            END IF;
        END LOOP;
    END LOOP;

    RETURN v_total;
END;
$$;
```

Guarda de segurança (complementar, em função separada `fn_guard_rack_edit`): impedir alteração de `levels_count` ou `positions_per_level` quando existir unidade ou trava em alguma posição do rack.

### 5.6 Regra de alfandegagem (V004)

```sql
CREATE OR REPLACE FUNCTION fn_check_bonded_placement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_bonded BOOLEAN;
BEGIN
    IF NEW.current_slot_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT z.is_bonded INTO v_bonded
    FROM warehouse_slots ws
    JOIN warehouse_zones z ON z.id = ws.zone_id
    WHERE ws.id = NEW.current_slot_id;

    IF NEW.customs_regime IN ('DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO')
       AND COALESCE(v_bonded, FALSE) = FALSE THEN
        RAISE EXCEPTION 'REGIME_EXIGE_ZONA_ALFANDEGADA (lpn=%)', NEW.lpn;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_check_bonded_placement
BEFORE INSERT OR UPDATE OF current_slot_id, customs_regime ON inventory_units
FOR EACH ROW EXECUTE FUNCTION fn_check_bonded_placement();
```

Validar com a operação a lista de regimes exigidos (ver R-03 e seção 16).

### 5.7 Unidades e agendamentos (V004)

Alterações sobre a v1:

```sql
ALTER TABLE inventory_units
    ADD COLUMN client_id       UUID REFERENCES clients(id),
    ADD COLUMN net_weight_kg   NUMERIC(12,3),
    ADD COLUMN volume_m3       NUMERIC(10,3),
    ADD COLUMN ncm_code        VARCHAR(10),
    ADD COLUMN bl_number       VARCHAR(40),
    ADD COLUMN uom             VARCHAR(10) NOT NULL DEFAULT 'UN',
    ADD COLUMN last_movement_at TIMESTAMPTZ;

ALTER TABLE devanning_sessions
    ADD COLUMN client_id       UUID REFERENCES clients(id),
    ADD COLUMN dta_expires_at  DATE,                       -- prazo da DTA (alerta)
    ADD COLUMN dta_status      VARCHAR(16) NOT NULL DEFAULT 'PENDENTE'
                               CHECK (dta_status IN ('PENDENTE','AVERBADA','VENCIDA','CANCELADA'));

ALTER TABLE load_appointments
    ADD COLUMN client_id       UUID REFERENCES clients(id),
    ADD COLUMN called_to_dock_at TIMESTAMPTZ;             -- transição NO_PATIO → EM_DOCA (seção 7.2)

ALTER TABLE load_appointments
    ADD COLUMN loading_started_at  TIMESTAMPTZ,           -- primeira bipagem (entrada em CARREGANDO)
    ADD COLUMN loading_finished_at TIMESTAMPTZ;           -- entrada em CONFERIDO ou FINALIZADO
```

#### 5.7.1 Lotes (quantidade e volume por veículo)

Um veículo (agendamento) tem um ou mais lotes. Cada lote tem quantidade e reúne as unidades (LPN) que serão carregadas juntas. O lote não tem medidas: o volume é o das unidades (`inventory_units.volume_m3`), somado pelo painel TV (seção 9.5).

```sql
CREATE TABLE load_lots (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id  UUID          NOT NULL REFERENCES load_appointments(id) ON DELETE CASCADE,
    lot_code        VARCHAR(40)   NOT NULL,
    quantity        NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
    uom             VARCHAR(10)   NOT NULL DEFAULT 'UN',
    status          VARCHAR(20)   NOT NULL DEFAULT 'PENDENTE'
                    CHECK (status IN ('PENDENTE','EM_CARREGAMENTO','CARREGADO','CANCELADO')),
    loaded_at       TIMESTAMPTZ,
    UNIQUE (appointment_id, lot_code)
);

ALTER TABLE appointment_items
    ADD COLUMN lot_id UUID REFERENCES load_lots(id);

CREATE INDEX idx_items_lot ON appointment_items (lot_id);
```

Regra R-11 (seção 6): o lote vira `CARREGADO` quando todos os seus itens estão com `picked_qty >= expected_qty`. A função 3-way faz essa atualização na mesma transação da bipagem.

Regra C9 (R-01): a unidade herda `customs_regime` e `dta_number` da sessão de desova no momento da criação. Não há default divergente.

Observação: `customs_regime` continua em `inventory_units` porque uma mesma sessão pode trazer LPNs de regimes diferentes (decisão em aberto, seção 16).

### 5.8 Bloqueios (V005)

Remover a mudança de `status` do trigger. Ele apenas mantém o contador:

```sql
CREATE OR REPLACE FUNCTION fn_sync_unit_locks()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_unit_id    UUID;
    v_active_cnt INTEGER;
BEGIN
    v_unit_id := COALESCE(NEW.unit_id, OLD.unit_id);

    SELECT COUNT(*) INTO v_active_cnt
    FROM unit_locks
    WHERE unit_id = v_unit_id AND is_active = TRUE;

    UPDATE inventory_units
    SET active_locks_count = v_active_cnt,
        row_version = row_version + 1,
        updated_at = NOW()
    WHERE id = v_unit_id;

    RETURN COALESCE(NEW, OLD);
END;
$$;
```

Índice único de travas: a regra atual `(unit_id, lock_type) WHERE is_active` impede duas travas `BLOQ_DTA` na mesma unidade. Confirmar (seção 16). Se a resposta for "pode", substituir por `(unit_id, lock_type, reference_code) WHERE is_active`.

Tabela de baixa exige evidência para travas de órgãos (regra R-05). Adicionar constraint lógica na função de baixa, não no schema.

### 5.9 Desova, divergências e lacre (V006)

```sql
CREATE TABLE devanning_scans (
    id                BIGSERIAL PRIMARY KEY,
    session_id        UUID         NOT NULL REFERENCES devanning_sessions(id),
    unit_id           UUID REFERENCES inventory_units(id),
    lpn               VARCHAR(64)  NOT NULL,
    divergence_type   VARCHAR(16)  NOT NULL DEFAULT 'OK'
                      CHECK (divergence_type IN ('OK','SOBRA','FALTA','AVARIA')),
    qty_expected      NUMERIC(14,3),
    qty_counted       NUMERIC(14,3),
    notes             TEXT,
    photo_url         TEXT,
    idempotency_key   UUID         NOT NULL UNIQUE,
    scanned_by        VARCHAR(80)  NOT NULL,
    device_id         VARCHAR(80),
    scanned_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE seal_events (
    id              BIGSERIAL PRIMARY KEY,
    seal_number     VARCHAR(40)  NOT NULL,
    session_id      UUID REFERENCES devanning_sessions(id),
    appointment_id  UUID REFERENCES load_appointments(id),
    event_type      VARCHAR(16)  NOT NULL
                    CHECK (event_type IN ('APLICADO','VERIFICADO','ROMPIDO','SUBSTITUIDO')),
    actor_user      VARCHAR(80)  NOT NULL,
    device_id       VARCHAR(80),
    occurred_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (session_id IS NOT NULL OR appointment_id IS NOT NULL)
);

CREATE TABLE unit_movements (
    id              BIGSERIAL PRIMARY KEY,
    unit_id         UUID         NOT NULL REFERENCES inventory_units(id),
    from_slot_id    UUID REFERENCES warehouse_slots(id),
    to_slot_id      UUID REFERENCES warehouse_slots(id),
    movement_type   VARCHAR(24)  NOT NULL
                    CHECK (movement_type IN ('DESOVA_ENDERECAMENTO','PUTAWAY','TRANSFERENCIA',
                                             'PICK','CARGA','AJUSTE')),
    idempotency_key UUID         UNIQUE,
    actor_user      VARCHAR(80)  NOT NULL,
    device_id       VARCHAR(80),
    occurred_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

### 5.10 Auditoria imutável e outbox (V007)

```sql
CREATE OR REPLACE FUNCTION fn_block_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'AUDITORIA_IMUTAVEL';
END;
$$;

CREATE TRIGGER trg_audit_no_update
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION fn_block_audit_mutation();

CREATE TABLE outbox_events (
    id              BIGSERIAL PRIMARY KEY,
    topic           VARCHAR(40)  NOT NULL,     -- UNIT_LOCKED, UNIT_MOVED, DOCK_UPDATED, LOAD_COMPLETED
    payload         JSONB        NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    published_at    TIMESTAMPTZ
);
CREATE INDEX idx_outbox_pending ON outbox_events (id) WHERE published_at IS NULL;
```

Cada registro de auditoria guarda `actor_user` (login) e `actor_name` (nome do colaborador no momento da ação), para que o histórico continue legível mesmo se o cadastro mudar. A coluna `actor_name` é adicionada na V007.

Auditoria genérica de travas e de status de unidade (trigger `AFTER UPDATE` em `unit_locks` e em `inventory_units` quando `status` muda) grava em `audit_logs` com `actor_user` vindo de `current_setting('app.actor_user', true)`, definido pela API no início de cada transação.

### 5.11 Views (V008)

Alterar `v_warehouse_map_slots` para expor `rack_id`, `zone_id`, `level_no`, `position_no`, `capacity_kg` e o percentual de ocupação. Depois, criar a view de racks:

```sql
CREATE OR REPLACE VIEW v_rack_layout AS
SELECT
    r.id            AS rack_id,
    r.rack_code,
    r.rack_type,
    s.street_code,
    z.zone_code,
    z.is_bonded,
    r.pos_x, r.pos_y, r.rotation_deg,
    r.width_m, r.depth_m, r.height_m,
    r.levels_count, r.positions_per_level,
    COUNT(m.slot_id) FILTER (WHERE m.slot_active)                AS positions_total,
    COUNT(m.slot_id) FILTER (WHERE m.is_occupied)                AS positions_occupied,
    COUNT(m.slot_id) FILTER (WHERE m.total_active_locks > 0)     AS positions_blocked
FROM warehouse_racks r
JOIN warehouse_streets s ON s.id = r.street_id
JOIN warehouse_zones   z ON z.id = s.zone_id
LEFT JOIN v_warehouse_map_slots m ON m.rack_id = r.id
GROUP BY r.id, r.rack_code, r.rack_type, s.street_code, z.zone_code, z.is_bonded,
         r.pos_x, r.pos_y, r.rotation_deg, r.width_m, r.depth_m, r.height_m,
         r.levels_count, r.positions_per_level;
```

Para o painel, a view `v_rack_layout` carrega a geometria, e a `v_warehouse_map_slots` carrega o estado de cada posição. O painel faz **uma leitura de cada** e depois só aplica deltas.

Índices recomendados (V012):

```sql
CREATE INDEX idx_slots_zone_street      ON warehouse_slots (zone_id, street_code);
CREATE INDEX idx_slots_rack_level       ON warehouse_slots (rack_id, level_no, position_no);
CREATE INDEX idx_units_client_status    ON inventory_units (client_id, status);
CREATE INDEX idx_units_regime_dta       ON inventory_units (customs_regime, dta_number);
CREATE INDEX idx_movements_unit_time    ON unit_movements (unit_id, occurred_at DESC);
CREATE INDEX idx_scans_session          ON devanning_scans (session_id, scanned_at);
```

---

## 6. Regras de negócio

| ID | Regra | Observação |
|---|---|---|
| R-01 | A unidade herda `customs_regime` e `dta_number` da sessão de desova na criação. | Não há default. |
| R-02 | Unidade com ao menos uma trava ativa não pode ser pega, endereçada ou carregada. | Checada pelo contador (`active_locks_count > 0`). |
| R-03 | Regime alfandegado (`DTA`, `IMPORTACAO`, `ENTREPOSTO`, `TRANSBORDO`) só pode ficar em posição de zona `is_bonded = true`. | **[DECISÃO]** confirmar a lista de regimes. |
| R-04 | Fechamento de agendamento só com 0 itens pendentes e 0 travas ativas nas unidades reservadas. | Regra de ouro da v1, mantida. |
| R-05 | Baixa de `BLOQ_RFB`, `BLOQ_ANVISA` e `BLOQ_MAPA` exige `evidence_url` e perfil `COORDENADOR` ou superior. | **[DECISÃO]** confirmar perfis. |
| R-06 | Lacre aplicado e rompido gera registro em `seal_events`. O fechamento com lacre rompido exige justificativa. | **[DECISÃO]** definir se o rompimento bloqueia o fechamento. |
| R-07 | DTA com `dta_expires_at` vencido gera alerta no painel e bloqueia novos endereçamentos da sessão. | **[DECISÃO]** prazos e tipo de alerta. |
| R-08 | Racks com unidades ou travas não podem ser removidos nem regenerados. | Guarda em `fn_guard_rack_edit`. |
| R-09 | Posição com `is_active = false` não recebe novas unidades, mas as existentes permanecem visíveis com alerta. | Manutenção ou dano. |
| R-10 | Toda mutação grava `audit_logs` e `outbox_events` na mesma transação. | Garante trilha e evento. |
| R-11 | Lote vira `CARREGADO` quando todos os seus itens estão carregados. | Atualizado na função 3-way (seção 5.7.1). |
| R-12 | Reset de senha pelo gestor exige motivo, não pode ser feito sobre a própria conta e gera registro em log. | Seção 12.2. |
| R-13 | Unidade só entra em lote com `volume_m3` informado. | Sem volume, o indicador de m³ do painel TV fica errado. |

---

## 7. Máquinas de estado

### 7.1 Unidade / LPN

```
DESOVA_PENDENTE → EM_DESOVA → DISPONIVEL → RESERVADA_CARGA → EM_SEPARACAO → CARREGADA → EXPEDIDA
```

- Bloqueio **não é estado**. Qualquer estado ativo com `active_locks_count > 0` é tratado como bloqueado pela função de validação e pelo mapa.
- Transições de volta: `RESERVADA_CARGA → DISPONIVEL` (cancelamento de reserva) e `EM_SEPARACAO → RESERVADA_CARGA` (desfazer separação).
- `CARREGADA → EXPEDIDA` só pelo fechamento do agendamento.

### 7.2 Agendamento / janela de doca

```
AGENDADO → NO_PATIO → EM_DOCA → CARREGANDO → CONFERIDO → FINALIZADO
```

- `NO_PATIO → EM_DOCA` ocorre pelo endpoint `POST /appointments/{id}/call-to-dock`. Esse endpoint faltava na v1 e é obrigatório para a função 3-way.
- Desvios: `RETIDO_BLOQUEIO` (fechamento bloqueado, retorna para `CARREGANDO` ou `CONFERIDO` quando a pendência for resolvida), `NO_SHOW` (sem chegada até a tolerância) e `CANCELADO` (por coordenador, com motivo).
- Regra de ouro (R-04) mantida.
- Timestamps: `loading_started_at` é gravado na primeira bipagem que muda o agendamento para `CARREGANDO`. `loading_finished_at` é gravado ao entrar em `CONFERIDO` (ou em `FINALIZADO`, se não passar por `CONFERIDO`). Esses campos alimentam os indicadores de tempo do painel TV (seção 9.5).

### 7.3 Estados propostos pelo fluxo aduaneiro (`[DECISÃO]` item 19)

O anexo A usa estados que não existem nas seções 7.1 e 7.2. Proposta de mapeamento, a confirmar antes de implementar:

| Fluxo aduaneiro (anexo A) | Proposta nesta spec | Observação |
|---|---|---|
| `NO_TERMINAL` (ordem) | `NO_PATIO` do agendamento | O check-in vem do YARD (evento 3). |
| `AGENDADA` / `NAO_SEPARADA` | `AGENDADO` e separação `NAO_SEPARADA / PARCIAL / SEPARADA` | Separação vira atributo do agendamento, não estado novo. |
| `DESOVA_PAUSADA` (unidade) | Atributo `pausa_lacre_provisorio` da sessão de desova | Não é estado da unidade. |
| `CARREGADA_EM_TRANSITO_SAIDA` | `CARREGADA` da unidade, com `FINALIZADO` do agendamento após `veiculo_gateout_confirmado` | Evita um estado a mais. |
| `RETIDO_BLOQUEIO` (fechamento) | Já existe na seção 7.2 | Sem mudança. |

---

## 8. API (REST e WebSocket)

Padrões gerais:

- Prefixo `/api/v1`. Autenticação por usuário e senha, que devolve um token (Bearer) com expiração. Os coletores também enviam `device_id`.
- Erros em **RFC 7807** (`application/problem+json`), com `type`, `title`, `status`, `detail` e um campo `code` com o motivo de negócio (ex.: `LPN_JA_MOVIMENTADA`).
- Listagens paginadas com `limit` e `cursor`.
- Mutações do coletor exigem header `Idempotency-Key` (UUID gerado no dispositivo).

### 8.1 Endpoints

| Domínio | Método e rota | Finalidade |
|---|---|---|
| Autenticação | `POST /auth/login` | Login com usuário e senha; devolve token e nome e função do colaborador |
| Autenticação | `POST /auth/logout` | Revoga a sessão atual |
| Autenticação | `POST /auth/change-password` | Troca de senha (obrigatória no primeiro acesso e a cada 90 dias) |
| Autenticação | `POST /auth/recover` | Recuperação própria por login, número de registro e pergunta secreta |
| Usuários | `GET /users/me` | Dados do colaborador logado (nome e função) |
| Usuários | `POST /users` | Cria colaborador (ADMIN) |
| Usuários | `PATCH /users/{id}` | Altera nome, função ou ativa/desativa (ADMIN) |
| Usuários | `POST /users/{id}/reset-password` | Gera senha temporária com motivo obrigatório e log (ADMIN ou GESTOR, nunca na própria conta) |
| Layout | `GET /layout/zones` | Lista zonas, ruas e racks |
| Layout | `POST /layout/streets` | Cria rua |
| Layout | `POST /layout/racks` | Cria rack e gera posições |
| Layout | `PATCH /layout/racks/{id}` | Altera geometria (guardas R-08) |
| Layout | `POST /layout/racks/{id}/positions/generate` | Regenera posições vazias |
| Layout | `POST /layout/publish` | Publica versão do layout |
| Mapa | `GET /warehouse/map?zone=ALL&client=...` | Estado de todas as posições (leitura inicial) |
| Mapa | `GET /warehouse/racks` | Geometria dos racks (`v_rack_layout`) |
| Mapa | `GET /warehouse/search?lpn=...` | Localiza unidade e devolve posição para destaque |
| Agendamentos | `GET /appointments?date=YYYY-MM-DD&status=...` | Lista janelas, placas, docas e pendências |
| Agendamentos | `POST /appointments/{id}/check-in` | Chegada no pátio |
| Agendamentos | `POST /appointments/{id}/call-to-dock` | `NO_PATIO → EM_DOCA` |
| Agendamentos | `POST /appointments/{id}/close` | Chama `fn_close_appointment` |
| Desova | `POST /devanning/sessions` | Abre sessão (contêiner, lacre, DTA) |
| Desova | `POST /devanning/sessions/{id}/scans` | Registra LPN e divergência (idempotente) |
| Desova | `POST /devanning/sessions/{id}/seal` | Registra evento de lacre |
| Desova | `POST /devanning/sessions/{id}/close` | Conclui desova e gera unidades |
| Coletor | `POST /collector/scans/validate` | Chama `fn_validate_3way_scan` |
| Coletor | `POST /collector/putaway` | Endereçamento de unidade a uma posição |
| Coletor | `POST /collector/transfer` | Transferência entre posições |
| Coletor | `POST /collector/count` | Contagem cíclica por posição |
| Coletor | `POST /collector/sync` | Envia lote de operações da fila offline |
| Bloqueios | `POST /units/{lpn}/locks` | Aplica trava (com motivo e evidência opcional) |
| Bloqueios | `POST /locks/{id}/release` | Baixa trava (R-05, `unlock_reason` obrigatório) |
| Auditoria | `GET /audit?entity=...&id=...` | Consulta trilha (somente leitura) |
| TV | `GET /tv/kpis/today` | Indicadores do dia (GESTOR, GESTOR_TV e ADMIN, somente leitura, seção 9.5) |
| Privacidade | `GET /privacy/my-data` | Acesso do titular aos próprios dados (art. 18 da LGPD, seção 12.4) |
| Privacidade | `POST /privacy/requests` | Pedidos de correção, eliminação e informação (art. 18, seção 12.4) |
| Tempo real | `WS /api/v1/stream/warehouse` | Eventos `UNIT_LOCKED`, `UNIT_MOVED`, `DOCK_UPDATED`, `LOAD_COMPLETED`, `LAYOUT_PUBLISHED` |

### 8.2 Resposta de bloqueio no coletor

```json
{
  "allowed": false,
  "outcome": "DENY",
  "lpn": "L000904812",
  "reason": "UNIDADE_BLOQUEADA_POR_TRAVA_ATIVA",
  "state": "DISPONIVEL",
  "activeLocks": [
    {
      "id": "lock_771",
      "type": "BLOQ_DTA",
      "reference": "DTA-26/0048192-1",
      "reason": "Aguardando averbação / conferência documental"
    }
  ],
  "uiAction": "VIBRATE_RED_AND_HOLD"
}
```

Observe que `state` agora é o estado operacional (`DISPONIVEL`), e o bloqueio aparece em `activeLocks`.

### 8.3 Evento de delta (WebSocket)

```json
{
  "topic": "UNIT_MOVED",
  "version": 10482,
  "slot_code": "A-R03-N04-P02",
  "rack_id": "...",
  "level_no": 4,
  "position_no": 2,
  "units_count": 1,
  "is_occupied": true,
  "total_active_locks": 0,
  "map_state": "OCUPADO"
}
```

Regras do cliente: aplicar delta somente se `version` for maior que a última aplicada. Se houver lacuna na sequência, fazer nova leitura de `GET /warehouse/map`.

---

## 9. Painel desktop e TV

### 9.1 Páginas

1. **Visão geral:** indicadores (ocupação por zona, posições bloqueadas, docas em operação, desovas abertas, DTAs próximas do vencimento) e atividade recente.
2. **Mapa:** o núcleo da especificação (seção 9.2 e 9.3).
3. **Docas:** fila por janela, status de cada doca, pendências e alerta de retenção.
4. **Desova:** sessões abertas, divergências e lacres.
5. **Bloqueios:** lista de travas ativas por tipo, com filtro de prazo e evidência.
6. **Layout:** editor de zonas, ruas e racks (seção 9.4).
7. **Auditoria:** consulta somente leitura.
8. **Modo TV:** tela somente leitura com os indicadores de carregamento do dia (seção 9.5). Não contém mapa.

### 9.2 Mapa 2D (padrão)

Objetivo: ler o armazém de relance e localizar unidades rapidamente. É o modo padrão porque é leve e funciona em computadores simples.

Desenho:

- Cada **rack** é um retângulo na posição `(pos_x, pos_y)` com `rotation_deg`, do tamanho `width_m × depth_m`.
- Dentro do rack, uma **grade de níveis × posições** (N01 no topo ou na base, conforme convenção). Cada célula é uma posição, colorida pelo `map_state`.
- Cor da célula:

| `map_state` | Cor sugerida | Significado |
|---|---|---|
| `LIVRE` | cinza-claro | Posição vazia |
| `OCUPADO` | azul | Unidade sem trava |
| `RESERVADO_CARGA` | âmbar | Reservada para agendamento |
| `EM_DESOVA` | roxo | Unidade em desova |
| `BLOQUEADO_ALERTA` | vermelho | Ao menos uma trava ativa |
| `DOCA_AGENDADA` | verde | Doca com agendamento |
| `INATIVO` | cinza hachurado | Posição desativada (R-09) |

- Símbolo sobreposto para regime alfandegado (ícone de cadeado) e para DTA vencida (alerta).
- **Busca unificada** na barra superior, por LPN, endereço ou lote. O resultado mostra a posição destacada, a câmera centraliza nela e uma linha de resumo indica rua, rack, nível, posição e lote. Se o lote estiver em mais de uma posição, a lista de resultados mostra todas.
- **Filtro por lote e por veículo agendado:** ao escolher um agendamento, o mapa destaca só as posições dos lotes desse veículo, com a cor de doca agendada.
- **Filtros:** zona, cliente, regime, lote, agendamento, bloqueio, ocupação, tipo de rack.
- **Operação com empilhadeiras elétricas:** as tarefas de endereçamento, transferência e separação são visíveis no mapa por operador e por equipamento. A posição de destino pode ser sugerida pelo sistema, para reduzir deslocamentos da empilhadeira.
- **Modo heatmap:** intensidade por número de movimentações no dia (usa `unit_movements`).
- **Clique em posição:** painel lateral com unidades, travas, último movimento e histórico.

Desempenho: renderizar em `<canvas>` (ou PixiJS/Konva) em vez de milhares de nós SVG. Atualizações por delta, sem redesenhar o mapa inteiro.

Escala de referência: **10.000 posições** no armazém, com operação de empilhadeiras elétricas em paralelo. Metas a validar no piloto: abertura do mapa completo em até 2 segundos, busca com resultado em até 500 ms e atualização de uma posição em até 1 segundo após a bipagem. A visão por rua carrega só as posições da rua selecionada quando a tela ficar pesada.

### 9.3 Mapa 3D (opcional, sob demanda)

Objetivo: visão espacial para treinamento, navegação e conferência de altura.

- Carregado sob demanda (módulo separado, carregado só quando o usuário abre a aba 3D), para não pesar a tela 2D.
- Racks como geometria parametrizada (largura, profundidade, altura e número de níveis), no estilo de geradores de estantes em three.js.
- **Renderização instanciada** (`InstancedMesh`) para posições: milhares de posições com um único draw call, com cor por `map_state`.
- Mesmos dados e mesmas cores do 2D. Seleção e busca são sincronizadas entre os dois modos.
- Câmera com predefinições por rua e movimento suave até a posição buscada.
- Implementação: three.js com React Three Fiber, como em exemplos de dashboards de armazém, ou three.js puro se o desempenho exigir.

Decisão de escopo: **2D entrega a operação**. 3D é fase posterior (sprint 8), para não atrasar o piloto.

### 9.4 Editor de layout

- Ferramenta de desenho: adicionar rua (linha) e rack (retângulo com parâmetros).
- Formulário de parâmetros do rack: níveis, posições por nível, largura, profundidade, altura, capacidade por posição, tipo.
- Prévia da grade de posições antes de gravar.
- Snap na grade (0,5 m por padrão), validação de sobreposição, e bloqueio de edição de racks ocupados (R-08).
- Publicação de versão: cada publicação grava `LAYOUT_PUBLISHED` em `audit_logs` e `outbox_events`.
- Importação opcional de planilha (rua, rack, níveis, posições), útil para cadastrar o armazém inteiro de uma vez.

### 9.5 Modo TV (somente leitura)

Objetivo: mostrar na TV do pátio ou da portaria o andamento dos carregamentos do dia. A tela tem apenas os indicadores abaixo. Não tem mapa, não tem botões de ação e não aceita entrada.

**Veículos agendados no dia** (agendamentos com janela no dia, em `America/Sao_Paulo`, exceto cancelados):

- Total de veículos agendados
- Concluídos (`CONFERIDO` ou `FINALIZADO`)
- Em andamento (`EM_DOCA` ou `CARREGANDO`)
- Pendentes (`AGENDADO` ou `NO_PATIO`)
- Com problema (`NO_SHOW` ou `RETIDO_BLOQUEIO`)

**Lotes e volume do dia:** cada veículo tem um ou mais lotes (seção 5.7.1). O volume é a soma dos volumes das unidades de cada lote. Entram os lotes de agendamentos com janela no dia.

- Lotes agendados
- Volume a carregar (m³)
- Lotes já carregados
- Volume já carregado (m³) e percentual

**Tempo de carregamento do dia:**

- Tempo médio por carregamento concluído (de `loading_started_at` até `loading_finished_at`)
- Tempo total de carregamento do dia (soma das janelas concluídas)

Atualização: por WebSocket (`DOCK_UPDATED`, `LOAD_COMPLETED`), com recarga completa a cada 60 segundos como segurança.

Acesso à TV: as duas formas abaixo ficam disponíveis, e o ADMIN escolhe o modo para cada dispositivo do tipo `TV`. Nas duas, a tela é somente leitura e não dá acesso a nenhuma outra parte do sistema.

- **Opção A, login do gestor:** um gestor (função GESTOR ou ADMIN) entra na TV com o próprio usuário. A sessão tem validade de 12 horas e encerra sozinha.
- **Opção B, conta de exibição (`GESTOR_TV`):** conta própria da TV, criada por um ADMIN e vinculada a um gestor responsável (`responsible_user_id`). Fica presa ao dispositivo TV cadastrado. Se o gestor responsável for desligado, a conta é desativada no mesmo dia.

SQL da view de indicadores:

```sql
CREATE OR REPLACE VIEW v_tv_daily_kpis AS
WITH day AS (
    SELECT (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AS d
),
appts AS (
    SELECT la.*
    FROM load_appointments la
    CROSS JOIN day
    WHERE (la.scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date = day.d
      AND la.status <> 'CANCELADO'
),
lots AS (
    SELECT l.*
    FROM load_lots l
    JOIN appts a ON a.id = l.appointment_id
    WHERE l.status <> 'CANCELADO'
)
SELECT
    (SELECT d FROM day)                                                          AS business_date,
    (SELECT COUNT(*) FROM appts)                                                 AS carregamentos_total,
    (SELECT COUNT(*) FROM appts WHERE status IN ('CONFERIDO','FINALIZADO'))      AS carregamentos_concluidos,
    (SELECT COUNT(*) FROM appts WHERE status IN ('EM_DOCA','CARREGANDO'))        AS carregamentos_em_andamento,
    (SELECT COUNT(*) FROM appts WHERE status IN ('AGENDADO','NO_PATIO'))         AS carregamentos_pendentes,
    (SELECT COUNT(*) FROM appts WHERE status IN ('NO_SHOW','RETIDO_BLOQUEIO'))   AS carregamentos_com_problema,
    (SELECT COUNT(*) FROM lots)                                                  AS lotes_agendados,
    (SELECT COUNT(*) FROM lots WHERE status = 'CARREGADO')                       AS lotes_carregados,
    (SELECT COALESCE(SUM(u.volume_m3), 0)
       FROM appointment_items ai
       JOIN lots l ON l.id = ai.lot_id
       JOIN inventory_units u ON u.id = ai.unit_id)                              AS volume_agendado_m3,
    (SELECT COALESCE(SUM(u.volume_m3), 0)
       FROM appointment_items ai
       JOIN lots l ON l.id = ai.lot_id
       JOIN inventory_units u ON u.id = ai.unit_id
      WHERE ai.picked_qty >= ai.expected_qty)                                   AS volume_carregado_m3,
    (SELECT AVG(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at)))
       FROM appts
      WHERE loading_started_at IS NOT NULL AND loading_finished_at IS NOT NULL)  AS tempo_medio_carregamento_seg,
    (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at))), 0)
       FROM appts
      WHERE loading_started_at IS NOT NULL AND loading_finished_at IS NOT NULL)  AS tempo_total_carregamento_seg;
```

O painel formata os segundos como `hh:mm` e calcula o percentual de volume a partir dos dois valores de m³. Os demais valores vêm prontos da view.

---

## 10. Coletor PWA (Zebra)

### 10.1 Telas

1. **Login:** usuário e senha (seção 12.1). Após o login, o cabeçalho mostra o nome e a função do colaborador.
2. **Início:** tarefas do dia (agendamentos na doca, desovas abertas, contagens pendentes).
3. **Carregamento 3-way:** indicadores de três etapas (`Endereço ✓`, `LPN ✓`, `Doca ✓`). Ordem livre entre as três bipagens. O resultado aparece em tela cheia: verde com "próximo" ou vermelho com o motivo e vibração longa.
4. **Endereçamento (putaway):** bipar LPN, sugerir posição, bipar posição de destino.
5. **Transferência:** posição de origem, LPN, posição de destino.
6. **Desova:** abrir sessão (contêiner e lacre), bipar LPN, marcar divergência (sobra, falta, avaria), anexar foto.
7. **Bloqueio:** bipar LPN, escolher tipo, informar motivo e anexar evidência quando exigida.
8. **Contagem cíclica:** bipar posição, bipar cada LPN presente, registrar contagem.
9. **Busca:** bipar LPN ou endereço e mostrar a posição e o estado.
10. **Fila offline:** lista de operações pendentes e situação de sincronização.

### 10.2 Entrada de dados

- **Zebra com DataWedge:** preferir o modo de entrada da própria Zebra (teclado ou intent), que tem melhor desempenho que a câmera. Um documento da Oracle sobre o WMS Cloud PWA registra exatamente essa diferença: bipagem por scanner integrado ou anexado é mais rápida que pela câmera, e iOS fica mais lento na câmera por limitação da plataforma.
- **Fallback por câmera:** API `BarcodeDetector`, onde o navegador do dispositivo oferece suporte. Testar em cada modelo TC antes de depender dela.
- **Etiquetas:** endereços e LPNs em etiqueta com código de barras. Sugestão de impressão via ZPL nas impressoras Zebra. **[DECISÃO]** formato das etiquetas.

### 10.3 Feedback ao operador

- Verde: "beep" curto e vibração leve. Vermelho: vibração longa, cor de tela e motivo legível.
- Textos curtos e em português, sem jargão de sistema.
- Botões grandes, com área de toque mínima de 48 px.
- Modo claro e escuro conforme a iluminação do galpão.

### 10.4 Stack

- PWA com React ou JavaScript puro, Service Worker (Workbox) e manifesto.
- IndexedDB (via Dexie ou equivalente) para a fila offline e para o cache do cadastro (posições, unidades do dia).
- Background Sync quando o navegador suportar, com fallback para envio manual e envio automático quando a rede voltar.

---

## 11. Operação offline e sincronização

Motivação: o pátio tem sinal ruim. A bipagem não pode parar.

Fluxo:

1. Ao bipar, o coletor gera `Idempotency-Key` (UUID v4) e grava a operação na fila local (IndexedDB), com status `PENDENTE`.
2. Se a rede estiver disponível, envia imediatamente. Se não, a operação fica na fila e o cabeçalho mostra `Fila: N`.
3. A fila é enviada **em ordem** (`/collector/sync`) e cada item é processado com sua chave. Replay é seguro, porque a função de idempotência devolve o mesmo resultado.
4. Resposta `ALLOW` marca o item como concluído. Resposta `DENY` leva o item para a área de **pendências**, com o motivo, para o operador resolver.
5. Conflitos (por exemplo, o LPN foi movido por outro coletor) aparecem como DENY com motivo, sem sobrescrever dados.

Cache de leitura:

- Cadastro de posições e racks, e as unidades das docas do dia, são baixados ao iniciar o turno.
- Dados de cache têm data de validade. Se passar do limite, o coletor avisa e pede sincronização.

Limitação honesta: enquanto offline, a validação de lock e de status é feita contra o cache, e pode ficar desatualizada. Por isso, o servidor é a fonte final, e o coletor mostra "validação pendente" nos itens enviados offline com cache antigo.

---

## 12. Segurança e RBAC

| Ação | COLETOR | OPERADOR | COORDENADOR | ADMIN | AUDITOR | GESTOR |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Bipar carregamento, endereçar, contar | ✔ | ✔ | ✔ | ✔ | — | — |
| Abrir e fechar desova | — | ✔ | ✔ | ✔ | — | — |
| Aplicar trava | — | ✔ | ✔ | ✔ | — | — |
| Baixar trava comum | — | ✔ | ✔ | ✔ | — | — |
| Baixar trava de órgão (R-05) | — | — | ✔ | ✔ | — | — |
| Fechar agendamento | — | — | ✔ | ✔ | — | — |
| Editar layout | — | — | ✔ | ✔ | — | — |
| Gerenciar usuários e dispositivos | — | — | — | ✔ | — | — |
| Redefinir senha de colaborador (motivo e log) | — | — | — | ✔ | — | ✔ |
| Consultar auditoria | — | — | ✔ | ✔ | ✔ | — |
| Ver indicadores do dia (modo TV) | — | — | — | ✔ | — | ✔ |

### 12.1 Login, senha e colaboradores

O acesso é feito só por **usuário e senha**. Não há crachá nem RFID. Cada colaborador tem cadastro próprio, com nome completo e função (`role`). Nome e função aparecem no cabeçalho do painel e do coletor depois do login.

Regras:

- Senha guardada só como hash (argon2id ou bcrypt). Nunca em texto puro, nunca em log e nunca em resposta da API.
- Política de senha: mínimo de 10 caracteres. A senha expira a cada 90 dias (`password_expires_at`): no vencimento, o colaborador troca antes de entrar. Troca também obrigatória no primeiro acesso e após redefinição pelo gestor. Não pode reutilizar as últimas 5 senhas. **[DECISÃO]** confirmar o número de senhas no histórico.
- Bloqueio: após 5 tentativas erradas, a conta fica bloqueada por 15 minutos (`failed_login_count` e `locked_until`).
- Sessão: token com expiração (proposta: 12 horas, cobrindo o turno). No banco fica só o hash do token. A sessão é revogada no logout e quando o usuário é desativado.
- Desativar em vez de excluir (`is_active = false`), para preservar a auditoria.
- Recuperação e reset: seguem a seção 12.2.
- Conta `GESTOR_TV`: tem só a leitura do painel TV e nenhuma outra permissão. Segue as mesmas regras de senha de 90 dias e de registro de acesso.
- A auditoria registra `actor_user` (login) e `actor_name` (nome) no momento da ação.
### 12.2 Cadastro inicial, expiração, recuperação e reset

- **Cadastro inicial:** no primeiro acesso, o colaborador escolhe uma pergunta secreta, responde e informa o número de registro. A resposta e o número ficam só como hash. Sem esse cadastro, a recuperação própria não funciona.
- **Expiração a cada 90 dias:** ao vencer, o colaborador troca a senha antes de entrar. O login avisa 7 dias antes do vencimento.
- **Recuperação própria:** o colaborador informa login, número de registro e resposta da pergunta secreta. Se os dados conferirem, cria nova senha e todas as sessões anteriores são revogadas. Após 5 tentativas erradas (`recovery_fail_count`), a recuperação fica bloqueada por 1 hora. Cada tentativa é registrada.
- **Reset pelo gestor:** quando o colaborador esquece também a pergunta ou o número de registro, um gestor (função GESTOR ou ADMIN) redefine a senha. O reset exige motivo, não pode ser feito na própria conta (R-12) e gera senha temporária com troca obrigatória no próximo acesso. A senha temporária aparece uma única vez na tela do gestor e não é gravada.
- Não existe reset silencioso: toda redefinição de senha gera registro em log.

### 12.3 LGPD

Dados pessoais tratados: nome, login, número de registro, pergunta e resposta secretas, e registros de acesso (data, hora, dispositivo e endereço IP).

- **Base legal:** contrato de trabalho (art. 7, V), obrigação legal (art. 7, II) e legítimo interesse em segurança (art. 7, IX), este último com avaliação documentada (LIA).
- **Minimização:** número de registro e resposta secreta ficam só como hash. Nenhum dos dois aparece em tela, log ou API depois de gravado.
- **Finalidade:** controle de acesso e rastreabilidade das operações. Os dados não são usados para outra finalidade.
- **Registros de acesso:** login, falha de login, bloqueio, troca de senha, tentativa de recuperação, recuperação concluída e reset pelo gestor ficam em `audit_logs`. O reset registra quem fez, para qual colaborador, quando, o motivo e o dispositivo. A senha nunca é registrada.
- **Transparência:** o colaborador vê um aviso de privacidade no primeiro acesso e pode fazer os pedidos do art. 18 da LGPD (seção 12.4).
- **Desligamento:** o cadastro é desativado e os dados pessoais são anonimizados (`anonymized_at`), conforme a seção 12.4.
- **Responsabilidades:** definir o encarregado de dados (DPO) da empresa. A base legal e o relatório de impacto (RIPD) devem ser validados com o jurídico.

### 12.4 Retenção, base legal e eliminação (LGPD)

Este é um sistema interno. Quem acessa são colaboradores da empresa, não o público. Por isso, o Marco Civil da Internet (art. 15) não se aplica diretamente, porque ele trata de provedores de aplicação abertos ao público. Os prazos seguem três fontes: obrigação legal fiscal e aduaneira (art. 7, II, e art. 16, I da LGPD), obrigação trabalhista e previdenciária, e a política de segurança da empresa. Onde não há prazo legal, o prazo é escolha de política e está marcado como tal.

| Dado | Base legal | Prazo | Ao fim do prazo |
|---|---|---|---|
| Cadastro do colaborador (nome, login, função) | Contrato de trabalho (art. 7, V) e obrigação legal (art. 7, II) | Enquanto houver vínculo, e 5 anos após o desligamento (prazo de prescrição trabalhista: 2 anos para ajuizar após o fim do contrato, com cobrança de até 5 anos para trás; CF art. 7, XXIX, e CLT art. 11) | Anonimizado: nome e login são substituídos por código técnico |
| Número de registro e resposta secreta (hash) | Contrato de trabalho (art. 7, V) | 5 anos após o desligamento | Eliminado, sem reaproveitamento |
| Logs de login, falha, bloqueio, troca de senha e acesso (com IP e dispositivo) | Legítimo interesse em segurança (art. 7, IX), com avaliação documentada (LIA) | 6 meses (política de segurança, não é prazo legal; justificar na avaliação de legítimo interesse) | Eliminado |
| Ações críticas na auditoria (reset de senha, recuperação, baixa de trava, fechamento, alteração de layout) | Obrigação legal (art. 7, II), para comprovar atos operacionais | 5 anos (prazo decadencial, CTN art. 173, para o qual remete o art. 15 do Regulamento Aduaneiro) | Nome substituído pelo código técnico; ação mantida |
| Registros operacionais aduaneiros (LPN, DTA, desova, movimentação, carregamento, lacre) | Obrigação legal (art. 7, II) | 5 anos (prazo decadencial, Regulamento Aduaneiro, art. 15) | Sem dado pessoal além do código técnico do responsável |
| Tabela de correspondência código técnico ↔ colaborador | Obrigação legal, para rastrear responsabilidade | 5 anos | Eliminada; acesso restrito ao ADMIN e ao DPO |
| Pedidos de titular (art. 18) e a resposta dada | Obrigação legal (arts. 18 e 19) | 5 anos, para comprovar o atendimento | Eliminado |
| Backups | Mesma base do dado | 5 anos, pela rotação do backup | Eliminado pela rotação |

Procedimentos:

- **Pseudonimização na operação:** os registros operacionais gravam o código técnico do colaborador, não o nome. O nome fica só em `app_users`. Depois da anonimização, o histórico continua íntegro e não identifica a pessoa sem a tabela de correspondência.
- **Job de retenção diário:** aplica a tabela, elimina ou anonimiza o que venceu e grava o próprio log, com a contagem por regra e sem dado pessoal.
- **Exceção à imutabilidade:** a trava da auditoria (C10) bloqueia alteração pela aplicação. Anonimização e eliminação passam pela função `fn_retention_purge`, executada só pelo job, com role própria. Essa exceção fica registrada.
- **Desligamento:** o ADMIN desativa a conta e as sessões são revogadas na hora. Os dados do cadastro ficam guardados por 5 anos após o desligamento. Ao fim desse prazo, o job anonimiza nome, login, número de registro e respostas secretas. O histórico operacional permanece com o código técnico.
- **Direitos do titular (art. 18):** acesso, correção, anonimização, eliminação, portabilidade e informação sobre compartilhamento, pelos endpoints da seção 8.1. Cada pedido é registrado e respondido em até 15 dias (art. 19). Quando a obrigação legal impede a eliminação, a resposta informa a base legal que a sustenta.
- **Incidentes (art. 48):** procedimento conforme a Resolução CD/ANPD nº 15/2024, em vigor desde a publicação. Quando o incidente pode causar risco ou dano relevante, a comunicação à ANPD e aos titulares é feita em até 3 dias úteis a partir da ciência do incidente. A complementação de informações pode ser feita em até 20 dias úteis. O registro do incidente é guardado por no mínimo 5 anos. Empresas de pequeno porte têm regras próprias, a verificar.
- **Segurança (art. 46):** senhas, respostas e números de registro só com hash; TLS em todo o tráfego; backups criptografados; acesso pelo mínimo necessário (RBAC da seção 12).
- **Documentação (arts. 37 e 38):** registro das operações de tratamento, relatório de impacto (RIPD) e avaliação do legítimo interesse, mantidos em `docs/compliance/`.
- **Encarregado (art. 41):** a empresa indica o DPO, e o contato fica no aviso de privacidade.

Nota: esta seção é técnica. Os prazos foram conferidos nas fontes citadas na versão 2.5. Antes da produção, o jurídico deve confirmar a aplicação ao caso concreto. Os logs de acesso com IP têm 6 meses, prazo que a avaliação de legítimo interesse (LIA) deve justificar.


Outras regras:

- Segredos e credenciais fora do repositório. Seed usa apenas dados fictícios.
- Registro de dispositivo: cada coletor tem `device_id` cadastrado e pode ser desativado sem trocar senha de usuário.
- `audit_logs` com trigger de bloqueio (C10) e acesso de leitura separado.
- Sem dados pessoais além do necessário para operação e auditoria. Verificar com a área jurídica o tratamento de dados de motoristas e placas.

---

## 13. Qualidade, testes e metas

### 13.1 Testes de banco (pgTAP)

- `fn_validate_3way_scan`: caminho feliz, cada motivo de DENY, replay, e **concorrência** (dois coletores com a mesma chave e com o mesmo LPN).
- `fn_close_appointment`: fechamento com pendência, com trava, com lacre rompido e com sucesso.
- `fn_generate_rack_positions`: quantidade correta, endereço único, idempotente, e bloqueio de regeneração com unidade.
- `fn_check_bonded_placement`: regime DTA em zona não alfandegada é recusado.
- Auditoria: `UPDATE` e `DELETE` em `audit_logs` falham.
- Autenticação: 5 senhas erradas bloqueiam a conta por 15 minutos; senha nunca aparece em log ou resposta; troca obrigatória no primeiro acesso; sessão revogada ao desativar o usuário.
- Senha: expira em 90 dias e obriga a troca antes do login; recuperação com resposta errada 5 vezes bloqueia por 1 hora; reset pelo gestor sem motivo é recusado; reset na própria conta é recusado (R-12); reset grava log sem registrar a senha.
- Lote: `CARREGADO` só quando todos os itens do lote estão carregados (R-11); volume do painel TV bate com a soma dos volumes das unidades dos lotes (R-13).
- Modo TV: os indicadores de `v_tv_daily_kpis` batem com a contagem feita direto nos agendamentos do dia, incluindo carregamento que cruza a meia-noite e cancelamentos.

### 13.2 Testes de API e integração

- Contrato com OpenAPI, validado em CI.
- Fluxo ponta a ponta: check-in → call-to-dock → 3-way de todas as unidades → fechamento.
- Retry com a mesma `Idempotency-Key` retorna o mesmo resultado.

### 13.3 Testes de interface

- Coletor: testes em dispositivo Zebra real, fora do navegador de desenvolvimento. Cenários: bipagem em ordem diferente, sem rede, e reconexão com fila.
- Painel: teste visual do mapa com carga de dados.

### 13.4 Metas a validar no piloto

Estes números são metas iniciais para medir, não garantias:

- Mapa 2D com 5.000 posições: primeira renderização abaixo de 1 segundo, e delta aplicado em até 500 ms.
- Mapa 3D com 5.000 posições: 60 fps em computador de médio porte.
- Bipagem 3-way: resposta do servidor abaixo de 300 ms no percentil 95, na rede do galpão.
- Fila offline: sincronização de 200 operações em menos de 30 segundos após reconexão.

---

## 14. Estrutura do repositório

```text
wms-alfandegado/
├── README.md
├── docs/
│   ├── SPEC_WMS_ALFANDEGADO_v2.md      (este documento)
│   ├── decisions/                       (ADRs, uma decisão por arquivo)
│   └── runbooks/                        (operação, backup, recuperação)
├── db/
│   ├── migrations/                      (V001 a V012, ferramenta versionada)
│   ├── seed/seed_dev.sql                (dados fictícios: ruas, racks, docas)
│   └── tests/                           (pgTAP)
├── apps/
│   ├── api/                             (REST, WebSocket, RBAC, outbox worker)
│   ├── collector-pwa/                   (coletor Zebra, IndexedDB, Service Worker)
│   └── map-dashboard/                   (painel desktop e TV, mapa 2D, mapa 3D, editor)
├── packages/
│   ├── contracts/                       (OpenAPI e tipos compartilhados)
│   └── labels/                          (geração de etiquetas ZPL)
├── branding/                            (logo LuRo WMS em SVG e variações)
├── infra/
│   └── docker-compose.yml               (PostgreSQL local, API, painel)
└── prototype/
    └── wms_alfandegado_prototipo.html
```

Migrações: usar uma ferramenta versionada (Supabase migrations, dbmate ou Flyway). Nunca editar uma migração já aplicada.

Checklist antes do `git push`:

- Nenhuma credencial, chave ou dado real de pátio, cliente ou motorista nos seeds.
- Revogar `UPDATE` e `DELETE` em `audit_logs` para a role da aplicação, além do trigger (C10).
- `.gitignore` com `.env`, arquivos de fila local e exportações.

---

## 15. Roadmap por sprint

| Sprint | Entrega | Critério de aceite |
|---|---|---|
| S0 | Decisões em aberto (seção 16) e ADRs | Respostas registradas |
| S1 | Banco: migrações V001 a V007, seed e testes de integridade | Testes pgTAP passam, incluindo concorrência |
| S2 | API core: login e usuários, layout, agendamentos, 3-way, fechamento, erros RFC 7807 | Contrato OpenAPI e testes de integração verdes |
| S3 | Coletor: login com usuário e senha, carregamento 3-way, fila offline | Teste em Zebra real com rede desligada |
| S4 | Painel: visão geral, mapa 2D somente leitura, busca por LPN, modo TV | Mapa com dados reais do piloto; TV mostrando os indicadores do dia |
| S5 | Editor de layout e geração de posições | Criar rack e gerar posições sem editar o banco |
| S6 | Desova, divergências, lacre e bloqueios | Fluxo completo com auditoria |
| S7 | Endereçamento, transferência, contagem cíclica | Inventário da zona piloto conferido |
| S8 | Mapa 3D | 60 fps com 5.000 posições (meta a validar) |
| S9 | Piloto em operação real e ajustes | Operação de uma semana sem parada de bipagem |

---

## 16. Decisões em aberto

Confirmar com a operação e a área de compliance antes de implementar:

1. **Regimes alfandegados (R-03):** quais regimes exigem zona alfandegada? A lista atual é `DTA`, `IMPORTACAO`, `ENTREPOSTO` e `TRANSBORDO`. **Decidido (ADR 0007):** os 4 atuais.
2. **Regime por unidade ou por sessão (R-01):** uma desova pode trazer LPNs de regimes diferentes?
3. **Travas duplicadas:** uma unidade pode ter duas travas `BLOQ_DTA` com referências diferentes?
4. **Perfis para baixa de trava de órgão (R-05):** quem pode liberar `BLOQ_RFB`, `BLOQ_ANVISA` e `BLOQ_MAPA`?
5. **Lacre rompido (R-06):** bloqueia o fechamento ou só exige justificativa?
6. **Prazo de DTA (R-07):** quem é alertado e o que acontece no vencimento?
7. **Multi-cliente:** o armazém terá mais de um cliente desde o piloto? Isso define se `client_id` é obrigatório.
8. **Stack:** PostgreSQL gerenciado (ex.: Supabase) ou instância própria? API em Node/TypeScript ou FastAPI? **Decidido (ADR 0008):** Node com Express e PostgreSQL no Supabase.
9. **Modelo do coletor:** qual Zebra (série TC) e qual versão do Android? Isso define se DataWedge e BarcodeDetector estão disponíveis. **Decidido (ADR 0011):** não é Zebra. É tablet comum com leitor de código de barras Bluetooth. Falta o modelo do tablet, a versão do Android e o modo do leitor.
10. **Etiquetas:** formato de endereço e de LPN, e impressora usada. **Parcial (ADR 0010):** modelo EAC-01, com código de barras Code 128 e QR Code.
11. **Integrações:** haverá integração automática com sistemas aduaneiros e com o manifesto da carga? Ou a entrada é manual no piloto? Você já tem o leitor de EDI BAPLIE/COPRAR, que poderia alimentar a criação de unidades e sessões de desova.
12. **Sessões (seções 9.5 e 12.1):** duração da sessão do coletor no turno e da sessão da TV (sugestão: 12 horas).
13. **Lote e volume (seções 5.7.1 e 9.5):** qual a unidade da quantidade do lote (UN, caixa, kg)? O volume de cada unidade vem do cliente, do cadastro do produto ou de medição na entrada?
14. **Encarregado de dados (DPO, art. 41 da LGPD):** definir quem exerce a função na empresa. Os prazos de retenção e o de comunicação à ANPD já estão conferidos na seção 12.4.
15. **Empilhadeiras como equipamento:** decidir se cada empilhadeira elétrica será cadastrada como entidade própria (`equipments`), com operador atribuído, coletor fixo no veículo e rastreio de tarefas. Isso muda o modelo de dados e precisa ser decidido antes da sprint 3.

16. **Lacre por regime:** o lacre DTA vale só para regime DTA, como diz o anexo A? Ou também para `IMPORTACAO`, `ENTREPOSTO` e `TRANSBORDO`? Impacta R-03 e o bloqueio por lacre.
17. **Câmera RFB por doca:** a câmera offline bloqueia o início da desova como trava do sistema (com a API marcando o status), ou fica como controle operacional do coletor? Quem responde por essa integração?
18. **Relógio de abandono:** os prazos de 60, 75, 85 e 90 dias e a ação em cada marco precisam de validação do jurídico antes de implementar.
19. **Estados do fluxo aduaneiro:** aprovar o mapeamento da seção 7.3 ou manter estados separados.
20. **Dono do YARD:** o pátio é controlado por sistema próprio da empresa, por fornecedor externo ou por planilha no piloto? Define o contrato dos 6 eventos e a sua prioridade. **Decidido (ADR 0009):** sistema próprio da empresa, com entrada manual para exemplos e simulação.

---

## 17. Referências

Pesquisa usada para os exemplos de layout, mapa e coletor. Os repositórios servem de referência de conceito. A modelagem de DTA, travas e fechamento aduaneiro deste documento é própria.

**Layout e 3D**
- Shelving (Three.js, parâmetros de estante: prateleiras, seções, dimensões): https://github.com/nixsolutions/shelving
- Viewer3D (SCADA de armazém em three.js puro, ~30 mil paletes, racks e transportadores): https://discourse.threejs.org/t/viewer3d-real-time-3d-warehouse-scada-30k-pallets-in-vanilla-three-js-no-framework/92418
- Monitor 3D de armazém com React Three Fiber, com bins em corredor, pilha e nível mapeados em x, y e z, e 2D sincronizado com 3D: https://answers.sap.com/t5/enterprise-resource-planning-blogs-by-sap/a-web-based-interactive-3d-warehouse-monitor-from-standard-data-objects/ba-p/13576523
- WDA (open source, módulos separados de layout, banco, visualização 2D e 3D): https://github.com/shucheng-ai/WDA-main
- Projeto com localização de item destacada no mapa: https://discourse.threejs.org/t/a-project-to-create-3d-warehouse-with-drivable-forklift-from-2d-map/47895

**Modelo de dados**
- Hierarquia warehouse → zona → rack → posição, com capacidade e utilização: https://www.nocobase.com/en/ai-blueprints/warehouse-management
- Modelo de corredores, racks e bins, com registro de atividades por bin (putaway, pick, move, ajuste): https://awesome.ecosyste.ms/projects/github.com%2Fdarkcode01%2Fwarehouse-api

**Coletor e offline**
- Coletor PWA com Barcode Detector, IndexedDB e Background Sync: https://needlecode.gitlab.io/blog/pwa/inventory-management-pwa-barcode-scanner.html
- Exemplo Zebra com DataWedge e sincronização offline (Couchbase, código aberto): https://couchbase.com/blog/?p=5894
- WMS PWA com comparação entre scanner integrado e câmera: https://docs.oracle.com/en/cloud/saas/warehouse-management/24d/owmms/mobile-app.html
- PWA corporativa com service worker e acesso ao hardware de scanner: https://developer.zebra.com/comment/48996
- Alternativa de sincronização offline peer-to-peer com CRDT (avaliar, não adotado por padrão): https://www.ditto.com/partner/zebra

---

## 18. Design visual, paleta e responsividade

Objetivo: interface agradável, intuitiva e responsiva em três contextos com exigências diferentes. O painel desktop é usado no escritório, a TV é vista do galpão a alguma distância, e o coletor Zebra é usado com luvas e luz variável.

### 18.1 Paleta

- Base de paleta em escala harmônica com contraste controlado (Harmony em OKLCH, ou escalas do Radix Colors). Escolher uma base e não misturar sistemas.
- Proporção 60-30-10: 60% neutro (fundo e superfícies), 30% cor de suporte (navegação e cabeçalhos), 10% cor de destaque, reservada para a ação principal e para alertas.
- Cada cor de status tem significado fixo em todo o sistema (as cores do mapa da seção 9.2). Nenhuma cor de status é usada para decoração.
- Cor nunca é o único indicador. Todo estado combina cor com ícone e texto, para atender daltonismo e leitura à distância.

### 18.2 Contraste e legibilidade

- Texto normal: mínimo 4,5:1 (WCAG AA). Elementos gráficos e bordas de campo: mínimo 3:1.
- Conferir também com APCA para o corpo de texto, já que é a medida usada pela paleta Harmony.
- Nenhuma paleta é aprovada sem verificação com ferramenta de contraste.

### 18.3 Modo claro e modo escuro

- Desktop: modo claro por padrão, com alternância pelo usuário.
- TV: modo escuro por padrão, para reduzir brilho em ambiente de galpão e facilitar a leitura à distância.
- Coletor: alto contraste, com fundo escuro ou claro conforme a luz do ambiente, testado no dispositivo real.

### 18.4 Responsividade

- Painel desktop: layout otimizado a partir de 1280 px de largura. Telas menores mantêm a navegação e reduzem colunas, sem esconder ações críticas.
- TV: layout fixo para 1920 × 1080, com valores principais em tamanho grande, legível a pelo menos 5 m.
- Coletor: largura de 360 a 414 px, com alvos de toque de no mínimo 48 px e um único botão de ação por tela.

### 18.5 Intuição e consistência

- O mesmo símbolo tem o mesmo significado em todas as telas (ex.: cadeado para regime alfandegado, alerta para DTA vencida).
- Uma ação principal por tela, com verbo no botão ("Carregar", "Bipar", "Confirmar"). Evitar "OK" e "Enviar" sem contexto.
- Ações irreversíveis (baixa de trava, reset de senha, fechamento) pedem confirmação com o nome da ação e o efeito.
- Estados de vazio e de erro dizem o que aconteceu e o que fazer em seguida.

### 18.6 Referências

- Harmony (paleta OKLCH com APCA): https://github.com/evilmartians/harmony
- Juvo (design system sobre a paleta Harmony, em React e Tailwind): https://github.com/kripod/juvo
- Radix Colors (escalas acessíveis): https://radix-ui.com/colors
- Open Color (paleta open source para interfaces, usada pelo GitLab): https://about.gitlab.com/blog/polishing-gitlabs-ui-a-new-color-system/
- Windmill Dashboard (painel acessível com tema claro e escuro): https://github.com/nelmfinda/windmill-dashboard
- Tabler (painel responsivo sobre Bootstrap): https://github.com/pisyek/tabler
- Primer Prism (ferramenta de cores usada pelo GitHub): https://github.blog/2022-06-14-accelerating-github-theme-creation-with-color-tooling

### 18.7 Validação

- Testar cada tela com pelo menos dois ou três operadores reais, em tarefas definidas (ex.: localizar uma LPN e registrar uma bipagem).
- Testar o coletor no dispositivo Zebra real, com a luz do galpão.
- Registrar os achados como ajustes da versão seguinte.
