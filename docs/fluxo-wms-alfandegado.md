# Fluxograma completo: WMS Alfandegado de Importação

Conformidade: Portaria RFB nº 143/2022, Portaria Coana nº 72/2022, Portal Único Siscomex (API-Recintos), OEA e LGPD (Lei nº 13.709/2018).

Escopo: operação exclusiva de Armazém (Warehouse / Importação), desacoplada do YARD via eventos de integração.

---

## 1. Fronteira YARD × WMS (contrato de 6 eventos)

O WMS não gerencia portaria, balança rodoviária nem pilha de contêineres no pátio. A integração ocorre exclusivamente por meio destes 6 eventos:

| # | Direção | Evento | Papel no ciclo |
|---|---------|--------|----------------|
| 1 | YARD → WMS | `unidade_liberada_doca` | Contêiner CHEIO (ou Caminhão DTA de Entrada) encostado na Doca X. |
| 2 | WMS → YARD | `unidade_desovada_vazia` | Contêiner mudou de CHEIO → VAZIO após vistoria de 7 pontos (ou caminhão DTA descarregado). |
| 3 | YARD → WMS | `veiculo_chegou_terminal` | Veículo agendado deu check-in na portaria (NO_TERMINAL). |
| 4 | WMS → YARD | `veiculo_liberado_gate_out` | 100% carregado na doca, NF-e/DTA+Lacre validados e carregamento-lotes enfileirado. |
| 5 | YARD → WMS | `veiculo_gateout_rejeitado` | (Exceção) Balança de saída acusou divergência ou bloqueio na portaria → caminhão retorna à doca. |
| 6 | YARD → WMS | `veiculo_gateout_confirmado` | Caminhão cruzou a cancela → baixa definitiva do estoque ativo para Histórico Imutável. |

## 2. Fluxograma ponta a ponta (Mermaid)

