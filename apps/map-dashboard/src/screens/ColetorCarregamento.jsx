// Liberar veículo e Carregar do coletor. Liberar lista os agendamentos e abre o detalhe (o que vai ser carregado e o que está separado).
// Carregar mostra os veículos no terminal: escolhe o veículo, inicia e bipa as etiquetas uma a uma até a quantidade agendada.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  coletarEtiqueta, detalharAgendamento, etiquetasPendentesLote, iniciarCarregamento, listarAgendamentos, listarLotes,
  registrarChegada, registroAgendamento, veiculosNoTerminal,
} from '../api/coletor.js';
import { sinal } from '../utils/sinal.js';
import { useLeitor } from './coletor/leitor.js';
import { BotaoCamera } from '../components/BotaoCamera.jsx';
import { useVoltar } from '../utils/voltar.js';

export const STATUS_LABEL = {
  AGENDADO: 'agendado', NO_PATIO: 'no terminal', EM_DOCA: 'em doca', CARREGANDO: 'carregando',
  CONFERIDO: 'conferido', FINALIZADO: 'finalizado', RETIDO_BLOQUEIO: 'retido', NO_SHOW: 'não compareceu',
};

const ROTULO_ACAO = {
  VEICULO_CHEGOU: 'veículo chegou ao terminal',
  CARREGAMENTO_INICIADO: 'carregamento iniciado',
  ETIQUETA_COLETADA: 'etiqueta coletada',
  CARREGAMENTO_CONCLUIDO: 'carregamento concluído',
  ETIQUETA_SEPARADA: 'etiqueta separada (Heap)',
  ENDERECADA: 'etiqueta endereçada',
  TRANSFERIDA: 'etiqueta transferida',
};

// Data e hora do agendamento no horário de Brasília (ex.: 21/12 e 14:30).
const dia = (iso) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
const horaDe = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

export function mensagemDe(error) {
  return error instanceof ApiError ? error.message : 'Sem conexão com o servidor. Tente de novo.';
}

