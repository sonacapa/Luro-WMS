-- V041: travas próprias para o que antes só cabia em "Comercial". Valor novo de enum não pode ser usado na mesma transação: a tabela vem na V042.
ALTER TYPE lock_type ADD VALUE IF NOT EXISTS 'BLOQ_PAGAMENTO';
ALTER TYPE lock_type ADD VALUE IF NOT EXISTS 'BLOQ_FRETE';
ALTER TYPE lock_type ADD VALUE IF NOT EXISTS 'BLOQ_ICMS';
ALTER TYPE lock_type ADD VALUE IF NOT EXISTS 'BLOQ_AFRMM';
ALTER TYPE lock_type ADD VALUE IF NOT EXISTS 'BLOQ_FMA';
