// Coletor: início só com cards e, em toda opção, Voltar no topo (o voltar do aparelho faz o mesmo).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { CartaoCentral } from '../components/Dialogo.jsx';
import { resumoColetor } from '../api/coletor.js';
import { sinal } from '../utils/sinal.js';
import { VisaoCarregar, VisaoLiberar } from './ColetorCarregamento.jsx';
import { VisaoAvaria } from './ColetorAvaria.jsx';
import { VisaoTrocar } from './ColetorTrocar.jsx';
import { VisaoMovimento, VisaoSeparar } from './coletor/Movimentos.jsx';
import { VisaoBuscar } from './coletor/VisaoBuscar.jsx';
import { podeAbrir } from '../navegacao.js';
import { useVoltar } from '../utils/voltar.js';
import '../styles/coletor.css';

// [tela, título, apoio, número do resumo]. A Desova é uma tela própria, aberta daqui por quem trabalha no galpão.
const DESOVA = 'desovas';
const GRUPOS = [
  ['Chegada', [
    [DESOVA, 'Desova', 'Etiquetas, lacre, conferência'],
    ['armazenar', 'Armazenar', 'Dar posição à carga', 'semPosicao'],
  ]],
  ['Saída', [
    ['liberar', 'Liberar veículo', 'Chegada de hoje', 'aguardandoHoje'],
    ['separar', 'Separar', 'Buscar na prateleira', 'aSeparar'],
    ['carregar', 'Carregar', 'Bipar no veículo', 'noTerminal'],
    ['trocar', 'Trocar etiqueta', 'Etiqueta nova por BL'],
  ]],
  ['Armazém', [
    ['transferir', 'Transferir', 'Mudar de posição'],
    ['buscar', 'Buscar', 'Etiqueta ou posição'],
    ['avaria', 'Registrar avaria', 'Foto, peso e medidas'],
  ]],
];
const TITULOS = Object.fromEntries(GRUPOS.flatMap(([, cards]) => cards.map(([tela, titulo, apoio]) => [tela, [titulo, apoio]])));

// Resultado no centro da tela. Fica até a pessoa confirmar.
export function Resultado({ resultado, onFechar }) {
  if (!resultado) return null;
  return <CartaoCentral tom={resultado.ok ? 'ok' : 'erro'} titulo={resultado.ok ? 'OK' : 'Negado'} texto={resultado.texto} onConfirmar={onFechar} />;
}

function Menu({ token, anterior, veDesova, onEscolher }) {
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
            {cards.filter(([t]) => t !== DESOVA || veDesova).map(([tela, titulo, apoio, numero]) => (
              <button key={tela} ref={tela === anterior ? ultimo : null} type="button" className="col-cartao" onClick={() => onEscolher(tela)}>
                <span><strong>{titulo}</strong><small>{apoio}</small></span>
                {resumo[numero] > 0 && <b>{resumo[numero]}</b>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

export function ColetorScreen({ session, onAbrir }) {
  const [tela, setTela] = useState(null);
  const [anterior, setAnterior] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [cabecalho, setCabecalho] = useState(null);
  const onTitulo = useCallback((titulo, subtitulo) => setCabecalho({ titulo, subtitulo }), []);
  const { token, user } = session;

  function mostrar(r) { sinal(r.ok); setResultado(r); }
  const onErro = (texto) => mostrar({ ok: false, texto });

  // Primeiro nível do coletor: a opção aberta volta para os cards.
  useVoltar(Boolean(tela), () => { setAnterior(tela); setTela(null); }, 0);
  useEffect(() => { window.scrollTo(0, 0); }, [tela]);

  const escolher = (t) => { if (t === DESOVA) { onAbrir(DESOVA); return; } setCabecalho({ titulo: TITULOS[t][0], subtitulo: TITULOS[t][1] }); setTela(t); };
  const comum = { onTitulo, token, bloqueado: Boolean(resultado), onErro, onResultado: mostrar };
  const visoes = {
    armazenar: () => <VisaoMovimento key="armazenar" tipo="armazenar" {...comum} />,
    transferir: () => <VisaoMovimento key="transferir" tipo="transferir" {...comum} />,
    separar: () => <VisaoSeparar {...comum} />,
    buscar: () => <VisaoBuscar {...comum} podeTravar={['OPERADOR', 'COORDENADOR', 'ADMIN'].includes(user.role)} />,
    liberar: () => <VisaoLiberar {...comum} />,
    carregar: () => <VisaoCarregar {...comum} />,
    avaria: () => <VisaoAvaria {...comum} />,
    trocar: () => <VisaoTrocar {...comum} />,
  };

  return (
    <div className="col-app">
      <Cabecalho operacao titulo={tela ? cabecalho.titulo : 'Tarefas'} subtitulo={tela ? cabecalho.subtitulo : user.fullName} />
      {tela ? visoes[tela]() : <Menu token={token} anterior={anterior} veDesova={podeAbrir(user.role, DESOVA)} onEscolher={escolher} />}
      <Resultado resultado={resultado} onFechar={() => setResultado(null)} />
    </div>
  );
}
