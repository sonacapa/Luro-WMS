# Editor de layout (base de terceiros, adaptada)

Este editor foi escrito a partir de ideias e do modelo do projeto **warehouse_layout_editor**, de Scott Tegenfeldt, sob licença MIT (ver `LICENSE-warehouse-layout-editor.txt`).

- Repositório de origem: https://github.com/Stegocode/warehouse_layout_editor
- Commit de referência: a7d8bb540134fae71ed35fdd8cb4f19dc13f4629

## O que mudou em relação à base

- Interface e textos em português, com ferramentas simples: desenhar rua, colocar prateleira, selecionar e mover.
- Prateleira com nome, posições, níveis, largura e profundidade. Encosta na rua, do lado esquerdo ou direito.
- Rotação exata, em graus, com botões de giro. Encaixe na grade de 0,5 m.
- Removidos: 3D, calibração de imagem, tipos de rack, categorias, veículos e tempos de permanência.
- Modelo próprio (`js/model.js`, `js/geo.js`), com testes em `apps/map-dashboard/test/editor/`.

Código do editor (`js/app.js`, `js/geo.js`, `js/model.js`, `css/editor.css`, `index.html`) é do projeto LuRo WMS, derivado da base acima. Ao alterar, registre aqui.

## Vista 3D

O editor só desenha em 2D. O 3D é o mesmo do mapa do armazém (`src/screens/mapa/`): o painel pede ao editor as posições do desenho atual por mensagem (`luro:pedir-posicoes`) e mostra, mesmo antes de salvar.
