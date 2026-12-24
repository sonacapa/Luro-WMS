// Tela principal do coletor: abas de Início e Carregar (em ColetorCarregamento) e de Separar, Endereçar, Transferir e Buscar.
// O ✓ de um campo só aparece quando o servidor confirma o valor; campo errado fica com ✗ e o motivo.
import { useEffect, useRef, useState } from 'react';
import {
  buscarColetor, consultarPosicao, enderecarLpn, listarQuadras, separarEtiqueta, sugestoesPosicao, sugestoesSeparacao, transferirLpn,
} from '../api/coletor.js';
import { VisaoCarregar, VisaoInicio, mensagemDe } from './ColetorCarregamento.jsx';
import { VisaoAvaria } from './ColetorAvaria.jsx';
import { VisaoTrocar } from './ColetorTrocar.jsx';
import { aplicarTrava } from '../api/travas.js';
import '../styles/coletor.css';

const ABAS = [
  ['inicio', 'Início'], ['separar', 'Separar'], ['enderecar', 'Endereçar'], ['transferir', 'Transferir'], ['buscar', 'Buscar'],
];

// Resultado em tela cheia: verde com "Próximo", vermelho com o motivo. Fica até o operador confirmar.
export function Resultado({ resultado, onFechar }) {
  if (!resultado) return null;
  const ok = resultado.ok;
  return (
    <div className={`col-resultado ${ok ? 'col-resultado--ok' : 'col-resultado--negado'}`} role="alertdialog" aria-live="assertive">
      <h2>{ok ? 'OK' : 'NEGADO'}</h2>
      <p>{resultado.texto}</p>
      <button type="button" onClick={onFechar} autoFocus>Próximo</button>
    </div>
  );
}

// status: 'ok' (✓, servidor confirmou), 'erro' (✗) ou null (ainda não conferido).
function Campo({ rotulo, valor, onChange, onEnter, onSair, refCampo, status = null, placeholder = '' }) {
  const classe = `col-input${status === 'erro' ? ' col-input--erro' : ''}${status === 'ok' ? ' col-input--ok' : ''}`;
  return (
    <label className="col-campo">
      <span>
        {rotulo}
        {status === 'ok' && <em className="col-ok" aria-label="conferido">✓</em>}
        {status === 'erro' && <em className="col-erro" aria-label="não confere">✗</em>}
      </span>
      <input
        ref={refCampo}
        className={classe}
        value={valor}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => onSair?.()}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }}
      />
    </label>
  );
}

function focar(ref) {
  ref.current?.focus();
}

// Lista de até 5 posições sugeridas: um toque seleciona.
function Sugestoes({ enderecos, onEscolher }) {
  if (!enderecos || enderecos.length === 0) return null;
  return (
    <div className="col-acoes" aria-label="Posições sugeridas">
      {enderecos.map((e) => (
        <button key={e} type="button" className="col-botao col-botao--secundario" onClick={() => onEscolher(e)}>
          {e}
        </button>
      ))}
    </div>
  );
}

// Confere com o servidor se a etiqueta existe no sistema.
async function conferirLpn(token, lpn) {
  if (!lpn) return { status: null };
  try {
    const r = await buscarColetor(token, lpn);
    const achou = r.tipo === 'LPN' && r.itens.length > 0;
    return achou ? { status: 'ok' } : { status: 'erro', motivo: 'Etiqueta não encontrada no sistema.' };
  } catch (error) {
    return { status: 'erro', motivo: mensagemDe(error) };
  }
}

// Confere com o servidor se a posição existe e é do tipo pedido ('RACK' = prateleira, 'SEPARACAO' = área de separação).
async function conferirPosicao(token, codigo, tipos) {
  if (!codigo) return { status: null };
  try {
    const p = await consultarPosicao(token, codigo);
    if (!p.existe) return { status: 'erro', motivo: 'Posição não existe.' };
    if (tipos && !tipos.includes(p.tipo)) {
      return { status: 'erro', motivo: tipos.includes('SEPARACAO') ? 'Esta posição não é da área de separação.' : 'Esta posição não é de prateleira.' };
    }
    return { status: 'ok' };
  } catch (error) {
    return { status: 'erro', motivo: mensagemDe(error) };
  }
}

