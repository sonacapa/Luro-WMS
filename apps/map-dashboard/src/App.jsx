// Casca do painel: login, tela inicial com o nome e a função (spec, seção 12.1), modo TV (seção 9.5) e layout (seção 9.4).
import { useCallback, useEffect, useState } from 'react';
import { ApiError, logout as requestLogout, request } from './api/client.js';
import { LayoutScreen } from './screens/LayoutScreen.jsx';
import { LoginScreen } from './screens/LoginScreen.jsx';
import { TvScreen } from './screens/TvScreen.jsx';
import { TrocarSenhaScreen } from './screens/TrocarSenhaScreen.jsx';
import { UsuariosScreen } from './screens/UsuariosScreen.jsx';
import { ColetorScreen } from './screens/ColetorScreen.jsx';
import { TravasScreen } from './screens/TravasScreen.jsx';
import { AgendaScreen } from './screens/AgendaScreen.jsx';
import { RastreioScreen } from './screens/RastreioScreen.jsx';
import { RegistroScreen } from './screens/RegistroScreen.jsx';
import { DesovaScreen } from './screens/DesovaScreen.jsx';
import { DossieScreen } from './screens/DossieScreen.jsx';
import { useVoltarDoAparelho } from './utils/voltar.js';
import { useTituloDaAba } from './utils/titulo.js';
import { LuRoLogo } from './components/LuRoLogo.jsx';

const ROLE_LABELS = {
  ADMIN: 'Administrador',
  GESTOR: 'Gestor',
  COORDENADOR: 'Coordenador',
  OPERADOR: 'Operador',
  COLETOR: 'Coletor',
  AUDITOR: 'Auditor',
  GESTOR_TV: 'Gestor da TV',
  DOCUMENTACAO: 'Documentação de importação',
};

// Perfis que podem abrir o modo TV a partir do próprio login (opção A, seção 9.5).
const TV_OPENERS = ['GESTOR', 'ADMIN'];
// Perfis que veem o layout (a edição fica com o coordenador e o admin, dentro da tela).
const LAYOUT_VIEWERS = ['COORDENADOR', 'ADMIN', 'GESTOR', 'OPERADOR', 'AUDITOR'];
// Conta da TV: vai direto para o modo TV e não tem acesso ao resto do sistema (opção B).
const TV_ACCOUNT = 'GESTOR_TV';

const VIEW_HOME = 'home';
const VIEW_TV = 'tv';
const VIEW_LAYOUT = 'layout';
const VIEW_USUARIOS = 'usuarios';
const VIEW_SENHA = 'senha';
const VIEW_COLETOR = 'coletor';
const VIEW_TRAVAS = 'travas';
const VIEW_AGENDAMENTOS = 'agendamentos';
const VIEW_RASTREIO = 'rastreio';
const VIEW_DESOVAS = 'desovas';
const VIEW_REGISTRO = 'registro';
const VIEW_DOSSIE = 'dossie';
// Telas abertas a partir do Layout voltam para ele; as outras voltam ao início.
const DENTRO_DO_LAYOUT = [VIEW_TRAVAS, VIEW_RASTREIO, VIEW_REGISTRO];
// Quem registra contêiner e acompanha a liberação. Liberar é só da documentação e do administrador (DocumentacaoScreen).
const DOCUMENTACAO_USERS = ['DOCUMENTACAO', 'COORDENADOR', 'ADMIN'];
const REGISTRO_USERS = ['COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR'];
const AGENDA_USERS = ['COORDENADOR', 'ADMIN', 'GESTOR', 'OPERADOR', 'AUDITOR'];
const TRAVAS_USERS = ['OPERADOR', 'COORDENADOR', 'ADMIN', 'AUDITOR', 'GESTOR'];
// Perfis que usam o coletor (spec, seção 12).
const COLETOR_USERS = ['COLETOR', 'OPERADOR', 'COORDENADOR', 'ADMIN'];

function roleLabel(role) {
  return ROLE_LABELS[role] ?? role;
}

