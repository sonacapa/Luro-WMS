# LuRo WMS

WMS para armazém alfandegado operado em modelo 3PL.

- **Spec completa:** [docs/SPEC_WMS_ALFANDEGADO_v2.md](docs/SPEC_WMS_ALFANDEGADO_v2.md) (versão 3.0 do documento, status: rascunho para validação com a operação)
- **Mockup do painel (mapa 2D):** [prototype/luro_mapa_v2.svg](prototype/luro_mapa_v2.svg)

## Componentes

| Pasta | Conteúdo |
|---|---|
| `apps/api` | REST, WebSocket, RBAC, worker de outbox (Node com Express 5, ADR 0008) |
| `apps/collector-pwa` | Vazio. Reservado para a fila offline do coletor (IndexedDB e Service Worker). As telas do coletor estão em `apps/map-dashboard` |
| `apps/map-dashboard` | Painel desktop e modo TV: mapa 2D, mapa 3D (sprint 8), editor de layout |
| `db/migrations` | V001 a V039 (SQL puro, aplicado pelo `npm run db:migrate` local e pelo histórico do Supabase na nuvem) |
| `db/seed` | Dados fictícios apenas |
| `db/tests` | Testes pgTAP |
| `packages/contracts` | OpenAPI e tipos compartilhados |
| `packages/labels` | Geração de etiquetas ZPL |
| `docs/decisions` | ADRs, uma decisão por arquivo |
| `docs/compliance` | RIPD, LIA, registro de operações de tratamento (LGPD) |
| `infra` | docker-compose (PostgreSQL local, API, painel) |

## Como rodar (desenvolvimento local)

Pré-requisito: Node 20 ou mais novo. O PostgreSQL 17 vem embutido via npm (não precisa instalar nada no sistema).

```bash
npm install            # instala todos os workspaces
npm run db:start      # sobe o PostgreSQL na porta 5433 (deixe este terminal aberto)
npm run db:migrate    # aplica V001 a V039
npm run db:seed       # dados fictícios e usuários de teste
npm run db:test       # testes de integridade do banco
npm run db:cenario    # remessa fictícia nova: um contêiner em cada etapa da desova, travas, avarias e agendamentos
npm run api:test      # testes de autenticação da API
npm run api:dev       # API em http://127.0.0.1:3000
npm run dashboard:dev # painel em http://127.0.0.1:5173
```

O `db:seed` também carrega o cenário operacional (`db/seed/seed_operacao.sql`): 33 unidades (etiquetas L80000xxxx) em estoque, desova em andamento, 12 agendamentos (AGD-OPS-*) em todos os estados (esperando no terminal, carregando, conferido, não apareceu, retido, cancelado) e 4 travas ativas. Os horários são relativos à hora da carga.

### Fluxo da desova

1. **BLs:** a documentação ou a coordenação registra o contêiner (lacres manifestados e BLs). O sistema gera um lote de 7 dígitos por BL, que nunca se repete, e a carga consolidada é registrada já com os BLs house. A documentação de importação confere e libera em "Agendamento de desova"; só então o contêiner aparece para o conferente. O conferente gera e imprime as etiquetas.
2. **Lacre:** o conferente informa o lacre que está no contêiner sem ver o manifestado (a API nem envia o número a ele), e o sistema compara. Divergente trava até a coordenação liberar com o fiscal. O rompimento só é aceito com todos os BLs etiquetados.
3. **Conferir:** o conferente fotografa o contêiner cheio e a cada retirada, até o vazio. Ao bipar a etiqueta, o conferente vê o BL e o lote, aponta a embalagem, os volumes (padrão 1) e a situação (padrão Normal). Avaria exige foto, motivo, peso e medidas, e só assim vai para a quadra. Carga não identificada deixa o lote pendente até a coordenação regularizar. Só etiqueta registrada pode ser endereçada.
4. **Vistoria:** 7 pontos do contêiner vazio, cada um com resposta e foto. A coordenação fecha a desova.

As fotos ficam no próprio banco (`devanning_photos`).

Para testar sem mexer no banco de desenvolvimento, crie uma cópia e aponte `LURO_DB_NAME` para ela.

