// Agendamento que ainda segura a carga (alias `la`). Não compareceu e cancelado mantêm os itens só como histórico.
export const AGENDA_ATIVA_SQL = "la.status NOT IN ('NO_SHOW', 'CANCELADO')";
