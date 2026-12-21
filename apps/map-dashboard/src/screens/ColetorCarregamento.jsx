// Início e Carregar do coletor. Início lista os agendamentos e abre o detalhe (o que vai ser carregado e o que está separado).
// Carregar mostra os veículos no terminal: escolhe o veículo, inicia e bipa as etiquetas uma a uma até a quantidade agendada.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  coletarEtiqueta, detalharAgendamento, etiquetasPendentesLote, iniciarCarregamento, listarAgendamentos, listarLotes,
  registrarChegada, registroAgendamento, veiculosNoTerminal,
} from '../api/coletor.js';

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

function Marca({ ligada, rotulo }) {
  return <span className={ligada ? 'col-ok' : 'col-ajuda'}>{ligada ? '✓' : '—'} {rotulo}</span>;
}

// Detalhe: tudo o que vai ser carregado, com separação e coleta de cada etiqueta.
export function VisaoDetalhe({ token, codigo, onVoltar, onErro }) {
  const [dados, setDados] = useState(null);
  const [lotes, setLotes] = useState(null);
  const [lote, setLote] = useState(null);
  const [registro, setRegistro] = useState([]);

  async function carregar() {
    try {
      setDados(await detalharAgendamento(token, codigo));
      setLotes(await listarLotes(token, codigo));
      setRegistro(await registroAgendamento(token, codigo));
    } catch (error) { onErro(mensagemDe(error)); }
  }
  useEffect(() => { carregar(); }, [codigo]);

  if (lote) return <VisaoLote token={token} codigo={codigo} lote={lote} onVoltar={() => { setLote(null); carregar(); }} onErro={onErro} />;

  async function chegou() {
    try {
      const r = await registrarChegada(token, codigo);
      onErro(r.resultado === 'ALLOW' ? '' : r.mensagem);
      await carregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (!dados || !lotes) return <section className="col-conteudo"><p className="col-ajuda">Carregando…</p></section>;
  return (
    <section className="col-conteudo" aria-label="Detalhe do agendamento">
      <button type="button" className="col-botao col-botao--secundario" onClick={onVoltar}>Voltar</button>
      <h1 className="col-titulo">{dados.placa} · {dados.transportadora ?? '—'}</h1>
      <p className="col-ajuda">{dados.veiculo ?? 'Veículo não informado'} · {STATUS_LABEL[dados.status] ?? dados.status}</p>
      <ul className="col-lista">
        <li><strong>Separadas:</strong> {dados.resumo.separadas} de {dados.resumo.total}</li>
        <li><strong>Coletadas:</strong> {dados.resumo.coletadas} de {dados.resumo.total}</li>
        {dados.iniciadoPor && <li><strong>Iniciado por:</strong> {dados.iniciadoPor}</li>}
      </ul>
      {dados.status === 'AGENDADO' && (
        <button type="button" className="col-botao" onClick={chegou}>Registrar chegada no terminal</button>
      )}
      <ul className="col-lista">
        {lotes.map((l) => (
          <li key={l.lote}>
            <button type="button" className="col-botao col-botao--secundario" onClick={() => setLote(l.lote)}>
              Lote {l.lote}
            </button>
            <span>{Math.round(l.volumes)} volumes · {l.etiquetasSeparadas} de {l.etiquetas} etiquetas separadas ({Math.round(l.volumesSeparados)} volumes)</span>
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

  useEffect(() => {
    etiquetasPendentesLote(token, codigo, lote).then(setEtiquetas).catch((error) => onErro(mensagemDe(error)));
  }, [token, codigo, lote]);

  return (
    <section className="col-conteudo" aria-label="Etiquetas a separar">
      <button type="button" className="col-botao col-botao--secundario" onClick={onVoltar}>Voltar</button>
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

// Início: veículos em aberto, do mais cedo ao mais tarde. Para cada um: ver lotes (olho) e liberar chegada.
export function VisaoInicio({ token, onErro }) {
  const [lista, setLista] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [periodo, setPeriodo] = useState('hoje');

  function recarregar() {
    setLista(null);
    listarAgendamentos(token, periodo).then(setLista).catch((error) => onErro(mensagemDe(error)));
  }
  useEffect(() => { recarregar(); }, [token, periodo]);

  async function liberarChegada(codigo) {
    try {
      const r = await registrarChegada(token, codigo);
      onErro(r.resultado === 'ALLOW' ? '' : r.mensagem);
      recarregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (aberto) return <VisaoDetalhe token={token} codigo={aberto} onVoltar={() => { setAberto(null); recarregar(); }} onErro={onErro} />;
  return (
    <section className="col-conteudo" aria-label="Início">
      <h1 className="col-titulo">Veículos agendados</h1>
      <div className="col-chips" role="tablist" aria-label="Período">
        <button type="button" role="tab" aria-selected={periodo === 'hoje'} className={`col-chip${periodo === 'hoje' ? ' col-chip--ativa' : ''}`} onClick={() => setPeriodo('hoje')}>Hoje</button>
        <button type="button" role="tab" aria-selected={periodo === 'futuros'} className={`col-chip${periodo === 'futuros' ? ' col-chip--ativa' : ''}`} onClick={() => setPeriodo('futuros')}>Futuros</button>
      </div>
      <p className="col-ajuda">Por data e hora do agendamento. Use o olho para ver lotes e etiquetas que faltam separar.</p>
      {lista === null && <p className="col-ajuda">Carregando…</p>}
      {lista && lista.length === 0 && <p className="col-ajuda">{periodo === 'hoje' ? 'Nenhum veículo agendado para hoje.' : 'Nenhum agendamento futuro.'}</p>}
      {lista && lista.length > 0 && (
        <ul className="col-lista">
          {lista.map((a, i) => (
            <li key={a.agendamento}>
              {periodo === 'futuros' && (i === 0 || dia(lista[i - 1].agendadoPara) !== dia(a.agendadoPara)) && (
                <span className="col-dia">{dia(a.agendadoPara)}</span>
              )}
              <span className="col-horario">{dia(a.agendadoPara)} às {horaDe(a.agendadoPara)}</span>
              <strong>{a.placa} · {a.transportadora ?? '—'}</strong>
              <span>{STATUS_LABEL[a.status] ?? a.status} · {a.etiquetasSeparadas} de {a.etiquetasTotal} etiquetas separadas · {Math.round(Number(a.volumes))} volumes</span>
              <div className="col-acoes-linha">
                <button type="button" className="col-botao col-botao--secundario" aria-label={`Ver lotes e etiquetas de ${a.placa}`}
                  onClick={() => setAberto(a.agendamento)}>👁 Lotes</button>
                {a.status === 'AGENDADO' && (
                  <button type="button" className="col-botao" onClick={() => liberarChegada(a.agendamento)}>Liberar chegada</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Carregar: veículos no terminal → iniciar → bipar etiquetas uma a uma.
export function VisaoCarregar({ token, session, onResultado, onErro }) {
  const [veiculos, setVeiculos] = useState(null);
  const [escolhido, setEscolhido] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [etiqueta, setEtiqueta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const campo = useRef(null);

  async function carregarVeiculos() {
    try { setVeiculos(await veiculosNoTerminal(token)); } catch (error) { onErro(mensagemDe(error)); }
  }
  async function carregarDetalhe(codigo) {
    try { setDetalhe(await detalharAgendamento(token, codigo)); } catch (error) { onErro(mensagemDe(error)); }
  }

  useEffect(() => { carregarVeiculos(); }, []);
  useEffect(() => { if (escolhido && detalhe?.status === 'CARREGANDO') campo.current?.focus(); }, [escolhido, detalhe]);

  async function selecionar(codigo) {
    setEscolhido(codigo);
    await carregarDetalhe(codigo);
  }

  async function iniciar() {
    try {
      const r = await iniciarCarregamento(token, escolhido);
      if (r.resultado === 'ALLOW') onResultado({ ok: true, texto: r.mensagem });
      else onResultado({ ok: false, texto: r.mensagem });
      await carregarDetalhe(escolhido);
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }

  async function bipar(valor) {
    const lpn = valor.trim().toUpperCase();
    if (!lpn || enviando) return;
    setEnviando(true);
    try {
      const r = await coletarEtiqueta(token, { agendamento: escolhido, lpn });
      setEtiqueta('');
      if (r.resultado === 'ALLOW') {
        onResultado({ ok: true, texto: r.concluido ? `Carregamento completo: ${r.total} de ${r.total} etiquetas.` : r.mensagem });
      } else {
        onResultado({ ok: false, texto: r.mensagem });
      }
      await carregarDetalhe(escolhido);
    } catch (error) {
      onResultado({ ok: false, texto: mensagemDe(error) });
    } finally {
      setEnviando(false);
      campo.current?.focus();
    }
  }

  function voltar() {
    setEscolhido(null);
    setDetalhe(null);
    setEtiqueta('');
    carregarVeiculos();
  }

  if (!escolhido) {
    return (
      <section className="col-conteudo" aria-label="Veículos no terminal">
        <h1 className="col-titulo">Carregar</h1>
        <p className="col-ajuda">Veículos que já deram entrada no terminal. Escolha um para iniciar.</p>
        {veiculos === null && <p className="col-ajuda">Carregando…</p>}
        {veiculos && veiculos.length === 0 && <p className="col-ajuda">Nenhum veículo no terminal agora.</p>}
        {veiculos && veiculos.length > 0 && (
          <ul className="col-lista">
            {veiculos.map((v) => (
              <li key={v.agendamento}>
                <strong>{v.placa} · {v.transportadora ?? '—'}</strong>
                <span>{v.veiculo ?? '—'} · {STATUS_LABEL[v.status] ?? v.status}{v.iniciadoPor ? ` · iniciado por ${v.iniciadoPor}` : ''}</span>
                <button type="button" className="col-botao" onClick={() => selecionar(v.agendamento)}>
                  {v.status === 'CARREGANDO' ? 'Continuar coleta' : 'Selecionar'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  if (!detalhe) return <section className="col-conteudo"><p className="col-ajuda">Carregando…</p></section>;

  if (detalhe.status !== 'CARREGANDO') {
    return (
      <section className="col-conteudo" aria-label="Iniciar carregamento">
        <button type="button" className="col-botao col-botao--secundario" onClick={voltar}>Voltar</button>
        <h1 className="col-titulo">{detalhe.placa} · {detalhe.transportadora ?? '—'}</h1>
        <p className="col-ajuda">
          {detalhe.resumo.total} etiquetas agendadas · {detalhe.resumo.separadas} separadas.
          Quem inicia fica registrado como {session.user.login}.
        </p>
        <button type="button" className="col-botao" onClick={iniciar}>Iniciar carregamento</button>
      </section>
    );
  }

  const faltam = detalhe.resumo.total - detalhe.resumo.coletadas;
  return (
    <section className="col-conteudo" aria-label="Coleta de etiquetas">
      <button type="button" className="col-botao col-botao--secundario" onClick={voltar}>Trocar de veículo</button>
      <h1 className="col-titulo">{detalhe.placa} · {detalhe.resumo.coletadas} de {detalhe.resumo.total}</h1>
      <p className="col-ajuda">
        Iniciado por {detalhe.iniciadoPor}. Coletor: {session.user.login}. {faltam} etiqueta(s) faltando.
      </p>
      <label className="col-campo">
        <span>Etiqueta (LPN)</span>
        <input ref={campo} className="col-input" value={etiqueta} autoComplete="off" autoCapitalize="characters"
          onChange={(e) => setEtiqueta(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); bipar(etiqueta); } }} />
      </label>
      <ul className="col-lista">
        {detalhe.etiquetas.filter((e) => e.coletada).slice(-8).reverse().map((e) => (
          <li key={e.etiqueta}>
            <strong>{e.etiqueta}</strong>
            <span>coletada por {e.coletadaPor}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
