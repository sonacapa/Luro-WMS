# Deploy no Render (com banco no Supabase)

Serviço único: a API Node serve o painel compilado na mesma origem (`/api/v1` e as telas).
Banco: projeto Supabase `luro-wms` (região sa-east-1), com as migrações V001 a V017 já aplicadas.

## 1. Pegar a conexão do Supabase
1. Supabase > projeto `luro-wms` > Project Settings > Database.
2. Redefinir a senha do banco (ela não é mostrada depois de criada) e guardá-la num gerenciador de senhas.
3. Copiar a string do **Session pooler** (porta 5432). Ela tem o formato
   `postgresql://postgres.<ref>:<SENHA>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`.

Essa string é segredo: não colar no chat nem no código. Só vai para a variável do Render.

## 2. Criar o serviço no Render
1. Render > New > Blueprint > conectar o repositório `sonacapa/Luro-WMS`.
2. O Render lê o `render.yaml`. Preencher `LURO_DATABASE_URL` com a string do passo 1.
3. Deploy. A saúde do serviço é checada em `/api/v1/tv/kpis/today`.

## 3. Criar o primeiro administrador (uma vez)
Com a mesma string do Supabase, no computador:

```
LURO_DATABASE_URL="postgresql://..." LURO_ADMIN_LOGIN="ronaldo" LURO_ADMIN_NAME="Ronaldo" LURO_ADMIN_PASSWORD="<senha forte, 10+ caracteres>" node infra/db/criar-admin.mjs
```

O administrador é obrigado a trocar a senha no primeiro acesso. Os usuários de desenvolvimento
(`*.dev`, criados por `npm run db:seed`) **não** devem ser criados em produção.

## Limites conhecidos
- O plano gratuito do Render dorme após inatividade; a primeira abertura demora.
- Os dados do exemplo (armazém de 4.992 posições e estoque) não são enviados ao Supabase automaticamente.
  Para gerar o exemplo em produção, entrar como ADM e usar "Criar armazém de exemplo" e "Gerar estoque de exemplo".
- A verificação do certificado do Supabase está desligada (`rejectUnauthorized: false`). Trocar por um certificado CA quando houver tempo.