// Detalhe: tudo o que vai ser carregado, com separação e coleta de cada etiqueta.
export function VisaoDetalhe({ token, codigo, onVoltar, onErro, onResultado }) {
  const [dados, setDados] = useState(null);
  const [lotes, setLotes] = useState(null);
  const [lote, setLote] = useState(null);
  const [registro, setRegistro] = useState([]);
  useVoltar(true, onVoltar);

  async function carregar() {
    try {
      const [d, l, r] = await Promise.all([detalharAgendamento(token, codigo), listarLotes(token, codigo), registroAgendamento(token, codigo)]);
      setDados(d); setLotes(l); setRegistro(r);
    } catch (error) { onErro(mensagemDe(error)); }
  }
  useEffect(() => { carregar(); }, [codigo]);

  if (lote) return <VisaoLote token={token} codigo={codigo} lote={lote} onVoltar={() => { setLote(null); carregar(); }} onErro={onErro} />;

  async function chegou() {
    try {
      const r = await registrarChegada(token, codigo);
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      await carregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (!dados || !lotes) return <section className="col-conteudo"><p className="col-ajuda">Carregando…</p></section>;
  return (
    <section className="col-conteudo" aria-label="Detalhe do agendamento">
      <h1 className="col-titulo">{dados.placa} · {dados.transportadora ?? '—'}</h1>
      <p className="col-ajuda">{dados.veiculo ?? 'Veículo não informado'} · {STATUS_LABEL[dados.status] ?? dados.status}</p>
      <ul className="col-lista">
        <li><strong>Separadas:</strong> {dados.resumo.separadas} de {dados.resumo.total}</li>
        <li><strong>Coletadas:</strong> {dados.resumo.coletadas} de {dados.resumo.total}</li>
        {dados.iniciadoPor && <li><strong>Iniciado por:</strong> {dados.iniciadoPor}</li>}
      </ul>
      {dados.status === 'AGENDADO' && (
        <button type="button" className="col-botao" onClick={chegou}>Liberar chegada</button>
      )}
      <ul className="col-lista">
        {lotes.map((l) => (
          <li key={l.lote} className="col-lista__toque">
            <button type="button" onClick={() => setLote(l.lote)}>
              <strong>Lote {l.lote}</strong>
              <span>{l.etiquetasSeparadas} de {l.etiquetas} etiquetas separadas · {Math.round(l.volumes)} volumes</span>
            </button>
          </li>
        ))}
      </ul>
      <h2 className="col-subtitulo">Registro</h2>
      {registro.length === 0 && <p className="col-ajuda">Nenhuma ação registrada ainda.</p>}
      <ul className="col-lista">
        {registro.map((e, i) => (
          <li key={`${e.quando}-${i}`}>
            <strong>{new Date(e.quando).toLocaleString('pt-BR')}</strong>
            <span>{ROTULO_ACAO[e.acao] ?? e.acao} · por {e.quem}{e.alvo ? ` · ${e.alvo}` : ''}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Etiquetas de um lote que ainda faltam separar (estão fora da área de separação).
export function VisaoLote({ token, codigo, lote, onVoltar, onErro }) {
  const [etiquetas, setEtiquetas] = useState(null);
  useVoltar(true, onVoltar);

  useEffect(() => {
    etiquetasPendentesLote(token, codigo, lote).then(setEtiquetas).catch((error) => onErro(mensagemDe(error)));
  }, [token, codigo, lote]);

  return (
    <section className="col-conteudo" aria-label="Etiquetas a separar">
      <h1 className="col-titulo">Lote {lote}</h1>
      <p className="col-ajuda">Etiquetas que ainda faltam separar para a área Heap.</p>
      {etiquetas === null && <p className="col-ajuda">Carregando…</p>}
      {etiquetas && etiquetas.length === 0 && <p className="col-ajuda">Todas as etiquetas deste lote já estão separadas.</p>}
      {etiquetas && etiquetas.length > 0 && (
        <ul className="col-lista">
          {etiquetas.map((e) => (
            <li key={e.etiqueta}>
              <strong>{e.etiqueta}</strong>
              <span>{Math.round(e.volumes ?? 0)} volumes · hoje em {e.endereco ?? 'sem posição'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Veículos agendados, do mais cedo ao mais tarde. Tocar no veículo mostra os lotes; Liberar chegada põe no terminal.
export function VisaoLiberar({ token, onErro, onResultado }) {
  const [lista, setLista] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [periodo, setPeriodo] = useState('hoje');
  const [versao, setVersao] = useState(0);
  const recarregar = () => setVersao((v) => v + 1);

  useEffect(() => {
    let ativo = true;
    setLista(null);
    listarAgendamentos(token, periodo).then((l) => ativo && setLista(l)).catch((error) => { if (ativo) { setLista([]); onErro(mensagemDe(error)); } });
    return () => { ativo = false; };
  }, [token, periodo, versao]);

  async function liberarChegada(codigo) {
    try {
      const r = await registrarChegada(token, codigo);
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      recarregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (aberto) return <VisaoDetalhe token={token} codigo={aberto} onVoltar={() => { setAberto(null); recarregar(); }} onErro={onErro} onResultado={onResultado} />;
  return (
    <section className="col-conteudo" aria-label="Veículos agendados">
      <div className="col-alternar" role="group" aria-label="Período">
        {[['hoje', 'Hoje'], ['futuros', 'Próximos dias']].map(([v, r]) => <button key={v} type="button" aria-pressed={periodo === v} onClick={() => setPeriodo(v)}>{r}</button>)}
      </div>
      {lista === null && <p className="col-ajuda" role="status">Carregando…</p>}
      {lista?.length === 0 && <p className="col-vazio">{periodo === 'hoje' ? 'Nenhum veículo esperado para hoje.' : 'Nenhum agendamento nos próximos dias.'}</p>}
      <ul className="col-lista">
        {lista?.map((a) => (
          <li key={a.agendamento} className="col-lista__toque">
            <button type="button" onClick={() => setAberto(a.agendamento)}>
              <span className="col-horario">{dia(a.agendadoPara)} às {horaDe(a.agendadoPara)}</span>
              <strong>{a.placa} · {a.transportadora ?? '—'}</strong>
              <span>{a.etiquetasSeparadas} de {a.etiquetasTotal} etiquetas separadas · {Math.round(Number(a.volumes))} volumes</span>
            </button>
            <button type="button" className="col-botao" onClick={() => liberarChegada(a.agendamento)}>Liberar chegada</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ULTIMAS_COLETADAS = 5;

// Carregar: veículos no terminal → iniciar → bipar etiquetas uma a uma → completo.
export function VisaoCarregar({ token, bloqueado, onResultado, onErro }) {
  const [veiculos, setVeiculos] = useState(null);
  const [escolhido, setEscolhido] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [etiqueta, setEtiqueta] = useState('');
  const [feito, setFeito] = useState('');
  const [enviando, setEnviando] = useState(false);
  const campo = useRef(null);
  const ocupado = useRef(false);
  useLeitor(campo);
  // Veículo aberto agora: resposta que chega depois de sair dele é ignorada.
  const atual = useRef(null);

  async function carregarVeiculos() {
    try { setVeiculos(await veiculosNoTerminal(token)); } catch (error) { setVeiculos([]); onErro(mensagemDe(error)); }
  }
  async function carregarDetalhe(codigo) {
    const d = await detalharAgendamento(token, codigo);
    if (atual.current === codigo) setDetalhe(d);
  }
  useEffect(() => { carregarVeiculos(); return () => { atual.current = null; }; }, []);
  useEffect(() => { if (!bloqueado) campo.current?.focus(); }, [bloqueado, detalhe?.status]);

  function voltar() {
    atual.current = null;
    setEscolhido(null); setDetalhe(null); setEtiqueta(''); setFeito('');
    carregarVeiculos();
  }
  useVoltar(Boolean(escolhido), voltar);

  async function selecionar(codigo) {
    atual.current = codigo;
    setEscolhido(codigo);
    try { await carregarDetalhe(codigo); } catch (error) { voltar(); onErro(mensagemDe(error)); }
  }
  async function iniciar() {
    try {
      const r = await iniciarCarregamento(token, escolhido);
      if (r.resultado !== 'ALLOW') onResultado({ ok: false, texto: r.mensagem });
      await carregarDetalhe(escolhido);
    } catch (error) { onErro(mensagemDe(error)); }
  }
  async function bipar(valor) {
    const lpn = valor.trim().toUpperCase();
    if (!lpn || ocupado.current) return;
    const codigo = escolhido;
    ocupado.current = true;
    setEnviando(true); setEtiqueta(''); setFeito('');
    try {
      const r = await coletarEtiqueta(token, { agendamento: codigo, lpn });
      if (atual.current !== codigo) return;
      if (r.resultado === 'ALLOW') { sinal(true); setFeito(r.mensagem); } else onResultado({ ok: false, texto: r.mensagem });
      await carregarDetalhe(codigo);
    } catch (error) { if (atual.current === codigo) onErro(mensagemDe(error)); } finally {
      ocupado.current = false;
      setEnviando(false);
    }
  }

  if (!escolhido) {
    return (
      <section className="col-conteudo" aria-label="Veículos no terminal">
        <p className="col-ajuda">Escolha o veículo que está no terminal.</p>
        {veiculos === null && <p className="col-ajuda" role="status">Carregando…</p>}
        {veiculos?.length === 0 && <p className="col-vazio">Nenhum veículo no terminal agora. Libere a chegada em Liberar veículo.</p>}
        <ul className="col-lista">
          {veiculos?.map((v) => (
            <li key={v.agendamento} className="col-lista__toque">
              <button type="button" onClick={() => selecionar(v.agendamento)}>
                <strong>{v.placa} · {v.transportadora ?? '—'}</strong>
                <span>{v.veiculo ?? '—'} · {STATUS_LABEL[v.status] ?? v.status}{v.iniciadoPor ? ` · iniciado por ${v.iniciadoPor}` : ''}</span>
                <span className="col-lista__acao">{v.status === 'CARREGANDO' ? 'Continuar' : 'Abrir'} →</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (!detalhe) return <section className="col-conteudo"><p className="col-ajuda" role="status">Carregando…</p></section>;

  const { total, coletadas, separadas } = detalhe.resumo;
  const veiculo = <p className="col-veiculo"><strong>{detalhe.placa}</strong> {detalhe.transportadora ?? '—'}</p>;
  if (['CONFERIDO', 'FINALIZADO'].includes(detalhe.status)) {
    return (
      <section className="col-conteudo" aria-label="Carregamento completo">
        {veiculo}
        <p className="col-feito" role="status">Carregamento completo: {coletadas} de {total} etiquetas.</p>
        <button type="button" className="col-botao" onClick={voltar}>Escolher outro veículo</button>
      </section>
    );
  }
  if (detalhe.status !== 'CARREGANDO') {
    return (
      <section className="col-conteudo" aria-label="Iniciar carregamento">
        {veiculo}
        <p className="col-contagem"><b>{total}</b> etiquetas para carregar<br />{separadas} já na área de separação</p>
        <button type="button" className="col-botao" onClick={iniciar}>Iniciar carregamento</button>
      </section>
    );
  }
  return (
    <section className="col-conteudo" aria-label="Coleta de etiquetas">
      {veiculo}
      <div className="col-contagem"><b>{coletadas} de {total}</b><progress max={total} value={coletadas} aria-label="Etiquetas carregadas" /></div>
      {feito && <p className="col-feito" role="status">{feito}</p>}
      <form className="col-passo" onSubmit={(e) => { e.preventDefault(); bipar(campo.current.value); }}>
        <label className="col-campo"><span>Bipe a etiqueta que está entrando no veículo</span>
          <input ref={campo} className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} readOnly={enviando} placeholder="Bipe ou digite"
            value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} />
        </label>
        <BotaoCamera campo={campo} />
        <button type="submit" className="col-botao" disabled={!etiqueta.trim() || enviando}>Confirmar</button>
      </form>
      {coletadas > 0 && <h2 className="col-subtitulo">Últimas carregadas</h2>}
      <ul className="col-lista">
        {detalhe.etiquetas.filter((e) => e.coletada).slice(-ULTIMAS_COLETADAS).reverse().map((e) => <li key={e.etiqueta}><strong>{e.etiqueta}</strong><span>por {e.coletadaPor}</span></li>)}
      </ul>
    </section>
  );
}
