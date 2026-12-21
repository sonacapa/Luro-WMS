// Tela do coletor: conferente (carregamento 3-way) e operador (endereçamento, transferência e busca).
// Pensada para celular e leitor de código de barras: o campo tem foco, o Enter avança, o resultado ocupa a tela.
import { useEffect, useRef, useState } from 'react';
import {
  buscarColetor, enderecarLpn, separarEtiqueta, sugestaoPosicao, sugestaoSeparacao, transferirLpn,
} from '../api/coletor.js';
import { VisaoCarregar, VisaoInicio, mensagemDe } from './ColetorCarregamento.jsx';
import '../styles/coletor.css';

const ABAS = [
  ['inicio', 'Início'], ['carregar', 'Carregar'], ['separar', 'Separar'], ['enderecar', 'Endereçar'], ['transferir', 'Transferir'], ['buscar', 'Buscar'],
];

// Resultado em tela cheia: verde com "Próximo", vermelho com o motivo. Fica até o operador confirmar.
function Resultado({ resultado, onFechar }) {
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

function Campo({ rotulo, valor, onChange, onEnter, refCampo, erro = false, ok = false, placeholder = '' }) {
  const classe = `col-input${erro ? ' col-input--erro' : ''}${ok ? ' col-input--ok' : ''}`;
  return (
    <label className="col-campo">
      <span>{rotulo}{valor && <em className="col-ok" aria-label="preenchido">✓</em>}</span>
      <input
        ref={refCampo}
        className={classe}
        value={valor}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }}
      />
    </label>
  );
}

function focar(ref) {
  ref.current?.focus();
}

