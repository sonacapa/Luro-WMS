# ADR 0001: Operação por quantidade, sem volume (m³)

- **Status:** aceita (decisão do cliente, dez/2026)
- **Substitui:** regra R-13 e a seção 5.7.1 da spec v2, na parte de volume

## Contexto

A spec v2 trata o volume (m³) como indicador de lote: cada unidade tem `volume_m3`, o painel TV mostra "volume a carregar" e "volume carregado", e a regra R-13 exige volume para entrar em lote. O cliente confirmou que o sistema não usa metro cúbico: a operação é baseada só em quantidade.

## Decisão

- Nenhuma funcionalidade nova usa volume (m³). Lote, carregamento, painel e indicadores trabalham com **quantidade** de unidades (UN).
- R-13 (volume obrigatório em lote) não se aplica.
- A pergunta 13 da seção 16 (unidade da quantidade do lote) fica respondida: **UN**.

## Pendente (para trocar depois, a pedido do cliente)

- Remover `volume_m3` de `inventory_units` e as colunas de volume do lote (V004, V008).
- Trocar o bloco de volume do endpoint `GET /tv/kpis/today` e da tela do TV (`volumeAgendado`, `volumeCarregado`, percentual de volume) por indicador de quantidade.
- Remover os campos de volume da seed (`db/seed/seed_operacao.sql`) e dos testes de volume (`db/tests/005_tv_kpis.sql`).

Até essa troca, os campos de volume continuam existindo no banco, mas não devem ser usados em código novo.