```mermaid
flowchart TD
    %% =========================================================================
    %% 1. RECEBIMENTO E PRÉ-VALIDAÇÃO
    %% =========================================================================
    subgraph E1 ["1. RECEBIMENTO NA DOCA E CHECAGEM PRÉ-DESOVA"]
        Y1["YARD → WMS: unidade_liberada_doca\n(Contêiner CHEIO ou Caminhão DTA Entrada)"] --> S1{"Trâmites Alfândega OK +\nCâmera RFB da Doca ONLINE?"}
        S1 -- "NÃO" --> S2["BLOQUEADO NA ENTRADA\nAguarda liberação RFB ou troca para doca com câmera ON"]
        S2 --> S1
        S1 -- "SIM" --> S3["Liberado na fila de Recebimento do Coletor RF"]
    end

    %% =========================================================================
    %% 2. DESOVA / DESCARGA, PAUSA, LOTES, MADEIRA E VISTORIA 7 PONTOS
    %% =========================================================================
    subgraph E2 ["2. DESOVA / DESCARGA, LOTES E VISTORIA 7 PONTOS (COLETOR RF)"]
        S3 --> D1["Coletor: Bipa Doca + Unidade + Lacres + Fotos Iniciais\n(Lacre divergente → Trava + Supervisor)"]
        D1 --> D2["Seleciona 1 BL/CE (REGRA: 1 LPN = 1 Lote = 1 BL)\nConfere Qtd, Peso e Embalagem de Madeira (NIMF-15 / MAPA)"]
        D2 --> D3["Imprime e bipa Etiqueta LPN\n(Avaria/Falta/Acréscimo → Fotos + Termo + avaria-extravio-lote)\n(Acréscimo ou Peso fora ±5% → Bloqueio automático)"]
        D3 --> D4{"Precisa pausar\nvirada de turno / chuva?"}
        D4 -- "SIM" --> D5["Status: DESOVA_PAUSADA\nAplica Lacre Provisório + Foto\n(Ao retomar, confere lacre provisório)"]
        D5 --> D2
        D4 -- "NÃO" --> D6{"100% dos BLs\nconferidos?"}
        D6 -- "NÃO" --> D2
        D6 -- "SIM" --> D7{"Origem é\nContêiner?"}
        D7 -- "SIM" --> D8["OBRIGATÓRIO: Vistoria de 7 Pontos do Contêiner Vazio\n(Checklist + Fotos dos 7 pontos)\nUnidade muda: CHEIO → VAZIO"]
        D7 -- "NÃO (Caminhão DTA)" --> D9["Foto carroceria vazia"]
        D8 --> D10["Finaliza Desova → API-Recintos: geracao-lotes\nWMS → YARD: unidade_desovada_vazia"]
        D9 --> D10
    end

    %% =========================================================================
    %% 3. ARMAZENAGEM E GESTÃO DE CUSTÓDIA (ESTOQUE ATIVO)
    %% =========================================================================
    subgraph E3 ["3. ARMAZENAGEM E CUSTÓDIA NO ARMAZÉM (ESTOQUE ATIVO)"]
        D10 --> A1["Coletor: Putaway (LPN + Endereço + Dígito Verificador)\nValida Matriz IMO / Temperatura / Zona Avaria ou FMA\nAPI-Recintos: armazenamento-lote"]
        A1 --> A2["Gestão de Estoque Ativo:\n• Remanejamento interno (novo armazenamento-lote)\n• Reimpressão auditada de LPN / Inventário cíclico\n• Vistorias e Amostras (conferencia-fisica)\n• Serviços Acessórios (Etiquetagem/IPI/Reembalagem)\n• Avaria Interna (avaria-extravio-lote)\n• Relógio de Abandono (60/75/85/90 dias)\n• Bloqueio Aduaneiro (API-Recintos) vs. Financeiro (Interno)"]
    end

    %% =========================================================================
    %% 4. CADASTRO E AGENDAMENTO (DI/DUIMP, DTA OU PERDIMENTO)
    %% =========================================================================
    subgraph E4 ["4. CADASTRO DE TRANSPORTADORA E AGENDAMENTO"]
        A2 --> G1{"Lote tem ZERO bloqueios\n(Aduaneiro + Financeiro) e\nRegime de Saída OK?"}
        G1 -- "NÃO" --> G2["AGENDAMENTO PROIBIDO\n(Mostra motivo exato da pendência)"]
        G1 -- "SIM:\n• DI/DUIMP + CI + ICMS + Anuentes\n• DTA Autorizada\n• Ofício Perdimento RFB" --> G3["Valida Cadastro: Transportadora (RNTRC),\nMotorista (CPF/CNH vigente) e Frota (Placas/PBT)\nVincula NF-e / Remessa Parcelada (se DI/DUIMP)"]
        G3 --> G4["Cria Ordem de Carregamento + Janela\nStatus Ordem: AGENDADA | Separação: NAO_SEPARADA"]
    end

    %% =========================================================================
    %% 5. VISUALIZAÇÃO DE AGENDAMENTOS E SEPARAÇÃO
    %% =========================================================================
    subgraph E5 ["5. PAINEL DE AGENDAMENTOS E SEPARAÇÃO (PICKING)"]
        G4 --> P1["Painel de Agendamentos controla fila e separação\n(NAO_SEPARADA / PARCIAL / SEPARADA)"]
        P1 --> P2["Coletor: Separação antecipada opcional\nSe retirada parcial → Fraciona LPN-Mãe em LPN-Filha\n(Imprime e bipa LPN-Filha → move para Staging)"]
    end

    %% =========================================================================
    %% 6. CHEGADA DO VEÍCULO E CARREGAMENTO 100%
    %% =========================================================================
    subgraph E6 ["6. ENTRADA DO VEÍCULO E CARREGAMENTO 100%"]
        Y2["YARD → WMS: veiculo_chegou_terminal\n(Status Ordem: NO_TERMINAL)"] --> C1
        P2 --> C1["Chama veículo para Doca (com carga separada ou buscando na hora)\nInspeção da carroceria vazia + Foto"]
        C1 --> C2["Coletor na Doca: Bipa Doca + Placas + LPN por LPN"]
        C2 --> C3{"REVALIDAÇÃO EM TEMPO REAL:\nCaiu FMA / Bloqueio novo\nou Veículo Recusado / No-Show?"}
        C3 -- "SIM" --> REV["HARD-STOP NO COLETOR\nPutaway Reverso (Staging/Doca → Rua ou Área Retenção)\nAPI-Recintos: armazenamento-lote"]
        C3 -- "NÃO" --> C4{"100% da Qtd Prevista bipada?\n(Nada deixado para trás)"}
        C4 -- "NÃO" --> C2
        C4 -- "SIM" --> C5{"Regime de Saída\né DTA?"}
        C5 -- "SIM (DTA)" --> C6["OBRIGATÓRIO: Bipar Lacre DTA\n+ Foto veículo lacrado"]
        C5 -- "NÃO (DI/DUIMP/Perd.)" --> C7["Foto carga estivada\n(Sem exigência de lacre RFB)"]
        C6 --> F1
        C7 --> F1
    end

    %% =========================================================================
    %% 7. GATE-OUT, EXCEÇÃO DE BALANÇA E BAIXA PARA HISTÓRICO
    %% =========================================================================
    subgraph E7 ["7. GATE-OUT, CONTROLE DE BALANÇA E BAIXA PARA HISTÓRICO"]
        F1["Finaliza Carregamento\nAPI-Recintos: carregamento-lotes\nStatus Carga: CARREGADA_EM_TRANSITO_SAIDA"] --> F2["WMS → YARD: veiculo_liberado_gate_out"]
        F2 --> F3{"Resultado do Gate-Out\nno YARD (Balança + Portaria)?"}
        F3 -- "YARD → WMS:\nveiculo_gateout_rejeitado" --> F4["Veículo retorna à Doca para recontagem\nSe retirar carga → Estorno + Putaway Reverso\n+ Retificação API-Recintos (tipoOperacao = R)"]
        F4 --> C2
        F3 -- "YARD → WMS:\nveiculo_gateout_confirmado" --> F5["BAIXA DEFINITIVA NO WMS\nSai do ESTOQUE ATIVO (Saldo = 0)\nPermanece apenas no HISTÓRICO IMUTÁVEL (Guarda 5+ anos RFB)"]
    end
```