function VisaoSeparar({ token, onResultado }) {
  const [lpn, setLpn] = useState('');
  const [destino, setDestino] = useState('');
  const [erroCampo, setErroCampo] = useState(null);
  const refLpn = useRef(null);
  const refDestino = useRef(null);

  useEffect(() => focar(refLpn), []);

  async function sugerir() {
    try {
      const { endereco } = await sugestaoSeparacao(token);
      if (endereco) setDestino(endereco);
      else onResultado({ ok: false, texto: 'Não há posição livre na área de separação.' });
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  async function enviar() {
    if (!lpn || !destino) return;
    try {
      const r = await separarEtiqueta(token, { lpn, destino });
      if (r.resultado === 'ALLOW') {
        setLpn(''); setDestino(''); setErroCampo(null);
        onResultado({ ok: true, texto: r.mensagem });
        focar(refLpn);
      } else {
        setErroCampo(r.campo);
        onResultado({ ok: false, texto: r.mensagem });
      }
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  return (
    <section className="col-conteudo" aria-label="Separação">
      <h1 className="col-titulo">Separar</h1>
      <p className="col-ajuda">Bipe a etiqueta que está na prateleira e a posição da área de separação onde ela vai ficar.</p>
      <Campo rotulo="Etiqueta (LPN)" valor={lpn} refCampo={refLpn} erro={erroCampo === 'lpn'}
        onChange={(v) => setLpn(v.trim().toUpperCase())} onEnter={() => focar(refDestino)} />
      <Campo rotulo="Posição na área de separação" valor={destino} refCampo={refDestino} erro={erroCampo === 'destino'}
        onChange={(v) => setDestino(v.trim().toUpperCase())} onEnter={enviar} />
      <div className="col-acoes">
        <button type="button" className="col-botao col-botao--secundario" onClick={sugerir}>Usar posição sugerida</button>
        <button type="button" className="col-botao" disabled={!lpn || !destino} onClick={enviar}>Confirmar separação</button>
      </div>
    </section>
  );
}

function VisaoEnderecar({ token, onResultado }) {
  const [lpn, setLpn] = useState('');
  const [destino, setDestino] = useState('');
  const [erroCampo, setErroCampo] = useState(null);
  const refLpn = useRef(null);
  const refDestino = useRef(null);

  useEffect(() => focar(refLpn), []);

  async function sugerir() {
    try {
      const { endereco } = await sugestaoPosicao(token);
      if (endereco) setDestino(endereco);
      else onResultado({ ok: false, texto: 'Não há posição vazia para sugerir.' });
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  async function enviar() {
    if (!lpn || !destino) return;
    try {
      const r = await enderecarLpn(token, { lpn, destino });
      if (r.resultado === 'ALLOW') {
        setLpn(''); setDestino(''); setErroCampo(null);
        onResultado({ ok: true, texto: r.mensagem });
        focar(refLpn);
      } else {
        setErroCampo(r.campo);
        onResultado({ ok: false, texto: r.mensagem });
      }
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  return (
    <section className="col-conteudo" aria-label="Endereçamento">
      <h1 className="col-titulo">Endereçar</h1>
      <p className="col-ajuda">Bipe o LPN que está sem posição e depois a posição de destino.</p>
      <Campo rotulo="LPN" valor={lpn} refCampo={refLpn} erro={erroCampo === 'lpn'}
        onChange={(v) => setLpn(v.trim().toUpperCase())} onEnter={() => focar(refDestino)} />
      <Campo rotulo="Posição de destino" valor={destino} refCampo={refDestino} erro={erroCampo === 'destino'}
        onChange={(v) => setDestino(v.trim().toUpperCase())} onEnter={enviar} />
      <div className="col-acoes">
        <button type="button" className="col-botao col-botao--secundario" onClick={sugerir}>Usar posição sugerida</button>
        <button type="button" className="col-botao" disabled={!lpn || !destino} onClick={enviar}>Confirmar endereçamento</button>
      </div>
    </section>
  );
}

function VisaoTransferir({ token, onResultado }) {
  const [campos, setCampos] = useState({ origem: '', lpn: '', destino: '' });
  const [erroCampo, setErroCampo] = useState(null);
  const refs = { origem: useRef(null), lpn: useRef(null), destino: useRef(null) };

  useEffect(() => focar(refs.origem), []);

  async function enviar() {
    if (!campos.origem || !campos.lpn || !campos.destino) return;
    try {
      const r = await transferirLpn(token, campos);
      if (r.resultado === 'ALLOW') {
        setCampos({ origem: '', lpn: '', destino: '' }); setErroCampo(null);
        onResultado({ ok: true, texto: r.mensagem });
        focar(refs.origem);
      } else {
        setErroCampo(r.campo);
        onResultado({ ok: false, texto: r.mensagem });
      }
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    }
  }

  const avancar = { origem: 'lpn', lpn: 'destino', destino: null };
  const alterar = (campo) => (v) => setCampos((a) => ({ ...a, [campo]: v.trim().toUpperCase() }));

  return (
    <section className="col-conteudo" aria-label="Transferência">
      <h1 className="col-titulo">Transferir</h1>
      <p className="col-ajuda">Bipe a posição de origem, o LPN e a posição de destino.</p>
      {['origem', 'lpn', 'destino'].map((campo) => (
        <Campo key={campo} rotulo={{ origem: 'Posição de origem', lpn: 'LPN', destino: 'Posição de destino' }[campo]}
          valor={campos[campo]} refCampo={refs[campo]} erro={erroCampo === campo}
          onChange={alterar(campo)} onEnter={() => (avancar[campo] ? focar(refs[avancar[campo]]) : enviar())} />
      ))}
      <div className="col-acoes">
        <button type="button" className="col-botao" onClick={enviar}>Confirmar transferência</button>
      </div>
    </section>
  );
}

function VisaoBuscar({ token, onResultado }) {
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
      <Campo rotulo="LPN ou endereço" valor={termo} refCampo={ref}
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
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ColetorScreen({ session, onExit }) {
  const [aba, setAba] = useState('carregar');
  const [resultado, setResultado] = useState(null);
  const [erroGeral, setErroGeral] = useState('');
  const token = session.token;
  const aoErro = (texto) => setErroGeral(texto);

  const visoes = {
    inicio: <VisaoInicio token={token} onErro={aoErro} />,
    carregar: <VisaoCarregar token={token} session={session} onResultado={setResultado} onErro={aoErro} />,
    separar: <VisaoSeparar token={token} onResultado={setResultado} />,
    enderecar: <VisaoEnderecar token={token} onResultado={setResultado} />,
    transferir: <VisaoTransferir token={token} onResultado={setResultado} />,
    buscar: <VisaoBuscar token={token} onResultado={setResultado} />,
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
