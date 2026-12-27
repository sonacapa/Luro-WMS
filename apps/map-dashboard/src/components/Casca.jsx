// Moldura do sistema: menu lateral no computador e no tablet (fixo ou recolhido) e barra embaixo no celular.
import { useEffect, useRef, useState } from 'react';
import { abasDe, barraDo, gruposDo } from '../navegacao.js';
import { useNivelAberto } from '../utils/voltar.js';
import { Icone } from './Icone.jsx';
import '../styles/casca.css';

const LARGURA_ABERTO = '(min-width: 1100px)';
const CHAVE_MENU = 'luro.menu';
// Telas que precisam de largura: o menu começa recolhido.
const TELAS_LARGAS = ['agendamentos', 'layout'];
// Trabalho no galpão: no tablet, com a tarefa aberta, o menu dá lugar à tela inteira.
const TELAS_DE_OPERACAO = ['coletor', 'desovas'];

function preferencia() {
  try { return window.localStorage.getItem(CHAVE_MENU); } catch { return null; }
}
function useMenuAberto(tela) {
  const [escolha, setEscolha] = useState(preferencia);
  const [cabe, setCabe] = useState(() => window.matchMedia(LARGURA_ABERTO).matches);
  useEffect(() => {
    const consulta = window.matchMedia(LARGURA_ABERTO);
    const mudou = () => setCabe(consulta.matches);
    consulta.addEventListener('change', mudou);
    return () => consulta.removeEventListener('change', mudou);
  }, []);
  // Em tela estreita o menu sempre começa recolhido. Na larga vale o que a pessoa escolheu.
  const [abertoNoEstreito, setAbertoNoEstreito] = useState(false);
  useEffect(() => { setAbertoNoEstreito(false); }, [tela, cabe]);
  const aberto = cabe ? (escolha === null ? !TELAS_LARGAS.includes(tela) : escolha === 'aberto') : abertoNoEstreito;
  function alternar() {
    if (!cabe) { setAbertoNoEstreito(!aberto); return; }
    const novo = aberto ? 'recolhido' : 'aberto';
    setEscolha(novo);
    try { window.localStorage.setItem(CHAVE_MENU, novo); } catch { /* sem armazenamento */ }
  }
  return [aberto, alternar];
}

function ItemDoMenu({ tela, nome, icone = tela, atual, onAbrir }) {
  return (
    <button type="button" className="menu__item" title={nome} aria-label={nome} aria-current={atual ? 'page' : undefined} onClick={() => onAbrir(tela)}>
      <Icone nome={icone} /><span>{nome}</span>
    </button>
  );
}

function Abas({ papel, tela, onAbrir }) {
  const abas = abasDe(papel, tela);
  if (abas.length === 0) return null;
  return (
    <nav className="abas" aria-label="Telas deste item do menu">
      {abas.map(([t, nome]) => <button key={t} type="button" aria-current={t === tela ? 'page' : undefined} onClick={() => onAbrir(t)}>{nome}</button>)}
    </nav>
  );
}

function MenuDoCelular({ usuario, papel, tela, onAbrir, onSair, onFechar }) {
  const janela = useRef(null);
  useEffect(() => { const el = janela.current; el.showModal(); return () => el.close(); }, []);
  const abrir = (t) => { onFechar(); onAbrir(t); };
  return (
    <dialog ref={janela} className="folha" aria-label="Menu" onCancel={(e) => { e.preventDefault(); onFechar(); }}>
      <header className="folha__topo"><div><strong>{usuario}</strong><small>{papel.nome}</small></div><button type="button" className="folha__fechar" onClick={onFechar}>Fechar</button></header>
      {gruposDo(papel.codigo).map(([grupo, itens]) => (
        <section key={grupo} aria-label={grupo}>
          <h2>{grupo}</h2>
          {itens.map(([t, nome, icone, telas]) => <ItemDoMenu key={t} tela={t} nome={nome} icone={icone} atual={telas.includes(tela)} onAbrir={abrir} />)}
        </section>
      ))}
      <section aria-label="Conta">
        <h2>Conta</h2>
        <ItemDoMenu tela="senha" nome="Trocar senha" atual={tela === 'senha'} onAbrir={abrir} />
        <ItemDoMenu tela="sair" nome="Sair" onAbrir={onSair} />
      </section>
    </dialog>
  );
}

