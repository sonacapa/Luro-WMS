// Conteúdo do Dossiê do sistema (somente ADM). Atualize junto com a spec e o README quando o projeto mudar.
// Cada item de pendência tem nível: 'bloqueia' (impede uso real), 'importante' ou 'negocio' (decisão ou compliance).

export const DOSSIE = {
  atualizadoEm: '2026-12-26',
  resumo: 'WMS para armazém alfandegado operado em modelo 3PL. Hoje é um protótipo funcional com foco na desova de contêiner, do lacre à vistoria. Desenvolvido localmente e publicado na Vercel.',
  indicadores: [
    { rotulo: 'Migrações no Supabase', valor: '39 de 39', nota: 'V001 a V039 aplicadas em luro-wms' },
    { rotulo: 'Commits', valor: '56', nota: 'na main em 26/12/2026' },
    { rotulo: 'Publicação', valor: 'Vercel', nota: 'deploy automático a cada push na main' },
    { rotulo: 'Banco', valor: 'PostgreSQL 17', nota: 'Supabase, região sa-east-1' },
  ],
  secoes: [
    {
      id: 'entregue',
      titulo: 'O que já foi feito',
      itens: [
        { texto: 'Banco: usuários e perfis (RBAC), clientes, layout (zonas, ruas, racks e posições), unidades com etiqueta L + 9 dígitos, agendamentos, travas, desova por lote, avarias, fotos e auditoria imutável.' },
        { texto: 'Desova por lote: lote de 7 dígitos por BL, manifesto, lacre, etiquetas prévias, troca de etiqueta e desconsolidação.' },
        { texto: 'API REST em /api/v1 com as rotas de auth, usuários, layout, mapa, agendamentos, travas, coletor, desova, avarias, rastreio, auditoria e TV.' },
        { texto: 'Painel com menu lateral (barra embaixo no celular): Início com o que precisa ser resolvido, Docas do dia, Documentação, Desova, Mapa 2D e 3D, Travas, Rastreio, Registro, Usuários e modo TV.' },
        { texto: 'Coletor em tablet, em cards: carregamento, liberar veículos, desova em 4 etapas com lacre conferido às cegas, separação guiada por veículo, endereçamento, transferência, troca de etiqueta e avaria.' },
        { texto: 'Etiqueta EAC-01 impressa com Code 128 e QR Code. A câmera lê os dois e também o Code 39 das etiquetas antigas.' },
        { texto: 'Coletor com leitor Bluetooth em modo teclado (o foco volta sozinho ao campo) e leitura pela câmera do tablet (botão Ler com a câmera).' },
        { texto: 'Editor de layout em tela cheia, no mesmo mapa 2D e 3D do armazém: monta corredores por perguntas (lados, vãos, níveis), repete, muda, exclui, exporta e importa. Corredor com carga não muda nem sai.' },
        { texto: 'Apresentação do sistema para outras empresas, em Gestão: vídeo narrado de 1 min 42 s e 14 slides com dados fictícios, tela cheia e notas para quem apresenta.' },
        { texto: 'Agendamento: mudar, cancelar com motivo, sem data passada. A doca só é definida na liberação do veículo: automática, escolhida ou sem doca. Lote de veículo que não compareceu volta a ficar livre.' },
        { texto: 'Sessão que continua ao recarregar a página e troca da senha vencida na própria tela de login.' },
        { texto: 'Cenário fictício completo para demonstração (contêineres em cada etapa, travas, avarias e agendamentos).' },
        { texto: 'Testes da API (189) e do painel (91) passando em 25/12/2026. Os testes de banco (pgTAP) não foram rodados nessa verificação.' },
        { texto: 'Decisões fechadas (ADRs 0007 a 0011): regimes com zona alfandegada, stack Node e PostgreSQL, dono do YARD, modelo da etiqueta EAC-01 e coletor de tablet com leitor Bluetooth.' },
      ],
    },
    {
      id: 'pendencias',
      titulo: 'O que falta',
      itens: [
        { nivel: 'bloqueia', texto: 'Coletor offline: a pasta apps/collector-pwa está vazia. Não há service worker nem fila offline (spec, seção 11).' },
        { nivel: 'bloqueia', texto: 'Segurança: recuperação de senha pelo próprio usuário (seção 12.2), limitação de taxa nos endpoints e verificação do certificado do Supabase.' },
        { nivel: 'bloqueia', texto: 'Fotos ficam no banco. Precisam ir para armazenamento de arquivos, com prazo de guarda definido com o cliente.' },
        { nivel: 'importante', texto: 'Integração com a Microled: o formato ainda não foi definido porque falta a documentação do fornecedor. Hoje contêiner e agendamento são digitados à mão.' },
        { nivel: 'importante', texto: 'API-Recintos e os 6 eventos do YARD: documentados, não implementados.' },
        { nivel: 'importante', texto: 'Pacotes de contratos (OpenAPI) e de etiquetas (ZPL) estão vazios.' },
        { nivel: 'importante', texto: 'Contagem cíclica (sprint S7) ainda não foi feita. A vista 3D existe no mapa e no editor de layout, mas a meta de 5.000 posições a 60 fps (sprint S8) não foi validada.' },
        { nivel: 'negocio', texto: 'DPO não definido. RIPD e LIA ainda não existem (docs/compliance vazio).' },
        { nivel: 'negocio', texto: 'Registro da marca LuRo WMS no INPI (classes 9, 42 e 39) pendente antes de uso público.' },
        { nivel: 'negocio', texto: 'Piloto em operação real (sprint S9) ainda não começou.' },
      ],
    },
    {
      id: 'decisoes',
      titulo: 'Decisões em aberto (spec, seção 16)',
      itens: [
        { texto: 'Se a desova pode trazer regimes diferentes na mesma carga (R-01).' },
        { texto: 'Quem libera travas de órgão: RFB, Anvisa e Mapa (R-05). Se o lacre rompido bloqueia o fechamento (R-06). Prazo de DTA (R-07).' },
        { texto: 'Se haverá mais de um cliente desde o piloto (define se client_id é obrigatório).' },
        { texto: 'Quem grava o layout no banco: hoje só o ADM abre o editor e salva.' },
        { texto: 'Coletor: tablet com leitor Bluetooth, Android 8 ou mais novo, leitor em modo teclado (ADR 0011).' },
        { texto: 'Formato do endereço de prateleira e impressora usada. O modelo da etiqueta já é o EAC-01.' },
        { texto: 'Integrações automáticas com sistemas aduaneiros e com o manifesto, ou entrada manual no piloto.' },
        { texto: 'Unidade da quantidade do lote e origem do volume de cada unidade.' },
        { texto: 'Relógio de abandono (60, 75, 85 e 90 dias) precisa de validação do jurídico.' },
        { texto: 'Empilhadeiras como equipamento próprio, com operador e rastreio de tarefas (antes da sprint 3).' },
      ],
    },
    {
      id: 'proximos',
      titulo: 'Próximos passos',
      itens: [
        { texto: 'Atacar o coletor offline (PWA com fila em IndexedDB), que é o maior gap técnico.' },
        { texto: 'Imprimir uma etiqueta nova na impressora da operação e ler com o leitor Bluetooth e com a câmera do tablet.' },
        { texto: 'Fechar a segurança básica: recuperação de senha, limitação de taxa e certificado do Supabase.' },
        { texto: 'Mover as fotos para armazenamento de arquivos.' },
      ],
    },
  ],
};
