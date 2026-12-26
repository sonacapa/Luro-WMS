// Mapa do armazém em 2D e 3D, com as mesmas cores: a cor mostra a situação da carga. Desenhar o layout fica em Editar layout.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { FILTROS, NOME_REGIME, SITUACOES, celula, lugarEmLinha, montarCorredores, procurar, resumoDoMapa, situacaoDe } from '../utils/mapa.js';
import { baixarPlanilha } from '../utils/planilha.js';
import { useVoltar } from '../utils/voltar.js';
import { LayoutScreen } from './LayoutScreen.jsx';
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

function Detalhe({ slot, lado, achados, onEscolher, onHistorico }) {
  if (!slot) {
    return (
      <section className="mp__detalhe" aria-label="Posição escolhida">
        <h2>Nenhuma posição escolhida</h2>
        <p className="mp__nota">Toque numa posição do mapa para ver a carga, ou localize pelo lote, etiqueta, placa ou endereço.</p>
      </section>
    );
  }
  const situacao = SITUACOES[situacaoDe(slot)];
  const dados = slot.lpn === null ? [] : [
    ['Etiqueta', slot.etiquetas > 1 ? `${slot.lpn} e mais ${slot.etiquetas - 1}` : slot.lpn], ['Lote', slot.lote ?? 'Sem lote'], ['Volumes', slot.volumes ? numero(slot.volumes) : 'Não informado'],
    ['Regime', NOME_REGIME[slot.regime] ?? slot.regime], ['Carregamento', slot.agendamento ? `${slot.placa ?? slot.agendamento}, ${saida(slot.agendaEm)}` : 'Sem agendamento'],
  ];
  return (
    <section className="mp__detalhe" aria-label="Posição escolhida" aria-live="polite">
      <h2>{lugarEmLinha(slot.endereco)}</h2>
      <div className="mp__selos"><span className={`selo selo--${situacao.tom}`}>{situacao.nome}</span><small>Código {slot.codigoCurto}</small></div>
      {dados.length > 0 && <dl>{dados.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {lado?.niveis > 1 && (
        <div className="mp__niveis" role="group" aria-label="Outros níveis desta posição">
          <small>Níveis desta posição</small>
          <div>
            {Array.from({ length: lado.niveis }, (_, i) => {
              const s = celula(lado, i + 1, slot.posicao);
              return s && <button key={i} type="button" aria-pressed={s.nivel === slot.nivel} aria-label={`Nível ${s.nivel}, ${SITUACOES[situacaoDe(s)].nome}`} style={{ '--cor': SITUACOES[situacaoDe(s)].cor }} onClick={() => onEscolher(s)}>{s.nivel}</button>;
            })}
          </div>
        </div>
      )}
      {achados.length > 1 && (
        <div className="mp__achados"><small>{achados.length} posições encontradas</small>
          {achados.slice(0, MAX_ACHADOS).map((s) => <button key={s.endereco} type="button" aria-pressed={s.endereco === slot.endereco} onClick={() => onEscolher(s)}>{lugarEmLinha(s.endereco)}</button>)}
        </div>
      )}
      {slot.lpn && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onHistorico(slot.lpn)}>Ver histórico</button>}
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
  const palco = useRef(null);

  const carregar = useCallback(async () => {
    try { setSlots((await request('/warehouse/map', { token: session.token })).slots); } catch (e) {
      if (e instanceof ApiError && e.status === 401) { onSessionExpired(); return; }
      setSlots((s) => s ?? []);
      setErro(e instanceof ApiError ? e.message : 'Não foi possível carregar o mapa. Confira a internet e tente de novo.');
    }
  }, [session.token, onSessionExpired]);
  useEffect(() => { if (!editando) carregar(); }, [carregar, editando]);
  useVoltar(editando, () => setEditando(false), 0);

  const todos = useMemo(() => montarCorredores(slots ?? []), [slots]);
  const corredores = useMemo(() => (rua ? todos.filter((c) => c.codigo === rua) : todos), [todos, rua]);
  const niveis = Math.max(0, ...todos.flatMap((c) => c.lados.map((l) => l.niveis)));
  const r = resumoDoMapa(slots ?? []);
  const noNivel = nivel ? Number(nivel) : null;
  const corredorDele = todos.find((c) => c.codigo === (escolhido?.rua ?? escolhido?.zona));
  const lado = corredorDele?.lados.find((l) => l.codigo === escolhido?.rack);

  function escolher(s) {
    setEscolhido(s);
    // O que foi escolhido precisa aparecer: se os filtros o escondem, eles se abrem.
    if (rua && (s.rua ?? s.zona) !== rua) setRua('');
    if (nivel && s.nivel !== Number(nivel)) setNivel('');
  }
  function localizar(e) {
    e.preventDefault();
    const lista = procurar(slots ?? [], termo);
    setAchados(lista);
    if (lista.length > 0) escolher(lista[0]); else setErro(`Nada encontrado no armazém para "${termo.trim()}".`);
  }

  const baixarEstoque = () => baixarPlanilha(`estoque-${new Date().toISOString().slice(0, 10)}.csv`, [['Posição', 'Código', 'Etiqueta', 'Lote', 'Volumes', 'Regime', 'Situação', 'Agendamento', 'Placa'],
    ...slots.filter((s) => s.lpn !== null).map((s) => [s.endereco, s.codigoCurto, s.lpn, s.lote, s.volumes, NOME_REGIME[s.regime] ?? s.regime, SITUACOES[situacaoDe(s)].nome, s.agendamento, s.placa])]);
  if (editando) return <LayoutScreen session={session} onSessionExpired={onSessionExpired} />;
  const podeTelaCheia = typeof document.documentElement.requestFullscreen === 'function';
  return (
    <>
      <Cabecalho titulo={em3d ? 'Mapa em 3D' : 'Mapa do armazém'}
        subtitulo={slots === null ? 'Carregando…' : `${r.porcento}% ocupado: ${numero(r.ocupadas)} de ${numero(r.total)} posições com carga`}
        acoes={[
          <form key="b" className="mp__busca" onSubmit={localizar}><label>Localizar<input type="search" enterKeyHint="search" autoComplete="off" placeholder="Lote, etiqueta ou posição" value={termo} onChange={(e) => { setTermo(e.target.value); if (!e.target.value) setAchados([]); }} /></label></form>,
          <button key="3" type="button" onClick={() => setEm3d(!em3d)}>{em3d ? 'Ver em 2D' : 'Ver em 3D'}</button>,
          em3d && podeTelaCheia && <button key="t" type="button" onClick={() => palco.current.requestFullscreen()}>Tela cheia</button>,
          !em3d && r.ocupadas > 0 && <button key="p" type="button" onClick={baixarEstoque}>Baixar estoque</button>,
          !em3d && session.user.role === EDITOR && <button key="e" type="button" onClick={() => setEditando(true)}>Editar layout</button>,
        ]} />
      <main className="mp">
        <div className="mp__filtros">
          <label>Corredor<select value={rua} onChange={(e) => setRua(e.target.value)}><option value="">Todos</option>{todos.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}</select></label>
          <label>Nível<select value={nivel} onChange={(e) => setNivel(e.target.value)}><option value="">Todos os níveis</option>{Array.from({ length: niveis }, (_, i) => <option key={i} value={i + 1}>Nível {i + 1}</option>)}</select></label>
          <div role="group" aria-label="Destacar no mapa">
            <button type="button" aria-pressed={filtro === null} onClick={() => setFiltro(null)}>Tudo</button>
            {FILTROS.map((f) => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(filtro === f ? null : f)}><i style={{ background: SITUACOES[f].cor }} aria-hidden="true" />{SITUACOES[f].plural}</button>)}
          </div>
        </div>
        <div className="mp__quadro">
          <section className="mp__palco" ref={palco}>
            {slots !== null && todos.length === 0 && <p className="mp__aviso">O armazém ainda não tem prateleiras. Desenhe em Editar layout.</p>}
            {todos.length > 0 && (em3d
              ? <Mapa3D corredores={corredores} nivel={noNivel} filtro={filtro} atual={rua || (escolhido?.rua ?? '')} escolhido={escolhido} onEscolher={escolher} />
              : <Mapa2D corredores={corredores} nivel={noNivel} filtro={filtro} escolhido={escolhido} achados={achados} onEscolher={escolher} />)}
            {!em3d && todos.length > 0 && (
              <div className="mp__legenda">
                {['livre', 'ocupada', 'agendada', 'dta', 'retida'].map((s) => <span key={s}><i style={{ background: SITUACOES[s].cor }} aria-hidden="true" />{SITUACOES[s].nome}</span>)}
                {!nivel && <small>Cada quadro junta os níveis e mostra o que mais importa.</small>}
              </div>
            )}
          </section>
          <Detalhe slot={escolhido} lado={lado} achados={achados} onEscolher={escolher} onHistorico={(lpn) => onAbrir('rastreio', lpn)} />
        </div>
      </main>
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
    </>
  );
}