// Desenhos de traço único, 24 x 24.
const ICONES = {
  layout: 'M3 21V8l9-5 9 5v13M7 21v-9h10v9M7 16.500h10',
  coletor: 'M7 2.500h10v19H7zM10 6h4M10 10v4M12 10v4M14 10v4M11 18h2',
  desova: 'M2.500 7h19v11h-19zM6.500 10v5M10 10v5M14 7v11M17.500 11.500v2',
  tv: 'M2.500 4h19v13h-19zM8 21h8M7 13.500v-3M12 13.500v-6M17 13.500v-4',
  agenda: 'M4 5h16v16H4zM4 10h16M8 2.500V7M16 2.500V7M8.500 15.500l2.500 2.500 4.500-4.500',
  usuarios: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a7 7 0 0 1 14 0v1M16 3.500a4 4 0 0 1 0 7M18.500 14.500A7 7 0 0 1 22 20.500V21',
  senha: 'M5 11h14v10H5zM8 11V7.500a4 4 0 0 1 8 0V11M12 15v2.500',
  sair: 'M14 4H5v16h9M10 12h11m0 0-4-4m4 4-4 4',
  dossie: 'M6 2.500h9l4 4V21.500H6zM14.500 2.500V7H19M9 12h7M9 15.500h7M9 19h4',
};
const Icone = ({ d }) => <svg className="icone" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

const HORA_TARDE = 12;
const HORA_NOITE = 18;
function saudacao(agora) {
  const hora = agora.getHours();
  return hora < HORA_TARDE ? 'Bom dia' : hora < HORA_NOITE ? 'Boa tarde' : 'Boa noite';
}
const iniciais = (nome) => nome.trim().split(/\s+/).filter((_, i, partes) => i === 0 || i === partes.length - 1).map((n) => n[0]).join('').toUpperCase();
const inteiro = (n) => n.toLocaleString('pt-BR');

// Números do dia. Enquanto carrega (ou sem rede) mostra traços: os módulos continuam funcionando.
function NumerosDoDia({ r }) {
  const ocupacao = r?.posicoes > 0 ? Math.round((r.ocupadas / r.posicoes) * 100) : 0;
  const atencao = r ? r.carregamentosAtencao + r.desovasAtencao : 0;
  const itens = [
    ['Ocupação do armazém', r && `${ocupacao}%`, r && `${inteiro(r.ocupadas)} de ${inteiro(r.posicoes)} posições`],
    ['Carregamentos de hoje', r && <>{r.carregamentosConcluidos}<small> de {r.carregamentos}</small></>, 'concluídos'],
    ['Desovas em aberto', r && inteiro(r.desovas), r && `${r.desovasEmAndamento} em andamento`],
    ['Pedem atenção', r && inteiro(atencao), r && (atencao === 0 ? 'Tudo no prazo' : `${r.carregamentosAtencao} na carga · ${r.desovasAtencao} na desova`)],
  ];
  return (
    <dl className="dia" aria-label="Números do dia" aria-busy={!r}>
      {itens.map(([nome, numero, nota], i) => (
        <div key={nome}>
          <dt>{nome}</dt>
          <dd className={`dia__numero${i === 3 && atencao > 0 ? ' dia__numero--atencao' : ''}`}>{numero ?? '—'}</dd>
          <dd>{nota ?? ' '}</dd>
          {i === 0 && <dd className="dia__barra" aria-hidden="true"><span style={{ width: `${ocupacao}%` }} /></dd>}
        </div>
      ))}
    </dl>
  );
}

const ATUALIZAR_RESUMO_MS = 60_000;
function useResumoDoDia(token, onSessionExpired) {
  const [resumo, setResumo] = useState(null);
  useEffect(() => {
    let ativo = true;
    const carregar = () => request('/inicio/resumo', { token }).then((r) => ativo && setResumo(r)).catch((e) => { if (ativo && e instanceof ApiError && e.status === 401) onSessionExpired(); });
    carregar();
    const id = setInterval(carregar, ATUALIZAR_RESUMO_MS);
    return () => { ativo = false; clearInterval(id); };
  }, [token, onSessionExpired]);
  return resumo;
}

