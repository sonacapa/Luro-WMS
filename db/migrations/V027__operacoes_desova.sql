-- V027: operações do coletor na desova (gerar etiqueta, divergência e conferência de lacre), com replay seguro.
ALTER TABLE collector_operations DROP CONSTRAINT IF EXISTS collector_operations_operation_check;
ALTER TABLE collector_operations ADD CONSTRAINT collector_operations_operation_check
    CHECK (operation IN ('CARREGAMENTO','CHEGADA','INICIO_CARREGAMENTO','COLETA_ETIQUETA','SEPARACAO','ENDERECAMENTO','TRANSFERENCIA',
                         'DESOVA_ETIQUETA','DESOVA_DIVERGENCIA','DESOVA_LACRE'));