export function Casca({ session, papel, tela, onAbrir, onSair, children }) {
  const [aberto, alternar] = useMenuAberto(tela);
  const [folha, setFolha] = useState(false);
  // Com algo aberto dentro da tela (um contêiner, uma tarefa), a barra do celular dá lugar ao trabalho.
  const dentro = useNivelAberto();
  const barra = barraDo(papel.codigo);
  // Tela baixa: o item aberto fica à vista mesmo quando o menu precisa rolar.
  const lista = useRef(null);
  useEffect(() => { lista.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [tela, aberto]);
  const alternou = useRef(false);
  const botaoMenu = (
    <button type="button" className="menu__item menu__alternar" aria-expanded={aberto} title={aberto ? 'Recolher menu' : 'Abrir menu'} aria-label={aberto ? 'Recolher menu' : 'Abrir menu'} autoFocus={alternou.current} onClick={() => { alternou.current = true; alternar(); }}>
      <Icone nome={aberto ? 'recolher' : 'abrir'} />
    </button>
  );
  const operacao = dentro && TELAS_DE_OPERACAO.includes(tela);
  return (
    <div className={`casca${aberto ? '' : ' casca--recolhida'}${dentro ? ' casca--dentro' : ''}${operacao ? ' casca--operacao' : ''}`}>
      <nav className="menu" aria-label="Menu principal">
        <div className="menu__marca">
          {aberto ? <img src="/brand/luro-logo.png" alt="LuRo WMS" width={120} height={55} /> : <img src="/brand/luro-icone.png" alt="LuRo WMS" width={30} height={35} />}
          {aberto && botaoMenu}
        </div>
        <div className="menu__lista" ref={lista}>
          {gruposDo(papel.codigo).map(([grupo, itens]) => (
            <section key={grupo} aria-label={grupo}>
              <h2>{grupo}</h2>
              {itens.map(([t, nome, icone, telas]) => <ItemDoMenu key={t} tela={t} nome={nome} icone={icone} atual={telas.includes(tela)} onAbrir={onAbrir} />)}
            </section>
          ))}
        </div>
        <div className="menu__fim">
          {!aberto && botaoMenu}
          <button type="button" className="menu__item menu__pessoa" title={`${session.user.fullName}, trocar senha`} aria-label={`${session.user.fullName}, ${papel.nome}. Trocar senha`} aria-current={tela === 'senha' ? 'page' : undefined} onClick={() => onAbrir('senha')}>
            <Icone nome="senha" /><span>{session.user.fullName}<small>{papel.nome}</small></span>
          </button>
          <ItemDoMenu tela="sair" nome="Sair" onAbrir={onSair} />
        </div>
      </nav>
      <div className="casca__tela">
        <header className="topo"><img src="/brand/luro-logo.png" alt="LuRo WMS" width={92} height={42} /><button type="button" onClick={() => onAbrir('senha')}>Minha conta</button></header>
        {!dentro && <Abas papel={papel.codigo} tela={tela} onAbrir={onAbrir} />}
        {children}
      </div>
      <nav className="barra" aria-label="Atalhos">
        {barra.map(([t, , curto]) => (
          <button key={t} type="button" aria-current={t === tela ? 'page' : undefined} onClick={() => onAbrir(t)}><Icone nome={t} />{curto}</button>
        ))}
        <button type="button" aria-haspopup="dialog" aria-current={barra.some(([t]) => t === tela) ? undefined : 'page'} onClick={() => setFolha(true)}><Icone nome="menu" />Menu</button>
      </nav>
      {folha && <MenuDoCelular usuario={session.user.fullName} papel={papel} tela={tela} onAbrir={onAbrir} onSair={onSair} onFechar={() => setFolha(false)} />}
    </div>
  );
}
