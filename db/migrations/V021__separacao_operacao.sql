-- V021: operação de separação do coletor (tirar a carga da prateleira e levar para a área de separação).
ALTER TABLE collector_operations DROP CONSTRAINT IF EXISTS collector_operations_operation_check;
ALTER TABLE collector_operations ADD CONSTRAINT collector_operations_operation_check
    CHECK (operation IN ('CARREGAMENTO','CHEGADA','INICIO_CARREGAMENTO','COLETA_ETIQUETA','SEPARACAO','ENDERECAMENTO','TRANSFERENCIA'));