## 3. Regras de ouro e travas obrigatórias

- **Câmera ativa na desova:** o coletor RF bloqueia o início da desova se a câmera RFB vinculada à doca estiver offline.
- **Anti-mistura (1 LPN = 1 Lote = 1 BL):** nunca é permitido misturar dois BLs ou dois Lotes na mesma etiqueta/LPN.
- **Vistoria de 7 pontos (CHEIO → VAZIO):** contêineres só mudam de CHEIO para VAZIO após 100% dos BLs desovados e registro fotográfico dos 7 pontos internos/externos.
- **Dupla checagem de bloqueios (FMA):** trava no agendamento (só agenda lote sem nenhum bloqueio aduaneiro ou financeiro) e nova validação em tempo real a cada LPN bipada no carregamento.
- **Lacre exclusivo para DTA:** obrigatório bipar lacre + foto do veículo lacrado somente em saídas sob regime DTA. Saídas por DI/DUIMP não exigem lacre RFB.
- **Carregamento 100%:** o coletor bloqueia o encerramento enquanto Qtd Bipada < Qtd Prevista.
- **API-Recintos e imutabilidade:** transmissão assíncrona via fila persistente (Outbox) com contingência offline, sincronismo NTP, proibição de DELETE (correções apenas via `tipoOperacao = "R"`) e baixa definitiva do estoque ativo para histórico imutável (mínimo 5 anos) apenas após `veiculo_gateout_confirmado`.

## Situação aduaneira e travas do terminal (V041 e V042)

Regime, documento, situação e trava são coisas separadas.

