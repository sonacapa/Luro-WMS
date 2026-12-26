// Módulo Desova: fila de contêineres e as 4 etapas (BLs e etiquetas, lacre, conferência, vistoria).
// A mesma tela serve ao coletor do conferente e ao computador da coordenação.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { confirmar } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { buscarFinalizados, detalheDesova, listarDesovas, reverterDesova } from '../api/desova.js';
import { useVoltar } from '../utils/voltar.js';
import { FolhaEtiquetas } from '../components/CodigoBarras.jsx';
import { Resultado } from './ColetorScreen.jsx';
import { COORDENACAO, faltaEtiquetar, mensagem } from './desova/comum.jsx';
import { EtapaBls } from './desova/EtapaBls.jsx';
import { EtapaConferencia } from './desova/EtapaConferencia.jsx';
import { EtapaLacre } from './desova/EtapaLacre.jsx';
import { EtapaVistoria } from './desova/EtapaVistoria.jsx';
import { LotesPendentes } from './desova/LotesPendentes.jsx';
import { ListaDesovas } from './desova/ListaDesovas.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';

const ETAPAS = [['bls', 'Etiquetas'], ['lacre', 'Lacre'], ['conferencia', 'Conferir'], ['vistoria', 'Vistoria']];

// Etapa em que o trabalho parou: é nela que o contêiner abre.
function etapaAtual(d) {
  if (d.etiquetas.some((e) => e.trocaPendente)) return 'bls';
  if (d.status === 'FECHADA') return 'vistoria';
  if (d.lacreRompidoEm) return d.lotes.every((l) => l.conferido) ? 'vistoria' : 'conferencia';
  if (d.status === 'AGUARDANDO_LACRE' && d.lotes.some((l) => faltaEtiquetar(l) > 0)) return 'bls';
  return 'lacre';
}

function etapaLiberada(d, etapa) {
  if (etapa === 'conferencia') return Boolean(d.lacreRompidoEm) && d.status === 'EM_ANDAMENTO';
  if (etapa === 'vistoria') return d.status === 'FECHADA' || (Boolean(d.lacreRompidoEm) && d.lotes.every((l) => l.conferido));
  return true;
}

function etapaFeita(d, etapa) {
  if (d.status === 'FECHADA') return true;
  if (etapa === 'bls') return d.lotes.every((l) => faltaEtiquetar(l) === 0) && !d.etiquetas.some((e) => e.trocaPendente);
  if (etapa === 'lacre') return Boolean(d.lacreRompidoEm);
  return etapa === 'conferencia' && Boolean(d.lacreRompidoEm) && d.lotes.every((l) => l.conferido);
}