function VisaoSeparar({ token, onResultado }) {
  const [lpn, setLpn] = useState('');
  const [destino, setDestino] = useState('');
  const [checks, setChecks] = useState({});
  const [sugestoes, setSugestoes] = useState([]);
  const refLpn = useRef(null);
  const refDestino = useRef(null);

  useEffect(() => {
    focar(refLpn);
    sugestoesSeparacao(token).then((r) => setSugestoes(r.enderecos)).catch(() => setSugestoes([]));
  }, [token]);

  async function checarLpn() {
    const r = await conferirLpn(token, lpn);
    setChecks((c) => ({ ...c, lpn: r.status }));
    if (r.motivo) onResultado({ ok: false, texto: r.motivo });
  }
  async function checarDestino() {
    const r = await conferirPosicao(token, destino, ['SEPARACAO']);
    setChecks((c) => ({ ...c, destino: r.status }));
    if (r.motivo) onResultado({ ok: false, texto: r.motivo });
  }

  async function enviar() {
    if (!lpn || !destino) return;
    try {
      const r = await separarEtiqueta(token, { lpn, destino });
      if (r.resultado === 'ALLOW') {
        setLpn(''); setDestino(''); setChecks({});
        onResultado({ ok: true, texto: r.mensagem });
        focar(refLpn);
      } else {
        setChecks((c) => ({ ...c, [r.campo ?? 'lpn']: 'erro' }));
        onResultado({ ok: false, texto: r.mensagem });
      }
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  return (
    <section className="col-conteudo" aria-label="Separação">
      <h1 className="col-titulo">Separar</h1>
      <p className="col-ajuda">Tire a etiqueta da prateleira e leve para a área de separação (Heap). A Heap não tem limite de itens.</p>
      <Campo rotulo="Etiqueta (LPN)" valor={lpn} refCampo={refLpn} status={checks.lpn}
        onChange={(v) => { setLpn(v.trim().toUpperCase()); setChecks((c) => ({ ...c, lpn: null })); }}
        onEnter={() => { checarLpn(); focar(refDestino); }} onSair={checarLpn} />
      <Campo rotulo="Posição na área de separação" valor={destino} refCampo={refDestino} status={checks.destino}
        onChange={(v) => { setDestino(v.trim().toUpperCase()); setChecks((c) => ({ ...c, destino: null })); }}
        onEnter={() => { checarDestino(); enviar(); }} onSair={checarDestino} />
      <Sugestoes enderecos={sugestoes} onEscolher={(e) => { setDestino(e); setChecks((c) => ({ ...c, destino: 'ok' })); }} />
      <div className="col-acoes">
        <button type="button" className="col-botao" disabled={!lpn || !destino} onClick={enviar}>Confirmar separação</button>
      </div>
    </section>
  );
}

function VisaoEnderecar({ token, onResultado }) {
  const [lpn, setLpn] = useState('');
  const [destino, setDestino] = useState('');
  const [checks, setChecks] = useState({});
  const [sugestoes, setSugestoes] = useState([]);
  const [quadras, setQuadras] = useState([]);
  const [quadra, setQuadra] = useState(null);
  const refLpn = useRef(null);
  const refDestino = useRef(null);

  useEffect(() => {
    focar(refLpn);
    listarQuadras(token).then(setQuadras).catch(() => setQuadras([]));
  }, [token]);

  // Sugestões partem da quadra escolhida (primeiras posições livres dela).
  useEffect(() => {
    if (!quadra) { setSugestoes([]); return; }
    sugestoesPosicao(token, quadra).then((r) => setSugestoes(r.enderecos)).catch(() => setSugestoes([]));
  }, [token, quadra]);

  async function checarLpn() {
    const r = await conferirLpn(token, lpn);
    setChecks((c) => ({ ...c, lpn: r.status }));
    if (r.motivo) onResultado({ ok: false, texto: r.motivo });
  }
  async function checarDestino() {
    const r = await conferirPosicao(token, destino, ['RACK']);
    setChecks((c) => ({ ...c, destino: r.status }));
    if (r.motivo) onResultado({ ok: false, texto: r.motivo });
  }

  async function enviar() {
    if (!lpn || !destino) return;
    try {
      const r = await enderecarLpn(token, { lpn, destino });
      if (r.resultado === 'ALLOW') {
        setLpn(''); setDestino(''); setChecks({});
        onResultado({ ok: true, texto: r.mensagem });
        focar(refLpn);
      } else {
        setChecks((c) => ({ ...c, [r.campo ?? 'lpn']: 'erro' }));
        onResultado({ ok: false, texto: r.mensagem });
      }
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  return (
    <section className="col-conteudo" aria-label="Endereçamento">
      <h1 className="col-titulo">Endereçar</h1>
      <p className="col-ajuda">Bipe a etiqueta que está sem posição e escolha a posição de destino.</p>
      <Campo rotulo="Etiqueta (LPN)" valor={lpn} refCampo={refLpn} status={checks.lpn}
        onChange={(v) => { setLpn(v.trim().toUpperCase()); setChecks((c) => ({ ...c, lpn: null })); }}
        onEnter={() => { checarLpn(); focar(refDestino); }} onSair={checarLpn} />
      <Campo rotulo="Posição de destino" valor={destino} refCampo={refDestino} status={checks.destino}
        onChange={(v) => { setDestino(v.trim().toUpperCase()); setChecks((c) => ({ ...c, destino: null })); }}
        onEnter={() => { checarDestino(); enviar(); }} onSair={checarDestino} />
      <div className="col-campo">
        <span>Quadra inicial</span>
        <div className="col-chips">
          {quadras.map((q) => (
            <button key={q.quadra} type="button" className={`col-chip${quadra === q.quadra ? ' col-chip--ativa' : ''}`}
              onClick={() => setQuadra(q.quadra)} disabled={q.livres === 0}>
              {q.quadra} <small>{q.livres} livres</small>
            </button>
          ))}
        </div>
      </div>
      {quadra && sugestoes.length === 0 && <p className="col-ajuda">Sem posição livre na quadra {quadra}.</p>}
      <Sugestoes enderecos={sugestoes} onEscolher={(e) => { setDestino(e); setChecks((c) => ({ ...c, destino: 'ok' })); }} />
      <div className="col-acoes">
        <button type="button" className="col-botao" disabled={!lpn || !destino} onClick={enviar}>Confirmar endereçamento</button>
      </div>
    </section>
  );
}

function VisaoTransferir({ token, onResultado }) {
  const [campos, setCampos] = useState({ origem: '', lpn: '', destino: '' });
  const [checks, setChecks] = useState({});
  const refs = { origem: useRef(null), lpn: useRef(null), destino: useRef(null) };
  const avancar = { origem: 'lpn', lpn: 'destino', destino: null };

  useEffect(() => focar(refs.origem), []);

  async function checar(campo) {
    const valor = campos[campo];
    const r = campo === 'lpn' ? await conferirLpn(token, valor) : await conferirPosicao(token, valor, ['RACK', 'SEPARACAO']);
    setChecks((c) => ({ ...c, [campo]: r.status }));
    if (r.motivo) onResultado({ ok: false, texto: r.motivo });
  }

  async function enviar() {
    if (!campos.origem || !campos.lpn || !campos.destino) return;
    try {
      const r = await transferirLpn(token, campos);
      if (r.resultado === 'ALLOW') {
        setCampos({ origem: '', lpn: '', destino: '' }); setChecks({});
        onResultado({ ok: true, texto: r.mensagem });
        focar(refs.origem);
      } else {
        setChecks((c) => ({ ...c, [r.campo ?? 'lpn']: 'erro' }));
        onResultado({ ok: false, texto: r.mensagem });
      }
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  const rotulos = { origem: 'Posição de origem', lpn: 'Etiqueta (LPN)', destino: 'Posição de destino' };
  return (
    <section className="col-conteudo" aria-label="Transferência">
      <h1 className="col-titulo">Transferir</h1>
      <p className="col-ajuda">Bipe a posição de origem, a etiqueta e a posição de destino.</p>
      {['origem', 'lpn', 'destino'].map((campo) => (
        <Campo key={campo} rotulo={rotulos[campo]} valor={campos[campo]} refCampo={refs[campo]} status={checks[campo]}
          onChange={(v) => { setCampos((a) => ({ ...a, [campo]: v.trim().toUpperCase() })); setChecks((c) => ({ ...c, [campo]: null })); }}
          onEnter={() => { checar(campo); if (avancar[campo]) focar(refs[avancar[campo]]); else enviar(); }}
          onSair={() => checar(campo)} />
      ))}
      <div className="col-acoes">
        <button type="button" className="col-botao" onClick={enviar}>Confirmar transferência</button>
      </div>
    </section>
  );
}

// Avaria não está aqui: ela é registrada com foto, peso e medidas em Registrar avaria.
const TIPOS_TRAVA = [['BLOQ_RFB', 'Receita Federal'], ['BLOQ_ANVISA', 'ANVISA'], ['BLOQ_MAPA', 'MAPA'], ['BLOQ_DTA', 'DTA'], ['BLOQ_LACRE', 'Lacre'], ['BLOQ_COMERCIAL', 'Comercial']];

// Bloqueio rápido de uma etiqueta pelo coletor (a baixa é feita no painel, módulo Travas).
function BloquearEtiqueta({ token, lpn, onResultado, onFeito }) {
  const [tipo, setTipo] = useState(TIPOS_TRAVA[0][0]);
  const [motivo, setMotivo] = useState('');
  async function enviar() {
    if (!motivo.trim()) return onResultado({ ok: false, texto: 'Informe o motivo do bloqueio.' });
    try {
      await aplicarTrava(token, lpn, { tipo, motivo });
      onResultado({ ok: true, texto: `Etiqueta ${lpn} bloqueada.` });
      onFeito();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  return (
    <div className="col-acoes">
      <select className="col-input" value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo de bloqueio">
        {TIPOS_TRAVA.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
      <input className="col-input" placeholder="Motivo do bloqueio" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <button type="button" className="col-botao" onClick={enviar}>Bloquear etiqueta</button>
    </div>
  );
}

function VisaoBuscar({ token, podeTravar, onResultado }) {
  const [bloqueando, setBloqueando] = useState(null);
  const [termo, setTermo] = useState('');
  const [itens, setItens] = useState(null);
  const ref = useRef(null);

  useEffect(() => focar(ref), []);

  async function buscar() {
    if (!termo.trim()) return;
    try {
      const r = await buscarColetor(token, termo.trim());
      setItens(r.itens);
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  return (
    <section className="col-conteudo" aria-label="Busca">
      <h1 className="col-titulo">Buscar</h1>
      <Campo rotulo="Etiqueta ou posição" valor={termo} refCampo={ref}
        onChange={(v) => setTermo(v.trim().toUpperCase())} onEnter={buscar} />
      <button type="button" className="col-botao" onClick={buscar}>Buscar</button>
      {itens && itens.length === 0 && <p className="col-ajuda">Nada encontrado.</p>}
      {itens && itens.length > 0 && (
        <ul className="col-lista">
          {itens.map((item) => (
            <li key={item.lpn}>
              <strong>{item.lpn}</strong>
              <span>Posição: {item.endereco ?? 'sem posição'}</span>
              <span>Regime: {item.regime} · Status: {item.status}{item.lote ? ` · Lote ${item.lote}` : ''}</span>
              {item.dtaVencida && <span className="col-alerta">⚠ DTA vencida em {new Date(item.dtaVence).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</span>}
              {item.travas > 0 && <span className="col-alerta">⛔ Etiqueta com {item.travas} trava(s) ativa(s)</span>}
              {podeTravar && bloqueando !== item.lpn && (
                <button type="button" className="col-botao col-botao--secundario" onClick={() => setBloqueando(item.lpn)}>Bloquear</button>
              )}
              {podeTravar && bloqueando === item.lpn && (
                <BloquearEtiqueta token={token} lpn={item.lpn} onResultado={onResultado} onFeito={() => setBloqueando(null)} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MenuColetor({ onEscolher }) {
  const cards = [['carregar', 'Carregamento', 'Bipar etiquetas no veículo'], ['liberar', 'Liberar veículos', 'Agendamentos de hoje e futuros'], ['avaria', 'Registrar avaria', 'Carga avariada no armazém'], ['trocar', 'Trocar etiqueta', 'Carga de BL desconsolidado']];
  return (
    <section className="col-conteudo col-menu" aria-label="Operações">
      {cards.map(([k, t, d]) => (
        <button key={k} type="button" className="col-card-menu" onClick={() => onEscolher(k)}><strong>{t}</strong><small>{d}</small></button>
      ))}
    </section>
  );
}

export function ColetorScreen({ session, onExit }) {
  const [aba, setAba] = useState('inicio');
  const [resultado, setResultado] = useState(null);
  const [erroGeral, setErroGeral] = useState('');
  const token = session.token;
  const aoErro = (texto) => setErroGeral(texto);

  const visoes = {
    inicio: <MenuColetor onEscolher={setAba} />,
    liberar: <VisaoInicio token={token} onErro={aoErro} />,
    carregar: <VisaoCarregar token={token} session={session} onResultado={setResultado} onErro={aoErro} />,
    separar: <VisaoSeparar token={token} onResultado={setResultado} />,
    enderecar: <VisaoEnderecar token={token} onResultado={setResultado} />,
    transferir: <VisaoTransferir token={token} onResultado={setResultado} />,
    avaria: <VisaoAvaria token={token} onResultado={setResultado} />,
    trocar: <VisaoTrocar token={token} onResultado={setResultado} />,
    buscar: <VisaoBuscar token={token} podeTravar={['OPERADOR', 'COORDENADOR', 'ADMIN'].includes(session.user.role)} onResultado={setResultado} />,
  };

  return (
    <div className="col-app">
      <header className="col-topo">
        <div>
          <strong>{session.user.fullName}</strong>
          <small>Coletor · {session.user.role}</small>
        </div>
        <button type="button" className="col-sair" onClick={onExit}>Sair</button>
      </header>
      {erroGeral && <p className="col-aviso" role="alert">{erroGeral}</p>}
      {visoes[aba]}
      <nav className="col-nav" aria-label="Operações do coletor">
        {ABAS.map(([chave, rotulo]) => (
          <button key={chave} type="button" aria-current={aba === chave ? 'page' : undefined}
            onClick={() => { setAba(chave); setErroGeral(''); }}>
            {rotulo}
          </button>
        ))}
      </nav>
      <Resultado resultado={resultado} onFechar={() => setResultado(null)} />
    </div>
  );
}
