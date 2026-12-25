# 0008: stack da API e do banco

**Status:** aceita (dezembro de 2026)

## Contexto

A spec deixava em aberto se a API seria Node ou FastAPI, e se o PostgreSQL seria gerenciado ou próprio (seção 16, item 8).

## Decisão

- **API:** Node com Express 5, em JavaScript ESM. Já roda na Vercel (`api/index.js`) e tem 183 testes passando.
- **Banco:** PostgreSQL gerenciado pelo Supabase (projeto `luro-wms`, região sa-east-1). Localmente, PostgreSQL 17 embutido pelo npm.

## Consequências

- Não há migração para FastAPI no horizonte. Se a equipe preferir Python, isso vira uma decisão nova, com ADR própria.
- As migrações continuam em SQL puro, numeradas de V001 em diante. Nenhuma migração já aplicada é editada.
