# 0005: Liberação pela documentação, fotos contínuas e registro de ações

- **Liberação:** a documentação de importação (perfil `DOCUMENTACAO`, ou o administrador) confere, marca data e doca e libera em "Agendamento de desova". Só então o contêiner aparece na lista do conferente. Antes disso a API recusa etiqueta, conferência de lacre e rompimento, para qualquer regime. A coordenação registra contêiner e acompanha, mas não libera. Substitui a confirmação pela coordenação descrita na 0004.
- **Retirada:** com motivo e só antes de abrir o contêiner. Serve também para mudar a data.
- **Fotos da desova:** do contêiner cheio ao vazio. O servidor grava em cada foto a etapa e os volumes já conferidos; o conferente informa o que saiu. A tela avisa quando houve conferência depois da última foto. A primeira foto e a do vazio são obrigatórias; as do meio são cobradas por aviso, sem travar.
- **Registro de ações:** toda ação grava quem, quando e o quê em `audit_logs`, que não aceita alteração. Tentativas negadas no coletor e saída do sistema também entram. Consulta em "Registro de ações".
- **Avisos e confirmações:** cartão no centro da tela. Pergunta tem Confirmar e Cancelar, com o foco em Cancelar, para o Enter do leitor não confirmar sozinho. Aviso simples tem só Confirmar.
- **Velocidade:** as funções da Vercel rodam em `gru1`, junto do banco (São Paulo). A resposta da vistoria aparece antes de o servidor responder e é desfeita se ele recusar.
