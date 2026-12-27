// Nome de cada ação gravada no registro, para as telas de rastreio e de registro de ações.
export const ACOES = {
  LOGIN_OK: 'Entrou no sistema', LOGIN_FAILED: 'Tentativa de entrada negada', LOGIN_BLOQUEADO: 'Entrada bloqueada', LOGIN_SENHA_VENCIDA: 'Entrada com senha vencida', LOGOUT: 'Saiu do sistema',
  USUARIO_CRIADO: 'Usuário criado', USUARIO_ATUALIZADO: 'Usuário alterado', USUARIO_DESATIVADO: 'Usuário desativado', SENHA_REDEFINIDA: 'Senha redefinida', SENHA_TROCADA: 'Senha trocada',
  DESOVA_CRIADA: 'Contêiner registrado', DOCUMENTO_CONFIRMADO: 'Desova liberada pela documentação', LIBERACAO_RETIRADA: 'Liberação da desova retirada', BL_DESCONSOLIDADO: 'BL desconsolidado',
  LACRE_INTEGRO: 'Lacre conferido: confere', LACRE_DIVERGENTE: 'Lacre conferido: divergente', LACRE_ROMPIDO: 'Lacre conferido: já rompido', LACRE_AUSENTE: 'Lacre conferido: ausente',
  LACRE_LIBERADO: 'Lacre liberado com ciência do fiscal', LACRE_ROMPIDO_PARA_DESOVA: 'Lacre rompido para a desova', FOTO_DESOVA: 'Foto tirada', VISTORIA_PONTO: 'Ponto da vistoria respondido',
  DIVERGENCIA_FALTA: 'Falta registrada', DIVERGENCIA_SOBRA: 'Sobra registrada', DIVERGENCIA_AVARIA: 'Avaria registrada', DIVERGENCIA_CANCELADA: 'Ocorrência desfeita', AVARIA_MEDIDA: 'Avaria medida e pesada',
  LOTE_PENDENTE: 'Lote ficou pendente', LOTE_REGULARIZADO: 'Lote regularizado', DESOVA_FECHADA: 'Desova fechada', DESOVA_STATUS_REVERTIDO: 'Status da desova voltou',
  ETIQUETA_GERADA_DESOVA: 'Gerada na desova', ETIQUETA_CONFERIDA_DESOVA: 'Conferida na desova', ETIQUETA_CANCELADA_DESOVA: 'Cancelada na desova',
  ETIQUETA_GERADA_NA_TROCA: 'Gerada na troca', ETIQUETA_DIVIDIDA_NA_TROCA: 'Dividida na troca',
  AVARIA_NO_ARMAZEM: 'Avaria registrada no armazém', AVARIADOS_SEPARADOS: 'Volumes avariados separados', ETIQUETA_GERADA_PARA_AVARIA: 'Gerada para os avariados',
  ETIQUETA_SEPARADA: 'Separada (Heap)', ETIQUETA_COLETADA: 'Coletada no carregamento', ENDERECADA: 'Endereçada', POSICAO_COM_MAIS_DE_UMA_ETIQUETA: 'Guardada em posição que já tinha carga', TRANSFERIDA: 'Transferida', STATUS_CHANGED: 'Mudança de status',
  ETIQUETA_REIMPRESSA: 'Etiqueta reimpressa', TERMO_AVARIA_IMPRESSO: 'Termo de avaria impresso', DADOS_DO_TERMINAL: 'Dados do terminal alterados',
  SITUACAO_ADUANEIRA: 'Situação da carga informada',
  INSERT: 'Trava aplicada', UPDATE: 'Trava baixada',
  AGENDAMENTO_ALTERADO: 'Agendamento alterado', AGENDAMENTO_CANCELADO: 'Agendamento cancelado', LAYOUT_IMPORTADO: 'Layout salvo', CENARIO_EXEMPLO_CRIADO: 'Exemplo criado',
  AGENDAMENTO_CRIADO: 'Agendamento criado', VEICULO_CHEGOU: 'Veículo chegou', CHAMADO_PARA_DOCA: 'Veículo liberado', DOCA_TROCADA: 'Doca trocada', DOCA_CRIADA: 'Doca cadastrada', DOCA_ALTERADA: 'Doca alterada', DOCA_EXCLUIDA: 'Doca excluída', NAO_COMPARECEU: 'Não compareceu', MOTORISTA_ENTROU: 'Motorista entrou no celular', MOTORISTA_A_CAMINHO: 'Motorista avisou que está indo', MOTORISTA_LEU_TERMO: 'Motorista abriu o termo de avaria', MOTORISTA_APARELHO_LIBERADO: 'Outro aparelho do motorista liberado', CARREGAMENTO_INICIADO: 'Carregamento iniciado',
  CARREGAMENTO_CONCLUIDO: 'Carregamento concluído', RETIDO_POR_TRAVA: 'Retido por trava', AGENDAMENTO_FECHADO: 'Agendamento fechado e expedido', AGENDAMENTO_STATUS_REVERTIDO: 'Status do agendamento voltou',
  OPERACAO_NEGADA: 'Operação negada', ESTOQUE_EXEMPLO_GERADO: 'Estoque de exemplo gerado',
  MOVIMENTO_PUTAWAY: 'Movimento: endereçamento', MOVIMENTO_TRANSFERENCIA: 'Movimento: transferência', MOVIMENTO_CARGA: 'Movimento: carga',
};

export const MOTIVOS_REIMPRESSAO = { PERDIDA: 'Etiqueta perdida', DANIFICADA: 'Danificada ou ilegível', FALHA_IMPRESSAO: 'Falha na impressão', OUTRO: 'Outro motivo' };
