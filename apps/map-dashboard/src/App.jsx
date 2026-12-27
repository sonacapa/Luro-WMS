// Casca do painel: login, menu e telas (spec, seções 9 e 12.1). Quem pode abrir o quê está em navegacao.js.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, fetchMe, logout as requestLogout } from './api/client.js';
import { Casca } from './components/Casca.jsx';
import { ErroDeTela } from './components/ErroDeTela.jsx';
import { podeAbrir } from './navegacao.js';
import { guardarSessao, guardarTela, sessaoGuardada, telaGuardada } from './sessao.js';
import { AgendamentosScreen } from './screens/AgendamentosScreen.jsx';
import { ColetorScreen } from './screens/ColetorScreen.jsx';
import { DesovaScreen } from './screens/DesovaScreen.jsx';
import { DocumentacaoScreen } from './screens/DocumentacaoScreen.jsx';
import { DossieScreen } from './screens/DossieScreen.jsx';
import { InicioScreen } from './screens/InicioScreen.jsx';
import { MapaScreen } from './screens/MapaScreen.jsx';
import { LoginScreen } from './screens/LoginScreen.jsx';
import { RastreioScreen } from './screens/RastreioScreen.jsx';
import { RelatoriosScreen } from './screens/RelatoriosScreen.jsx';
import { ReimpressaoScreen } from './screens/ReimpressaoScreen.jsx';
import { DocasScreen } from './screens/DocasScreen.jsx';
import { RegistroScreen } from './screens/RegistroScreen.jsx';
import { SituacaoScreen } from './screens/SituacaoScreen.jsx';
import { TerminalScreen } from './screens/TerminalScreen.jsx';
import { TravasScreen } from './screens/TravasScreen.jsx';
import { TrocarSenhaScreen } from './screens/TrocarSenhaScreen.jsx';
import { TvScreen } from './screens/TvScreen.jsx';
import { UsuariosScreen } from './screens/UsuariosScreen.jsx';
import { VideoScreen } from './screens/VideoScreen.jsx';
import { useVoltarDoAparelho } from './utils/voltar.js';
import './styles/usuarios.css';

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
// Conta da TV: vai direto para o modo TV e não tem acesso ao resto do sistema (opção B, seção 9.5).
const TV_ACCOUNT = 'GESTOR_TV';

const TELAS = {
  home: InicioScreen, coletor: ColetorScreen, agendamentos: AgendamentosScreen, documentacao: DocumentacaoScreen, desovas: DesovaScreen,
  layout: MapaScreen, situacao: SituacaoScreen, travas: TravasScreen, rastreio: RastreioScreen, registro: RegistroScreen, reimpressao: ReimpressaoScreen, relatorios: RelatoriosScreen, usuarios: UsuariosScreen, terminal: TerminalScreen, docas: DocasScreen,
  apresentacao: VideoScreen, dossie: DossieScreen,
};
const telaInicial = (papel) => (papel === 'COLETOR' ? 'coletor' : 'home');

function abertura() {
  const session = sessaoGuardada();
  const tela = telaGuardada();
  return { session, tela: session && podeAbrir(session.user.role, tela) ? tela : telaInicial(session?.user.role) };
}

export default function App() {
  const [inicio] = useState(abertura);
  const [session, setSession] = useState(inicio.session);
  const [tela, setTela] = useState(inicio.tela);

  const encerrar = useCallback(() => { setSession(null); setTela('home'); }, []);
  const entrou = useCallback((nova) => { setSession(nova); setTela(telaInicial(nova.user.role)); }, []);
  // `alvo`: o que abrir na tela de destino, como a etiqueta no rastreio.
  const [alvo, setAlvo] = useState(null);
  const abrir = useCallback((t, item = null) => { setAlvo(item); setTela(t); window.scrollTo(0, 0); }, []);
  const irAoInicio = useCallback(() => setTela(telaInicial(session?.user.role)), [session?.user.role]);
  const trocouSenha = useCallback(() => {
    setSession((atual) => (atual ? { ...atual, mustChangePassword: false } : atual));
    setTela('home');
  }, []);

  useEffect(() => { guardarSessao(session); }, [session]);
  useEffect(() => { guardarTela(session ? tela : null); }, [session, tela]);

  // Sessão recuperada ao recarregar: confirma no servidor. Se venceu ou foi encerrada, volta para o login.
  useEffect(() => {
    if (!inicio.session) return;
    fetchMe(inicio.session.token)
      .then((user) => setSession((s) => (s?.token === inicio.session.token ? { ...s, user } : s)))
      .catch((e) => { if (e instanceof ApiError && e.status === 401) encerrar(); });
  }, [inicio, encerrar]);

  const contaDaTv = session?.user.role === TV_ACCOUNT;
  const base = telaInicial(session?.user.role);
  useVoltarDoAparelho(Boolean(session) && !session.mustChangePassword && !contaDaTv && (tela !== base || base === 'coletor'), irAoInicio);

  async function sair() {
    try { await requestLogout(session.token); } catch { /* sem rede: a sessão deste aparelho termina do mesmo jeito */ } finally { encerrar(); }
  }

  if (!session) return <LoginScreen onSignedIn={entrou} />;
  if (session.mustChangePassword) return <TrocarSenhaScreen token={session.token} obrigatoria onDone={trocouSenha} />;

  const papel = session.user.role;
  if (contaDaTv || (tela === 'tv' && podeAbrir(papel, 'tv'))) {
    return <TvScreen session={session} onExit={contaDaTv ? undefined : irAoInicio} onSessionExpired={encerrar} />;
  }

  const Tela = podeAbrir(papel, tela) ? TELAS[tela] : TELAS[base];
  return (
    <Casca session={session} papel={{ codigo: papel, nome: ROLE_LABELS[papel] ?? papel }} tela={tela} onAbrir={abrir} onSair={sair}>
      <ErroDeTela key={tela} onVoltar={irAoInicio}>
        {tela === 'senha'
          ? <TrocarSenhaScreen token={session.token} onDone={irAoInicio} onCancel={irAoInicio} />
          : <Tela session={session} alvo={alvo} onAbrir={abrir} onSessionExpired={encerrar} />}
      </ErroDeTela>
    </Casca>
  );
}
