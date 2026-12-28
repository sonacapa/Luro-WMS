// Menu do sistema: uma lista só, usada pelo menu lateral, pela barra do celular e pela permissão de abrir cada tela.
const TODOS = ['ADMIN', 'GESTOR', 'COORDENADOR', 'OPERADOR', 'COLETOR', 'DOCUMENTACAO', 'AUDITOR'];
const OPERACAO = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];
const PAINEL = ['COORDENADOR', 'ADMIN', 'GESTOR', 'OPERADOR', 'AUDITOR'];

// Desenhos de traço único, 24 x 24.
export const ICONES = {
  home: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z',
  coletor: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  agendamentos: 'M2 6h12v11H2zM14 10h4l4 4v3h-8M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  documentacao: 'M6 3h9l4 4v14H6zM15 3v4h4M9 14l2 2 4-4',
  desovas: 'M2 7h20v11H2zM6 10v5M10 10v5M14 7v11M18 11v3',
  layout: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  situacao: 'M5 4h14v17H5zM9 2.500h6v3H9zM8.500 13l2.500 2.500 4.500-5',
  travas: 'M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11M12 15v2.5',
  rastreio: 'M6 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM18 9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.500 17.500H15a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h6',
  registro: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2',
  relatorios: 'M4 3v18h17M8 17v-5M12.500 17V7M17 17v-8',
  usuarios: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a7 7 0 0 1 14 0v1M16 3.500a4 4 0 0 1 0 7M18.500 14.500A7 7 0 0 1 22 20.500V21',
  terminal: 'M4 21V4h11v17M15 10h5v11M2 21h20M8 8h3M8 12h3M8 16h3',
  configuracoes: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  tv: 'M2.500 4h19v13h-19zM8 21h8',
  apresentacao: 'M3 5h18v13H3zM10 8.500v6l5-3zM8 21h8',
  dossie: 'M6 2.500h9l4 4V21.500H6zM14.500 2.500V7H19M9 12h7M9 15.500h7M9 19h4',
  senha: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a8 8 0 0 1 16 0v1',
  sair: 'M14 4H5v16h9M10 12h11m0 0-4-4m4 4-4 4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  recolher: 'M4 4h16v16H4zM10 4v16M16.500 9.500 14 12l2.500 2.500',
  abrir: 'M4 4h16v16H4zM10 4v16M14 9.500l2.500 2.500-2.500 2.500',
};

// [tela, nome no menu, nome curto da barra do celular, perfis]
export const GRUPOS = [
  ['Operação', [
    ['home', 'Início', 'Início', TODOS],
    ['coletor', 'Tarefas', 'Tarefas', OPERACAO],
    ['agendamentos', 'Carregamento e desova', 'Agenda', PAINEL],
    ['documentacao', 'Documentação', 'Documentos', ['DOCUMENTACAO', 'COORDENADOR', 'ADMIN']],
    ['desovas', 'Desova', 'Desova', OPERACAO],
  ]],
  ['Armazém', [
    ['layout', 'Mapa do armazém', 'Mapa', PAINEL],
    ['situacao', 'Situação da carga', 'Situação', ['DOCUMENTACAO', ...PAINEL]],
    ['travas', 'Travas', 'Travas', ['DOCUMENTACAO', ...PAINEL]],
    ['rastreio', 'Rastreio', 'Rastreio', PAINEL],
    ['reimpressao', 'Reimprimir etiquetas', 'Reimprimir', ['OPERADOR', 'COORDENADOR', 'ADMIN']],
  ]],
  ['Gestão', [
    ['registro', 'Registro de ações', 'Registro', ['COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR']],
    ['relatorios', 'Relatórios', 'Relatórios', ['COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR']],
    ['usuarios', 'Usuários', 'Usuários', ['ADMIN']],
    ['terminal', 'Dados do terminal', 'Terminal', ['ADMIN']],
    ['docas', 'Docas', 'Docas', ['ADMIN']],
    ['tv', 'Modo TV', 'TV', ['GESTOR', 'ADMIN']],
    ['apresentacao', 'Apresentação', 'Vídeo', ['ADMIN', 'GESTOR']],
    ['dossie', 'Dossiê do sistema', 'Dossiê', ['ADMIN']],
  ]],
];

const TELAS = GRUPOS.flatMap(([, itens]) => itens);
// O que mais se usa andando: cabe na barra do celular, junto com o Menu.
const NA_BARRA = ['home', 'coletor', 'desovas', 'agendamentos', 'documentacao', 'situacao', 'layout'];
const MAX_NA_BARRA = 4;

export const podeAbrir = (papel, tela) => tela === 'senha' || TELAS.some(([t, , , perfis]) => t === tela && perfis.includes(papel));
// Telas parecidas dividem um item do menu e viram abas. [nome no menu, desenho, [[tela, nome da aba]]]
const JUNTAS = [
  ['Etiquetas', 'rastreio', [['rastreio', 'Rastrear'], ['reimpressao', 'Reimprimir']]],
  ['Relatórios', 'relatorios', [['relatorios', 'Montar relatório'], ['registro', 'Registro de ações']]],
  ['Configurações', 'configuracoes', [['usuarios', 'Usuários'], ['terminal', 'Dados do terminal'], ['docas', 'Docas']]],
  ['Apresentação', 'apresentacao', [['apresentacao', 'Vídeo'], ['dossie', 'Dossiê do sistema'], ['tv', 'Modo TV']]],
];
// Abas da tela para este perfil. Com uma só, não há o que escolher.
export function abasDe(papel, tela) {
  const abas = JUNTAS.find(([, , t]) => t.some(([x]) => x === tela))?.[2].filter(([x]) => podeAbrir(papel, x)) ?? [];
  return abas.length > 1 ? abas : [];
}
// Menu do perfil: [grupo, [[tela que abre, nome, desenho, telas que ele representa]]]
export function gruposDo(papel) {
  return GRUPOS.map(([grupo, itens]) => {
    const vistas = new Set();
    const menu = [];
    for (const [tela, nome, , perfis] of itens) {
      if (!perfis.includes(papel) || vistas.has(tela)) continue;
      const abas = abasDe(papel, tela).map(([x]) => x);
      const junta = abas.length > 0 && JUNTAS.find(([, , t]) => t.some(([x]) => x === tela));
      menu.push(junta ? [abas[0], junta[0], junta[1], abas] : [tela, nome, tela, [tela]]);
      abas.forEach((x) => vistas.add(x));
    }
    return [grupo, menu];
  }).filter(([, menu]) => menu.length > 0);
}
export const barraDo = (papel) => NA_BARRA.map((tela) => TELAS.find(([t]) => t === tela)).filter(([, , , perfis]) => perfis.includes(papel)).slice(0, MAX_NA_BARRA);
