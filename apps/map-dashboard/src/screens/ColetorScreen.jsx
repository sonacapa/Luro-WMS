// Coletor: início só com cards e, em toda opção, Voltar no topo (o voltar do aparelho faz o mesmo).
import { useEffect, useRef, useState } from 'react';
import { CartaoCentral } from '../components/Dialogo.jsx';
import { resumoColetor } from '../api/coletor.js';
import { sinal } from '../utils/sinal.js';
import { VisaoCarregar, VisaoLiberar } from './ColetorCarregamento.jsx';
import { VisaoAvaria } from './ColetorAvaria.jsx';
import { VisaoTrocar } from './ColetorTrocar.jsx';
import { VisaoMovimento } from './coletor/Movimentos.jsx';
import { VisaoBuscar } from './coletor/VisaoBuscar.jsx';
import { voltarUmNivel } from './coletor/voltar.js';
import '../styles/coletor.css';

// [tela, título, apoio, desenho do ícone, número do resumo]
const GRUPOS = [
  ['Armazém', [
    ['armazenar', 'Armazenar', 'Dar posição à carga', 'M12 3v11m0 0-4-4m4 4 4-4M4 17v4h16v-4', 'semPosicao'],
    ['transferir', 'Transferir', 'Mudar de posição', 'M4 8h15m0 0-4-4m4 4-4 4M20 16H5m0 0 4-4m-4 4 4 4'],
    ['buscar', 'Buscar', 'Etiqueta ou posição', 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21'],
    ['avaria', 'Registrar avaria', 'Foto, peso e medidas', 'M12 3 2 20h20L12 3zM12 10v4m0 3v.01'],
  ]],
  ['Saída', [
    ['liberar', 'Liberar veículo', 'Chegada de hoje', 'M5 12.5 10 17 19 7M3 21h18', 'aguardandoHoje'],
    ['separar', 'Separar', 'Tirar da prateleira', 'M12 3 3 7.5v9L12 21l9-4.5v-9L12 3zM3 7.5l9 4.5 9-4.5M12 12v9'],
    ['carregar', 'Carregar', 'Bipar no veículo', 'M2 6h12v11H2zM14 10h4l4 4v3h-8zM6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'noTerminal'],
    ['trocar', 'Trocar etiqueta', 'BL desconsolidado', 'M3 12V4h8l10 10-8 8L3 12zM7.5 8.5v.01'],
  ]],
];
const TITULOS = Object.fromEntries(GRUPOS.flatMap(([, cards]) => cards.map(([tela, titulo]) => [tela, titulo])));

// Resultado no centro da tela. Fica até a pessoa confirmar.
export function Resultado({ resultado, onFechar }) {
  if (!resultado) return null;
  return <CartaoCentral tom={resultado.ok ? 'ok' : 'erro'} titulo={resultado.ok ? 'OK' : 'Negado'} texto={resultado.texto} onConfirmar={onFechar} />;
}

function Menu({ token, anterior, onEscolher }) {
  const [resumo, setResumo] = useState({});
  const ultimo = useRef(null);
  // O número é só ajuda: sem rede, os cards continuam funcionando.
  useEffect(() => {
    let ativo = true;
    resumoColetor(token).then((r) => ativo && setResumo(r)).catch(() => {});
    return () => { ativo = false; };
  }, [token]);
  useEffect(() => { ultimo.current?.focus({ preventScroll: true }); }, []);
  return (
    <main className="col-conteudo col-menu">
      {GRUPOS.map(([grupo, cards]) => (
        <section key={grupo} aria-label={grupo}>
          <h2>{grupo}</h2>
          <div className="col-grade">
            {cards.map(([tela, titulo, apoio, icone, numero]) => (
              <button key={tela} ref={tela === anterior ? ultimo : null} type="button" className="col-cartao" onClick={() => onEscolher(tela)}>
                <span className="col-cartao__topo">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icone} /></svg>
                  {resumo[numero] > 0 && <b>{resumo[numero]}</b>}
                </span>
                <strong>{titulo}</strong>
                <small>{apoio}</small>
              </button>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

export function ColetorScreen({ session, onExit }) {
  const [tela, setTela] = useState(null);
  const [anterior, setAnterior] = useState(null);
  const [resultado, setResultado] = useState(null);
  const { token, user } = session;

  function mostrar(r) { sinal(r.ok); setResultado(r); }
  const onErro = (texto) => mostrar({ ok: false, texto });

  // Sobe um nível: passo ou detalhe aberto, depois o início, depois o painel. Devolve false quando saiu do coletor.
  function voltar() {
    if (voltarUmNivel()) return true;
    if (tela) { setAnterior(tela); setTela(null); return true; }
    onExit();
    return false;
  }
  function voltarPeloTopo() {
    if (!voltar() && window.history.state?.coletor) window.history.back();
  }

  // Botão voltar do aparelho: uma entrada extra no histórico impede que ele feche o sistema.
  const acao = useRef(voltar);
  useEffect(() => { acao.current = voltar; });
  useEffect(() => {
    const marcar = () => { if (!window.history.state?.coletor) window.history.pushState({ coletor: true }, ''); };
    const aoVoltar = () => { if (document.querySelector('dialog[open]') || acao.current()) marcar(); };
    marcar();
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [tela]);

  const comum = { token, bloqueado: Boolean(resultado), onErro, onResultado: mostrar };
  const visoes = {
    armazenar: () => <VisaoMovimento key="armazenar" tipo="armazenar" {...comum} />,
    transferir: () => <VisaoMovimento key="transferir" tipo="transferir" {...comum} />,
    separar: () => <VisaoMovimento key="separar" tipo="separar" {...comum} />,
    buscar: () => <VisaoBuscar {...comum} podeTravar={['OPERADOR', 'COORDENADOR', 'ADMIN'].includes(user.role)} />,
    liberar: () => <VisaoLiberar {...comum} />,
    carregar: () => <VisaoCarregar {...comum} />,
    avaria: () => <VisaoAvaria {...comum} />,
    trocar: () => <VisaoTrocar {...comum} />,
  };

  return (
    <div className="col-app">
      <header className="col-topo">
        <button type="button" className="col-voltar" onClick={voltarPeloTopo}><span aria-hidden="true">←</span> Voltar</button>
        <div><h1>{tela ? TITULOS[tela] : 'Coletor'}</h1><small>{user.fullName}</small></div>
      </header>
      {tela ? visoes[tela]() : <Menu token={token} anterior={anterior} onEscolher={setTela} />}
      <Resultado resultado={resultado} onFechar={() => setResultado(null)} />
    </div>
  );
}