- **Situação informada pela documentação ou pelo administrador, por lote:** aguardando despacho, em despacho, com exigência, entreposto, desembaraçada, trânsito autorizado.
- **Calculada pelo sistema:** bloqueada (tem trava), liberada (a Receita liberou e não há trava) e agendada.
- Com a situação informada, só desembaraçada e trânsito autorizado podem ser agendadas, separadas, carregadas e fechadas. Lote sem situação informada segue como antes.
- **Documentos:** DUIMP, DI, DSI, DUI, DTA, DTAS, DTC, DTT, MIC-DTA e TIF-DTA. DTAS e DUI ficam como aparecem na Microled; não foram achados na norma.
- **Travas do lote inteiro:** falta de pagamento, frete, ICMS, AFRMM e abandono (FMA). Só o administrador tira, com comprovante. Impedem a saída, não a mudança de posição.
- **Prazo de abandono (Decreto 6.759/2009, art. 642):** 90 dias da descarga na zona primária; 75 + 45 dias da entrada na zona secundária; 60 dias com o despacho parado; no entreposto, a validade do regime e depois mais 45 dias. Avisa com 30 dias. A contagem é só um aviso e precisa ser validada por despachante ou jurídico.
- **No mapa:** a posição mostra a situação do lote, o prazo, as travas, a avaria com foto, peso e medidas, os dados da carga e onde está o resto do lote. As outras posições do lote ganham contorno vermelho em 2D e 3D, e as cargas de outros lotes somem em 2D e viram uma maquete clara em 3D, até tocar fora ou em Mostrar tudo. Avaria tem cor e filtro próprios.

## Agendamento do lote inteiro

O cliente agenda o lote inteiro. Se uma etiqueta do lote está travada, sem conferência ou em outro carregamento, o lote não pode ser escolhido e a tela diz quantas e por quê. O que já saiu não conta. O total de volumes do lote aparece no mapa, no coletor, no rastreio, na situação da carga e no agendamento.

## Carga avariada sai com o termo de avaria de origem

Quem emite é o terminal: o termo não leva o nome do sistema. Ele vai com o motorista para o cliente saber que a avaria veio no contêiner e foi identificada na desova, não na armazenagem nem no transporte. A avariada com registro completo sai junto com o lote. Na separação e no carregamento aparece só um alerta no lote, com a opção de ver e imprimir; nada é impedido. É uma folha por lote, porque cada cliente recebe só o que é dele. Avaria identificada no armazém não é de origem e aparece numa parte separada do termo.

O nome, o CNPJ, o endereço e o logo no topo do termo vêm da tela **Dados do terminal**, que só o administrador altera. Sem eles, o termo traz um espaço para o carimbo. Assim cada empresa que usa o sistema emite o termo com a própria identificação.

## Registro de ações e relatórios

O registro de ações abre em branco e só traz dados depois de informar a data de início e a de término. A planilha leva tudo o que o filtro alcança, até 10 mil ações.

Em **Relatórios** a pessoa escolhe o assunto, as colunas, o período e os filtros, em lista ou em resumo com quantidade, soma e gráfico. As colunas possíveis ficam em `apps/api/src/relatorios/assuntos.js`: o SQL nunca vem da tela, a consulta é só de leitura, e senhas, sessões e fotos não entram. Acesso: coordenador, administrador, auditor e gestor.

## Doca na liberação e reimpressão de etiqueta

O agendamento não prende doca. Quando o veículo está no terminal, a coordenação libera de um destes jeitos: **automática** (primeira doca livre, sem veículo e sem contêiner em desova), **escolher doca** ou **sem doca**. Antes de começar a carregar dá para trocar. As docas são cadastradas em Configurações, Docas, cada uma para **carregamento**, **desova** ou **mista**; sem nenhuma cadastrada, o terminal libera sem doca. Carregamento e desova ficam em abas separadas, cada uma só com as suas docas. Doca com veículo ou contêiner não pode ser excluída.

Etiqueta perdida ou danificada se reimprime em Etiquetas, Reimprimir: uma, algumas ou todas do lote. O código não muda, a etiqueta sai com o número da via, e o motivo e a pessoa ficam na trilha.
