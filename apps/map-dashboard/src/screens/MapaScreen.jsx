// Mapa do armazém em 2D e 3D, com as mesmas cores: a cor mostra a situação da carga. Desenhar o layout fica em Editar layout.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { FILTROS, NOME_REGIME, SITUACOES, celula, lugarEmLinha, lugarEmPalavras, mesmoLote, montarCorredores, procurar, resumoDoMapa, situacaoDe, soEstas } from '../utils/mapa.js';
import { baixarPlanilha } from '../utils/planilha.js';
import { EditorLayout } from './EditorLayout.jsx';
import { CargaDaPosicao } from './mapa/CargaDaPosicao.jsx';
import { Mapa2D } from './mapa/Mapa2D.jsx';
import { Mapa3D } from './mapa/Mapa3D.jsx';
import '../styles/usuarios.css';
import '../styles/mapa.css';

// Só o administrador desenha o layout (mesma regra do editor e da API).
const EDITOR = 'ADMIN';
const MAX_ACHADOS = 12;
const numero = (n) => n.toLocaleString('pt-BR');
const saida = (iso) => {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return dia === new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) ? hora : `${dia} ${hora}`;
};

function Detalhe({ token, slots, doLote, slot, corredor, lado, achados, onEscolher, onHistorico, onFechar }) {
  const lugar = (s) => (corredor?.codigo === s.rua ? `${corredor.nome}, ${lugarEmPalavras(s.endereco)[1]}` : lugarEmLinha(s.endereco));
  const situacao = SITUACOES[situacaoDe(slot)];
  const dados = slot.lpn === null ? [] : [
    ...(slot.cargas ? [['Etiquetas', slot.etiquetas]] : [['Etiqueta', slot.lpn], ['Lote', slot.lote ?? 'Sem lote']]), [slot.cargas ? 'Volumes na posição' : 'Volumes nesta etiqueta', slot.volumes ? numero(slot.volumes) : 'Não informado'],
    ['Regime', NOME_REGIME[slot.regime] ?? slot.regime], ['Carregamento', slot.agendamento ? `${slot.placa ?? slot.agendamento}, ${saida(slot.agendaEm)}` : 'Sem agendamento'],
  ];
  return (
    <section className="mp__detalhe mp__detalhe--aberto" aria-label="Posição escolhida" aria-live="polite">
      <header><h2>{lugar(slot)}</h2><button type="button" onClick={onFechar}>Fechar</button></header>
      <div className="mp__selos"><span className={`selo selo--${situacao.tom}`}>{situacao.nome}</span><small>Código {slot.codigoCurto}</small></div>
      {dados.length > 0 && <dl>{dados.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {slot.lpn !== null && <CargaDaPosicao key={slot.endereco} token={token} endereco={slot.endereco} slots={slots} lugar={lugar} onEscolher={onEscolher} onHistorico={onHistorico} />}
      {lado?.niveis > 1 && (
        <div className="mp__niveis" role="group" aria-label="Outros níveis desta posição">
          <small>Níveis desta posição</small>
          <div>
            {Array.from({ length: lado.niveis }, (_, i) => {
              const s = celula(lado, i + 1, slot.posicao);
              return s && <button key={i} type="button" aria-pressed={s.nivel === slot.nivel} aria-label={`Nível ${s.nivel}, ${SITUACOES[situacaoDe(s)].nome}`} style={{ '--cor': SITUACOES[situacaoDe(s)].cor, color: SITUACOES[situacaoDe(s)].texto }} onClick={() => onEscolher(s)}>{s.nivel}</button>;
            })}
          </div>
        </div>
      )}
      {achados.length > 1 && achados.some((s) => s !== slot && !doLote.includes(s)) && (
        <div className="mp__achados"><small>{achados.length} posições encontradas</small>
          {achados.slice(0, MAX_ACHADOS).map((s) => <button key={s.endereco} type="button" aria-pressed={s.endereco === slot.endereco} onClick={() => onEscolher(s)}>{lugar(s)}</button>)}
        </div>
      )}
    </section>
  );
}

export function MapaScreen({ session, onAbrir, onSessionExpired }) {
  const [slots, setSlots] = useState(null);
  const [erro, setErro] = useState('');
  const [em3d, setEm3d] = useState(false);
  const [editando, setEditando] = useState(false);
  const [rua, setRua] = useState('');
  const [nivel, setNivel] = useState('');
  const [filtro, setFiltro] = useState(null);
  const [termo, setTermo] = useState('');
  const [achados, setAchados] = useState([]);
  const [escolhido, setEscolhido] = useState(null);
  const [nomes, setNomes] = useState({});
  const [falhou, setFalhou] = useState(false);
  const [foco, setFoco] = useState(0); // Cada busca pede de novo que a posição apareça, mesmo que seja a mesma.
  const [verTudo, setVerTudo] = useState(false);
  const quadro = useRef(null);

  const carregar = useCallback(async () => {
    setFalhou(false);
    try {
      const mapa = await request('/warehouse/map', { token: session.token });
      setNomes(mapa.nomes ?? {});
      setSlots(mapa.slots);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { onSessionExpired(); return; }
      setFalhou(true);
      setErro(e instanceof ApiError ? e.message : 'Não foi possível carregar o mapa. Confira a internet e tente de novo.');
    }
  }, [session.token, onSessionExpired]);
  useEffect(() => { if (!editando) carregar(); }, [carregar, editando]);

  const todos = useMemo(() => montarCorredores(slots ?? [], nomes), [slots, nomes]);
  const corredores = useMemo(() => (rua ? todos.filter((c) => c.codigo === rua) : todos), [todos, rua]);
  const niveis = Math.max(0, ...todos.flatMap((c) => c.lados.map((l) => l.niveis)));
  const doLote = useMemo(() => mesmoLote(slots ?? [], escolhido), [slots, escolhido]);
  const marcados = useMemo(() => [...achados, ...doLote], [achados, doLote]);
  // Lote em mais de um lugar: as outras cargas somem do desenho, e corredor, nível e destaque não valem, para o lote aparecer inteiro.
  const soLote = Boolean(escolhido) && doLote.length > 0 && !verTudo;
  const desenho = useMemo(() => (soLote ? soEstas(todos, [escolhido, ...doLote]) : corredores), [soLote, todos, corredores, escolhido, doLote]);
  const doDesenho = soLote ? [escolhido, ...doLote] : [];
  const lotes = escolhido ? [...new Set((escolhido.cargas ?? [escolhido]).map((c) => c.lote).filter(Boolean))] : [];
  const r = resumoDoMapa(slots ?? []);
  const noNivel = nivel ? Number(nivel) : null;
  const corredorDele = todos.find((c) => c.codigo === (escolhido?.rua ?? escolhido?.zona));
  const lado = corredorDele?.lados.find((l) => l.codigo === escolhido?.rack);

  // No desenho: tocar fora do lote mostra tudo de novo. As setas do teclado (`andando`) seguem de posição em posição.
  function tocarNoMapa(s, andando) {
    if (soLote && !andando && (!s || s.foraDoLote)) { setEscolhido(null); return; }
    if (s) escolher(s.foraDoLote ? slots.find((x) => x.endereco === s.endereco) : s);
  }
  // Mexer nos filtros é pedir para ver as outras cargas.
  const filtrarPor = (mudar) => (v) => { setVerTudo(true); mudar(v); };
  function escolher(s) {
    setVerTudo(false);
    setEscolhido(s);
    // O que foi escolhido precisa aparecer: se os filtros o escondem, eles se abrem.
    if (rua && (s.rua ?? s.zona) !== rua) setRua('');
    if (nivel && s.nivel !== Number(nivel)) setNivel('');
  }
  function localizar(e) {
    e.preventDefault();
    if (!termo.trim()) return;
    const lista = procurar(slots ?? [], termo);
    setAchados(lista);
    if (lista.length > 0) {
      escolher(lista[0]);
      setFoco((n) => n + 1);
      document.activeElement?.blur?.();
      quadro.current?.scrollIntoView({ block: 'nearest' });
    } else setErro(`Nada encontrado no armazém para "${termo.trim()}".`);
  }

  // Em tela estreita a ficha fica por cima da parte de baixo: a página rola até a posição escolhida ficar acima dela.
  useEffect(() => {
    if (!escolhido || document.fullscreenElement || !window.matchMedia('(max-width: 1099px)').matches) return undefined;
    const quando = requestAnimationFrame(() => {
      if (em3d) { quadro.current?.scrollIntoView({ block: 'start' }); return; }
      const alvo = quadro.current?.querySelector('.mp2__escolhido')?.getBoundingClientRect();
      const ficha = quadro.current?.querySelector('.mp__detalhe')?.getBoundingClientRect();
      if (alvo && ficha && (alvo.bottom > ficha.top - 12 || alvo.top < 12)) window.scrollBy({ top: alvo.top - Math.max(40, ficha.top / 2) });
    });
    return () => cancelAnimationFrame(quando);
  }, [escolhido?.endereco, foco, em3d]);

  const baixarEstoque = () => baixarPlanilha(`estoque-${new Date().toISOString().slice(0, 10)}.csv`, [['Posição', 'Código', 'Etiqueta', 'Lote', 'Volumes', 'Regime', 'Situação', 'Agendamento', 'Placa'],
    ...slots.filter((s) => s.lpn !== null).flatMap((s) => (s.cargas ?? [s]).map((c) => ({ ...s, ...c }))).map((s) => [s.endereco, s.codigoCurto, s.lpn, s.lote, s.volumes, NOME_REGIME[s.regime] ?? s.regime, SITUACOES[situacaoDe(s)].nome, s.agendamento, s.placa])]);
  if (editando) return <EditorLayout session={session} onSair={() => setEditando(false)} onSessionExpired={onSessionExpired} />;
  const podeTelaCheia = typeof document.documentElement.requestFullscreen === 'function';
  return (
    <>
      <Cabecalho titulo={em3d ? 'Mapa em 3D' : 'Mapa do armazém'}
        subtitulo={slots === null ? (falhou ? 'O mapa não carregou' : 'Carregando…') : `${r.porcento}% ocupado: ${numero(r.ocupadas)} de ${numero(r.total)} posições com carga`}
        acoes={[
          <form key="b" className="mp__busca" onSubmit={localizar}><label>Localizar<input type="search" enterKeyHint="search" autoComplete="off" placeholder="Lote, etiqueta ou posição" value={termo} onChange={(e) => { setTermo(e.target.value); if (!e.target.value) setAchados([]); }} /></label></form>,
          <button key="3" type="button" onClick={() => setEm3d(!em3d)}>{em3d ? 'Ver em 2D' : 'Ver em 3D'}</button>,
          podeTelaCheia && todos.length > 0 && <button key="t" type="button" onClick={() => quadro.current.requestFullscreen()}>Tela cheia</button>,
          !em3d && r.ocupadas > 0 && <button key="p" type="button" onClick={baixarEstoque}>Baixar estoque</button>,
          !em3d && session.user.role === EDITOR && <button key="e" type="button" onClick={() => setEditando(true)}>Editar layout</button>,
        ]} />
      <main className="mp">
        <div className="mp__filtros">
          <label>Corredor<select value={rua} onChange={(e) => filtrarPor(setRua)(e.target.value)}><option value="">Todos</option>{todos.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}</select></label>
          <label>Nível<select value={nivel} onChange={(e) => filtrarPor(setNivel)(e.target.value)}><option value="">Todos os níveis</option>{Array.from({ length: niveis }, (_, i) => <option key={i} value={i + 1}>Nível {i + 1}</option>)}</select></label>
          <div role="group" aria-label="Destacar no mapa">
            <button type="button" aria-pressed={filtro === null} onClick={() => filtrarPor(setFiltro)(null)}>Tudo</button>
            {FILTROS.map((f) => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => filtrarPor(setFiltro)(filtro === f ? null : f)}><i style={{ background: SITUACOES[f].cor }} aria-hidden="true" />{SITUACOES[f].plural}</button>)}
          </div>
        </div>
        <div className={`mp__quadro${escolhido ? ' mp__quadro--aberto' : ''}`} ref={quadro}>
          <section className="mp__palco">
            {soLote && <div className={`mp__solote${em3d ? ' mp__solote--sobre' : ''}`} role="status"><p>Só {lotes.length === 1 ? `o lote ${lotes[0]}` : `os lotes ${lotes.join(', ')}`}: {[`${doLote.length + 1} posições`, ...FILTROS.map((f) => [f, doDesenho.filter((x) => situacaoDe(x) === f).length]).filter(([, n]) => n > 0).map(([f, n]) => `${n} ${f === 'dta' ? 'DTA' : (n === 1 ? SITUACOES[f].nome : SITUACOES[f].plural).toLowerCase()}`)].join(', ')}</p><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setVerTudo(true)}>Mostrar tudo</button></div>}
            {slots === null && falhou && <p className="mp__aviso">Não foi possível carregar o mapa. <button type="button" className="usr-btn usr-btn--secundario" onClick={carregar}>Tentar de novo</button></p>}
            {slots !== null && todos.length === 0 && <p className="mp__aviso">O armazém ainda não tem prateleiras. O administrador monta em Editar layout.</p>}
            {todos.length > 0 && (em3d
              ? <Mapa3D corredores={desenho} nivel={soLote ? null : noNivel} filtro={soLote ? null : filtro} atual={soLote ? escolhido.rua : rua || (escolhido?.rua ?? '')} escolhido={escolhido} doLote={doLote} foco={foco} onEscolher={tocarNoMapa} />
              : <Mapa2D corredores={desenho} nivel={soLote ? null : noNivel} filtro={soLote ? null : filtro} escolhido={escolhido} foco={foco} achados={soLote ? doLote : marcados} onEscolher={tocarNoMapa} />)}
            {todos.length > 0 && (
              <div className="mp__legenda">
                {soLote && <><span><i className="mp__cheia" aria-hidden="true" />Escolhida</span><span><i className="mp__vazada" aria-hidden="true" />Mesmo lote</span>{em3d && <span><i style={{ background: '#e3e0ec' }} aria-hidden="true" />Outras cargas</span>}</>}
                {['livre', 'ocupada', 'agendada', 'dta', 'retida', 'avariada'].filter((s) => !soLote || doDesenho.some((x) => situacaoDe(x) === s)).map((s) => <span key={s}><i style={{ background: SITUACOES[s].cor }} aria-hidden="true" />{SITUACOES[s].nome}</span>)}
                {em3d ? <small>Arraste para girar.</small> : <small>{nivel ? 'Toque numa posição para ver a carga.' : 'Cada quadro junta os níveis. Toque para ver a carga.'}</small>}
                <button type="button" className="mp__sair" onClick={() => document.exitFullscreen()}>Sair da tela cheia</button>
              </div>
            )}
          </section>
          {escolhido && <Detalhe token={session.token} doLote={doLote} slots={slots ?? []} slot={escolhido} corredor={corredorDele} lado={lado} achados={achados} onEscolher={escolher} onFechar={() => setEscolhido(null)} onHistorico={(lpn) => onAbrir('rastreio', lpn)} />}
        </div>
      </main>
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
    </>
  );
}
