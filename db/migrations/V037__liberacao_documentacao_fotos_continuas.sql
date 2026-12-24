-- V037: a documentação de importação libera e agenda a desova; só então o contêiner aparece para o conferente.
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_role_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_role_check
    CHECK (role IN ('COLETOR','OPERADOR','COORDENADOR','ADMIN','AUDITOR','GESTOR','GESTOR_TV','DOCUMENTACAO'));

-- Fotos contínuas da desova, do contêiner cheio ao vazio: etapa e volumes já conferidos no momento da foto, e o que saiu.
ALTER TABLE devanning_photos
    ADD COLUMN stage       VARCHAR(8) CHECK (stage IN ('CHEIO', 'PARCIAL', 'VAZIO')),
    ADD COLUMN volumes_out INTEGER CHECK (volumes_out >= 0),
    ADD COLUMN notes       TEXT;