export function DesovaScreen({ session, onSessionExpired }) {
  const { token, user } = session;
  const coordenacao = COORDENACAO.includes(user.role);
  const [lista, setLista] = useState(null);
  const [filtro, setFiltro] = useState('pendentes');
  const [desova, setDesova] = useState(null);
  const [etapa, setEtapa] = useState('bls');
  const [resultado, setResultado] = useState(null);
  const [imprimir, setImprimir] = useState(null);

  // Contêiner aberto agora: resposta que chega depois de voltar para a fila é ignorada.
  const aberta = useRef(null);
  const pedido = useRef(0);

  const falhou = useCallback((error) => {
    if (error instanceof ApiError && error.status === 401) onSessionExpired();
    else setResultado({ ok: false, texto: mensagem(error) });
  }, [onSessionExpired]);
  const avisar = useCallback((texto) => setResultado({ ok: true, texto }), []);
  const negar = useCallback((texto) => setResultado({ ok: false, texto }), []);

  useEffect(() => {
    if (desova || filtro === 'regularizar') return undefined;
    let ativo = true;
    setLista(null);
    listarDesovas(token, filtro).then((l) => ativo && setLista(l)).catch((e) => { if (ativo) { setLista([]); falhou(e); } });
    return () => { ativo = false; };
  }, [token, filtro, desova, falhou]);

  useEffect(() => { window.scrollTo(0, 0); }, [etapa, desova?.id]);

  async function abrir(id) {
    pedido.current += 1;
    const meu = pedido.current;
    try {
      const d = await detalheDesova(token, id);
      if (pedido.current !== meu) return;
      aberta.current = id;
      setImprimir(null); setDesova(d); setEtapa(etapaAtual(d));
    } catch (error) { falhou(error); }
  }
  async function buscarFinalizado(conteiner) {
    try {
      const achados = await buscarFinalizados(token, conteiner);
      if (achados.length === 1) await abrir(achados[0].id);
      else if (achados.length > 1) setLista(achados);
      else negar(`Nenhuma desova finalizada do contêiner ${conteiner}.`);
    } catch (error) { falhou(error); }
  }
  async function recarregar() {
    const d = await detalheDesova(token, desova.id);
    if (aberta.current === d.id) setDesova(d);
    return d;
  }
  // Atualiza só o que mudou na tela, sem buscar o contêiner inteiro de novo.
  const mudar = (fn) => setDesova((d) => (d ? fn(d) : d));
  const comFoto = (foto) => mudar((d) => ({ ...d, fotos: [...d.fotos, foto] }));
  // Executa a ação, mostra o motivo quando negada e atualiza a tela. Devolve a resposta, ou null em caso de erro.
  async function executar(acao, { mostrarOk = false } = {}) {
    try {
      const r = await acao();
      if (r?.resultado === 'DENY') setResultado({ ok: false, texto: r.mensagem });
      else if (mostrarOk) setResultado({ ok: true, texto: r.mensagem });
      await recarregar();
      return r;
    } catch (error) { falhou(error); return null; }
  }
  async function liberarNaFila(acao) {
    try {
      const r = await acao();
      setResultado({ ok: r?.resultado !== 'DENY', texto: r.mensagem });
      setLista(await listarDesovas(token, filtro));
    } catch (error) { falhou(error); }
  }
  async function reverter() {
    if (!(await confirmar(`Voltar ${desova.conteiner} ao status anterior? Se voltar para antes do lacre, as etiquetas não endereçadas são canceladas.`))) return;
    try {
      const r = await reverterDesova(token, desova.id);
      const d = await recarregar();
      if (aberta.current !== d.id) return;
      setEtapa(etapaAtual(d));
      setResultado({ ok: true, texto: r.mensagem });
    } catch (error) { falhou(error); }
  }
  async function pedirImpressao(escolher) {
    try {
      const d = await recarregar();
      if (aberta.current === d.id) setImprimir(d.etiquetas.filter((e) => e.status !== 'CANCELADA' && escolher(e)));
    } catch (error) { falhou(error); }
  }

  useVoltar(Boolean(desova), () => { aberta.current = null; setDesova(null); }, 0);
  const comum = { token, desova, coordenacao, executar, recarregar, onMudar: mudar, onFoto: comFoto, onErro: negar, onImprimir: pedirImpressao };

  return (
    <>
      <Cabecalho operacao titulo={desova ? desova.conteiner : 'Desova'}
        subtitulo={desova ? `${desova.doca ?? 'Sem doca'}, ${desova.lotes.length} ${desova.lotes.length === 1 ? 'BL' : 'BLs'}` : coordenacao ? 'Acompanhamento da coordenação. A conferência é feita no tablet ou no celular.' : 'Contêineres liberados para abrir'} />
      <main className={`usr-page dsv${desova ? '' : ' dsv--fila'}`}>
      {desova && (
        <nav className="dsv-etapas" aria-label="Etapas da desova">
          {ETAPAS.map(([id, nome], i) => {
            const feita = etapaFeita(desova, id);
            return <button key={id} type="button" className={feita ? 'feita' : undefined} aria-current={etapa === id ? 'step' : undefined} disabled={!etapaLiberada(desova, id)} onClick={() => setEtapa(id)}>{i + 1}. {nome}{feita && <small> (feito)</small>}</button>;
          })}
        </nav>
      )}
      {!desova && <ListaDesovas token={token} coordenacao={coordenacao} onLiberado={liberarNaFila} onErro={falhou} lista={lista} filtro={filtro} onFiltro={setFiltro} onAbrir={abrir} onBuscarFinalizado={buscarFinalizado}
        pendencias={<LotesPendentes token={token} coordenacao={coordenacao} onAbrir={abrir} onErro={falhou} onOk={avisar} />} />}
      {desova && etapa === 'bls' && <EtapaBls {...comum} onAvancar={() => setEtapa(desova.lacreRompidoEm ? 'conferencia' : 'lacre')} />}
      {desova && etapa === 'lacre' && <EtapaLacre {...comum} onIr={setEtapa} />}
      {desova && etapa === 'conferencia' && <EtapaConferencia {...comum} pausado={Boolean(resultado)} onAvancar={() => setEtapa('vistoria')} />}
      {desova && etapa === 'vistoria' && <EtapaVistoria {...comum} />}
      {desova && user.role === 'ADMIN' && desova.status !== 'AGUARDANDO_LACRE' && (
        <button type="button" className="usr-btn usr-btn--perigo" onClick={reverter}>Desfazer status (administrador)</button>
      )}
      <Resultado resultado={resultado} onFechar={() => setResultado(null)} />
      {desova && imprimir && <FolhaEtiquetas etiquetas={imprimir} conteiner={desova.conteiner} />}
      </main>
    </>
  );
}
