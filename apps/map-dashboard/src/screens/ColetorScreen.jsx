// Coletor: início só com cards e, em toda opção, Voltar no topo (o voltar do aparelho faz o mesmo).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { Folha } from '../components/Dialogo.jsx';
import { resumoColetor } from '../api/coletor.js';
import { sinal } from '../utils/sinal.js';
import { VisaoLiberar } from './ColetorCarregamento.jsx';
import { VisaoAvaria } from './ColetorAvaria.jsx';
import { VisaoTrocar } from './ColetorTrocar.jsx';
import { VisaoCarregar } from './coletor/Carregar.jsx';
import { VisaoGuardar } from './coletor/Guardar.jsx';
import { VisaoSeparar } from './coletor/Separar.jsx';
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

// Aviso que fica na tela até a pessoa confirmar.
export function Resultado({ resultado, onFechar }) {
  if (!resultado) return null;
  return <Folha tom={resultado.ok ? 'ok' : 'erro'} titulo={resultado.ok ? 'Feito' : 'Não deu certo'} texto={resultado.texto} onFechar={onFechar} botoes={[{ rotulo: 'Entendi', principal: true, onClick: onFechar }]} />;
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
  const [atalho, setAtalho] = useState(null); // Aberta a partir de outra tarefa, já com a etiqueta: voltar leva para onde a pessoa estava.
  const onTitulo = useCallback((titulo, subtitulo, contagem) => setCabecalho({ titulo, subtitulo, contagem }), []);
  const { token, user } = session;

  function mostrar(r) { sinal(r.ok); setResultado(r); }
  const onErro = (texto) => mostrar({ ok: false, texto });

  // Primeiro nível do coletor: a opção aberta volta para os cards.
  useVoltar(Boolean(tela), () => {
    if (atalho?.de) { escolher(atalho.de); return; }
    setAnterior(tela); setTela(null);
  }, 0);
  useEffect(() => { window.scrollTo(0, 0); }, [tela]);

  function escolher(t, inicial = null, de = null) {
    if (t === DESOVA) { onAbrir(DESOVA); return; }
    setCabecalho({ titulo: TITULOS[t][0], subtitulo: TITULOS[t][1] });
    setAtalho(inicial ? { inicial, de } : null);
    setTela(t);
  }
  const comum = { onTitulo, token, bloqueado: Boolean(resultado), onErro, onResultado: mostrar, inicial: atalho?.inicial };
  const visoes = {
    armazenar: () => <VisaoGuardar key="armazenar" tipo="armazenar" {...comum} />,
    transferir: () => <VisaoGuardar key="transferir" tipo="transferir" {...comum} />,
    separar: () => <VisaoSeparar {...comum} onAvaria={(etiqueta) => escolher('avaria', etiqueta, 'separar')} />,
    buscar: () => <VisaoBuscar {...comum} onIr={(t, etiqueta) => escolher(t, etiqueta, 'buscar')} />,
    liberar: () => <VisaoLiberar {...comum} />,
    carregar: () => <VisaoCarregar {...comum} />,
    avaria: () => <VisaoAvaria {...comum} />,
    trocar: () => <VisaoTrocar {...comum} />,
  };

  return (
    <div className="col-app">
      <Cabecalho operacao leve titulo={tela ? cabecalho.titulo : 'Tarefas'} subtitulo={tela ? cabecalho.subtitulo : user.fullName} contagem={tela ? cabecalho.contagem : null} />
      {tela ? visoes[tela]() : <Menu token={token} anterior={anterior} veDesova={podeAbrir(user.role, DESOVA)} onEscolher={(t) => escolher(t)} />}
      <Resultado resultado={resultado} onFechar={() => setResultado(null)} />
    </div>
  );
}
