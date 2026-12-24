// Casca do painel: login, tela inicial com o nome e a função (spec, seção 12.1), modo TV (seção 9.5) e layout (seção 9.4).
import { useCallback, useState } from 'react';
import { logout as requestLogout } from './api/client.js';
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
import { useVoltarDoAparelho } from './utils/voltar.js';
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

function HomeScreen({ session, onLogout, onOpenTv, onOpenLayout, onOpenUsers, onOpenPassword, onOpenColetor, onOpenAgendamentos, onOpenDesovas }) {
  const role = session.user.role;

  async function handleLogout() {
    try {
      await requestLogout(session.token);
    } finally {
      onLogout();
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <LuRoLogo variant="header" />
        </div>
        <div className="topbar__user">
          <span>{session.user.fullName}</span>
          <span className="topbar__role">{roleLabel(role)}</span>
          <button type="button" className="ghost-button" onClick={onOpenPassword}>
            Trocar senha
          </button>
          <button type="button" className="ghost-button" onClick={handleLogout}>
            Sair
          </button>
        </div>
      </header>

      <main className="painel-home">
        <section className="painel-home__boas-vindas">
          <h1>Olá, {session.user.fullName.split(' ')[0]}</h1>
          <p>Escolha um módulo para começar.</p>
        </section>
        <div className="painel-home__grade">
          {LAYOUT_VIEWERS.includes(role) && (
            <button type="button" className="modulo" onClick={onOpenLayout}>
              <span className="modulo__icone" aria-hidden="true">▦</span>
              <strong>Layout do armazém</strong>
              <span>Mapa, ocupação, busca de lotes, travas, rastreio e registro de ações.</span>
            </button>
          )}
          {COLETOR_USERS.includes(role) && (
            <button type="button" className="modulo" onClick={onOpenColetor}>
              <span className="modulo__icone" aria-hidden="true">⌁</span>
              <strong>Coletor</strong>
              <span>Armazenar, transferir, separar, carregar e buscar.</span>
            </button>
          )}
          {COLETOR_USERS.includes(role) && (
            <button type="button" className="modulo" onClick={onOpenDesovas}>
              <span className="modulo__icone" aria-hidden="true">⬚</span>
              <strong>Desova</strong>
              <span>Contêineres liberados: etiquetas, lacre, conferência e vistoria do contêiner.</span>
            </button>
          )}
          {TV_OPENERS.includes(role) && (
            <button type="button" className="modulo" onClick={onOpenTv}>
              <span className="modulo__icone" aria-hidden="true">▣</span>
              <strong>Modo TV</strong>
              <span>Indicadores dos carregamentos do dia para o galpão.</span>
            </button>
          )}
          {[...AGENDA_USERS, 'DOCUMENTACAO'].includes(role) && (
            <button type="button" className="modulo" onClick={onOpenAgendamentos}>
              <span className="modulo__icone" aria-hidden="true">🗓</span>
              <strong>Agendamentos</strong>
              <span>{DOCUMENTACAO_USERS.includes(role) ? 'Liberar contêineres para desova e agendar carregamentos.' : 'Carregamentos agendados e situação de cada um.'}</span>
            </button>
          )}
          {role === 'ADMIN' && (
            <button type="button" className="modulo" onClick={onOpenUsers}>
              <span className="modulo__icone" aria-hidden="true">◉</span>
              <strong>Usuários</strong>
              <span>Cadastro, perfis e senhas.</span>
            </button>
          )}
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
      onOpenPassword={openPassword}
      onOpenColetor={openColetor}
      onOpenAgendamentos={openAgendamentos}
      onOpenDesovas={openDesovas}
    />
  );
}