function HomeScreen({ session, onLogout, onOpenTv, onOpenLayout, onOpenUsers, onOpenDossie, onOpenPassword, onOpenColetor, onOpenAgendamentos, onOpenDesovas }) {
  const role = session.user.role;

  async function handleLogout() {
    try {
      await requestLogout(session.token);
    } finally {
      onLogout();
    }
  }

  useTituloDaAba('Início');
  const resumo = useResumoDoDia(session.token, onLogout);
  const agora = new Date();
  const cards = [
    LAYOUT_VIEWERS.includes(role) && ['Layout do armazém', 'Mapa, ocupação, busca de lotes, travas, rastreio e registro de ações.', ICONES.layout, onOpenLayout],
    COLETOR_USERS.includes(role) && ['Coletor', 'Armazenar, transferir, separar, carregar e buscar.', ICONES.coletor, onOpenColetor],
    COLETOR_USERS.includes(role) && ['Desova', 'Etiquetas, lacre, conferência e vistoria dos contêineres liberados.', ICONES.desova, onOpenDesovas],
    TV_OPENERS.includes(role) && ['Modo TV', 'Carregamentos e desovas do dia, para o galpão.', ICONES.tv, onOpenTv],
    [...AGENDA_USERS, 'DOCUMENTACAO'].includes(role) && ['Agendamentos', DOCUMENTACAO_USERS.includes(role) ? 'Liberar contêineres para desova e agendar carregamentos.' : 'Carregamentos agendados e situação de cada um.', ICONES.agenda, onOpenAgendamentos],
    role === 'ADMIN' && ['Usuários', 'Cadastro, perfis e senhas.', ICONES.usuarios, onOpenUsers],
  ].filter(Boolean);

  return (
    <div className="inicio">
      <header className="inicio__topo">
        <div className="inicio__marca">
          <LuRoLogo variant="header" />
          {role === 'ADMIN' && <button type="button" className="inicio__acao" aria-label="Dossiê do sistema" title="Dossiê do sistema" onClick={onOpenDossie}><Icone d={ICONES.dossie} /></button>}
        </div>
        <p className="inicio__pessoa"><i aria-hidden="true">{iniciais(session.user.fullName)}</i><span><strong>{session.user.fullName}</strong><small>{roleLabel(role)}</small></span></p>
        <button type="button" className="inicio__acao" aria-label="Trocar senha" title="Trocar senha" onClick={onOpenPassword}><Icone d={ICONES.senha} /></button>
        <button type="button" className="inicio__acao" aria-label="Sair" title="Sair" onClick={handleLogout}><Icone d={ICONES.sair} /></button>
      </header>
      <main className="inicio__corpo">
        <div className="inicio__saudacao">
          <h1>{saudacao(agora)}, {session.user.fullName.split(' ')[0]}</h1>
          <p>{agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <NumerosDoDia r={resumo} />
        <div className={`inicio__grade inicio__grade--${cards.length}`}>
          {cards.map(([nome, texto, icone, abrir]) => (
            <button key={nome} type="button" className="modulo" onClick={abrir}>
              <Icone d={icone} />
              <strong>{nome}</strong>
              <span>{texto}</span>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [view, setView] = useState(VIEW_HOME);

  const endSession = useCallback(() => {
    setSession(null);
    setView(VIEW_HOME);
  }, []);

  const handleSignedIn = useCallback((newSession) => {
    setSession(newSession);
    if (newSession.user.role === TV_ACCOUNT) return setView(VIEW_TV);
    if (newSession.user.role === 'COLETOR') return setView(VIEW_COLETOR);
    return setView(VIEW_HOME);
  }, []);

  const openTv = useCallback(() => setView(VIEW_TV), []);
  const openLayout = useCallback(() => setView(VIEW_LAYOUT), []);
  const goHome = useCallback(() => setView(VIEW_HOME), []);
  const openUsers = useCallback(() => setView(VIEW_USUARIOS), []);
  const openPassword = useCallback(() => setView(VIEW_SENHA), []);
  const openColetor = useCallback(() => setView(VIEW_COLETOR), []);
  const openTravas = useCallback(() => setView(VIEW_TRAVAS), []);
  const openAgendamentos = useCallback(() => setView(VIEW_AGENDAMENTOS), []);
  const openRastreio = useCallback(() => setView(VIEW_RASTREIO), []);
  const openDesovas = useCallback(() => setView(VIEW_DESOVAS), []);
  const openRegistro = useCallback(() => setView(VIEW_REGISTRO), []);
  const openDossie = useCallback(() => setView(VIEW_DOSSIE), []);
  const passwordChanged = useCallback(() => {
    setSession((atual) => (atual ? { ...atual, mustChangePassword: false } : atual));
    setView(VIEW_HOME);
  }, []);

  const contaDaTv = session?.user.role === TV_ACCOUNT;
  useVoltarDoAparelho(Boolean(session) && !session.mustChangePassword && view !== VIEW_HOME && !contaDaTv, DENTRO_DO_LAYOUT.includes(view) ? openLayout : goHome);

  if (!session) {
    return <LoginScreen onSignedIn={handleSignedIn} />;
  }

  if (session.mustChangePassword) {
    return <TrocarSenhaScreen token={session.token} obrigatoria onDone={passwordChanged} />;
  }

  if (view === VIEW_TV) {
    return (
      <TvScreen
        session={session}
        onExit={contaDaTv ? undefined : goHome}
        onSessionExpired={endSession}
      />
    );
  }

  if (view === VIEW_LAYOUT) {
    const role = session.user.role;
    const atalhos = [TRAVAS_USERS.includes(role) && ['Travas', openTravas], TRAVAS_USERS.includes(role) && ['Rastreio', openRastreio], REGISTRO_USERS.includes(role) && ['Registro', openRegistro]].filter(Boolean);
    return <LayoutScreen session={session} onBack={goHome} onSessionExpired={endSession} atalhos={atalhos} />;
  }

  if (view === VIEW_USUARIOS && session.user.role === 'ADMIN') {
    return <UsuariosScreen session={session} onBack={goHome} onSessionExpired={endSession} />;
  }

  if (view === VIEW_DOSSIE && session.user.role === 'ADMIN') {
    return <DossieScreen session={session} onBack={goHome} onSessionExpired={endSession} />;
  }

  if (view === VIEW_COLETOR && COLETOR_USERS.includes(session.user.role)) {
    return <ColetorScreen session={session} onExit={goHome} />;
  }

  if (view === VIEW_DESOVAS && COLETOR_USERS.includes(session.user.role)) {
    return <DesovaScreen session={session} onBack={goHome} onSessionExpired={endSession} />;
  }

  if (view === VIEW_REGISTRO && REGISTRO_USERS.includes(session.user.role)) {
    return <RegistroScreen session={session} onBack={openLayout} onSessionExpired={endSession} />;
  }

  if (view === VIEW_RASTREIO && TRAVAS_USERS.includes(session.user.role)) {
    return <RastreioScreen session={session} onBack={openLayout} onSessionExpired={endSession} />;
  }

  if (view === VIEW_AGENDAMENTOS && [...AGENDA_USERS, 'DOCUMENTACAO'].includes(session.user.role)) {
    return <AgendaScreen session={session} onBack={goHome} onSessionExpired={endSession}
      abas={[DOCUMENTACAO_USERS.includes(session.user.role) && 'desova', AGENDA_USERS.includes(session.user.role) && 'carregamento'].filter(Boolean)} />;
  }

  if (view === VIEW_TRAVAS && TRAVAS_USERS.includes(session.user.role)) {
    return <TravasScreen session={session} onBack={openLayout} onSessionExpired={endSession} />;
  }

  if (view === VIEW_SENHA) {
    return <TrocarSenhaScreen token={session.token} onDone={goHome} onCancel={goHome} />;
  }

  return (
    <HomeScreen
      session={session}
      onLogout={endSession}
      onOpenTv={openTv}
      onOpenLayout={openLayout}
      onOpenUsers={openUsers}
      onOpenDossie={openDossie}
      onOpenPassword={openPassword}
      onOpenColetor={openColetor}
      onOpenAgendamentos={openAgendamentos}
      onOpenDesovas={openDesovas}
    />
  );
}