Usuários de teste (senha `Luro@Dev2026`, só para desenvolvimento): `admin.dev`, `gestor.dev`, `coord.dev`, `operador.dev`, `coletor.dev`.

Stack (ADR 0008): PostgreSQL 17 + API Express 5 + painel React 19 com Vite. Tudo em JavaScript ESM.

Já existem a troca da própria senha (inclusive vencida, na tela de login) e a redefinição pelo ADM. A sessão fica no `sessionStorage`: resiste ao recarregar e some ao fechar a aba. Ainda não implementado: recuperação de senha pelo próprio usuário (seção 12.2), limitação de taxa nos endpoints (seção 12) e TLS.

### Painel: menu, cores e apresentação

- **Menu e permissões:** `apps/map-dashboard/src/navegacao.js` é a lista única. Menu lateral no computador e no tablet (fixo ou recolhido), barra embaixo no celular.
- **Cores:** variáveis no começo de `src/styles/global.css`; as situações usam as classes `selo--*` (verde pronto, azul em andamento, amarelo atenção, vermelho bloqueado).
- **Agendamento:** o intervalo entre dois veículos na mesma doca é `INTERVALO_DOCA_MIN` (60 minutos) em `apps/api/src/agendamentos/service.js`. Só carga com agendamento ativo pode ser separada.
- **Vídeo:** `public/apresentacao/luro-wms.mp4`. Se trocar o arquivo, ajuste as partes em `src/utils/video.js`. Os arquivos dessa pasta abrem sem login: não coloque dado real.

## Publicação (Vercel)

- A produção é o projeto Vercel `luro-wms` (https://luro-wms.vercel.app), configurado em `vercel.json`: build com `npm ci && npm run build -w apps/map-dashboard`, painel em `apps/map-dashboard/dist` e a API em `api/index.js` (função serverless em `/api/v1`).
- Cada push na `main` publica sozinho. Cada branch gera uma prévia.
- Banco da nuvem: Supabase `luro-wms`. A ordem segura é: branch, prévia da Vercel, migrações no Supabase, depois `main`. O código novo quebra sem as colunas novas.
- Os usuários `*.dev` não devem existir na nuvem. Os dados de exemplo entram com `SELECT fn_criar_cenario_exemplo()` no Supabase.

## Próximos passos

1. **Sprint S0:** responder as decisões ainda em aberto (seção 16 da spec) e registrar as ADRs.
2. **Sprint S1:** migrações (V001 a V039 já aplicadas localmente), seed e testes de integridade.
3. Decisão que ainda trava o início: equipamentos (item 15). Regimes, stack, dono do YARD, etiqueta e coletor (tablet com Android 8 ou mais novo e leitor Bluetooth em modo teclado) estão decididos (ADRs 0007 a 0011).

## Pendências fora do código

- Verificação de marca "LuRo WMS" no INPI (classes 9, 42 e 39) antes de uso público.
- Logo oficial: a spec aponta `branding/luro_wms_logo.svg`, mas o arquivo recebido é o mockup do painel. O logo precisa ser criado.
- Definir o DPO e validar a base legal e o RIPD com o jurídico.

## Regras do repositório

- Nenhuma credencial ou dado real de pátio, cliente ou motorista em seeds.
- Nunca editar uma migração já aplicada.
- `.env`, fila local e exportações ficam fora do git (ver `.gitignore`).

## Etiquetas (padrão único)

Toda etiqueta de carga segue o padrão `L` + 9 dígitos (ex.: `L000000013`), impresso em Code 128 e em QR Code (ADR 0010) e gerado pelo banco a partir de uma sequência única (`lpn_desova_seq`) que nunca reaproveita número. O banco recusa qualquer código fora do padrão (`chk_lpn_padrao`).

O fluxo é: **desova** (a etiqueta nasce) → **estoque** (endereçamento) → **agendamento** do cliente → **separação** (Heap) → **carregamento** → **expedição**. O mesmo código é bipado em todas as etapas, e o módulo Rastreio mostra a origem (contêiner, BL master/house) e o carregamento.

Dados fictícios: as cargas de exemplo ganham uma desova de origem fictícia (`fn_origem_desova_exemplo`, contêineres `EXMU…`, BL `MBL-EX-…`). Códigos antigos ficam em `inventory_units.lpn_anterior`.
