# ADR 0002: Editor de layout de terceiros (warehouse_layout_editor)

- **Status:** aceita, com limitações (integração parcial)
- **Data:** dez/2026

## Contexto

O editor de layout feito por formulários era difícil de usar. A pesquisa no GitHub não achou projeto com avaliação alta para reaproveitar. O melhor candidato foi o **Stegocode/warehouse_layout_editor** (MIT, 6 estrelas, atualizado em dez/2026): editor 2D/3D em JavaScript puro, com zonas, fileiras de racks, níveis e exportação em JSON.

## Decisão

- Copiar o código sem alterações para `apps/map-dashboard/public/layout-editor/`, no commit `a7d8bb540134fae71ed35fdd8cb4f19dc13f4629`, com a licença MIT e o aviso de origem (`NOTICE.md`).
- Coordenador e admin editam por esse editor, dentro da tela Layout do painel (iframe). Os outros perfis veem o mapa somente leitura, vindo da API.
- Os testes do editor (114) ficam em `apps/map-dashboard/test/vendor-layout-editor/` e passam na cópia.

## Limitações conhecidas

1. **O layout fica no navegador** (`localStorage`), não no PostgreSQL. A API e as tabelas de layout (V003, V009) continuam válidas, mas o editor não grava nelas. Duas fontes de verdade até a integração.
2. **Formato de endereço diferente:** o editor gera `{fileira}-{coluna:02d}-{nível}` (padrão HomeSource). O sistema usa `RUA-RACK-Nxx-Pxx` (spec, seção 3.1).
3. **Modelo diferente:** o editor usa fileiras com colunas e alturas por nível. O banco usa racks com níveis e posições, e a geração de posições (V009) não sabe ler esse formato.
4. **Sem publicação de versão:** o botão "Publicar versão" saiu da tela. A função `fn_publish_layout` e a rota `/layout/publish` existem, mas nada chama.
5. **Dados de exemplo:** o editor começa com `default_layout.json` (layout de exemplo de outro projeto). Não representa o armazém real.

## Próximo passo para fechar a integração

Usar o JSON exportado pelo editor como formato de troca: uma rota `POST /layout/import` converte o JSON das fileiras em racks e posições no banco, e `GET /layout/export` faz o caminho inverso. Ou decidir que o banco passa a guardar o JSON do editor como documento de versão (`layout_versions.snapshot`).

## Riscos

- Código de terceiros roda no mesmo domínio do painel. Foi checado: sem chamadas externas no código do editor, sem `eval`, e a única requisição é buscar o layout padrão local. Atualizações do upstream devem passar por essa checagem de novo.
- Projeto de um único mantenedor e com pouca tração. Se for abandonado, a cópia local continua utilizável, mas sem correções.

## Atualização (dez/2026): base adaptada

O editor passou a ser uma adaptação da base, em português e com ferramentas simples (rua com nome, prateleira com nome, posições e níveis, arrastar, girar e encostar na rua). O código de 3D, calibração e tipos de rack foi removido. Ver `apps/map-dashboard/public/layout-editor/NOTICE.md`.

**Atualização (dez/2026): ligado à API.** O editor abre o último layout salvo no banco (`GET /layout/atual`) e grava com o botão Salvar layout (`POST /layout/salvar`), que guarda uma versão em `layout_versions`. Também exporta e importa o JSON pelo cartão "Arquivo do layout". Importar só põe o layout no editor; quem grava no banco é o Salvar layout. O `localStorage` continua como cópia local.

Limitação 1 resolvida. As limitações 2 a 5 continuam valendo.

Pendente: o coordenador abre o editor, mas só o ADM grava no banco (`LAYOUT_EDITORS = ['ADMIN']` no servidor).

## Atualização (26/12/2026)

O editor de desenho livre saiu. O layout passou a ser montado por corredores em `src/screens/EditorLayout.jsx`, com o mesmo mapa 2D e 3D da tela Mapa do armazém. Da base ficaram só `src/layout/geo.js` e `src/layout/model.js`.
