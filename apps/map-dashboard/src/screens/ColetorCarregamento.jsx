// Início e Carregar do coletor. Início lista os agendamentos e abre o detalhe (o que vai ser carregado e o que está separado).
// Carregar mostra os veículos no terminal: escolhe o veículo, inicia e bipa as etiquetas uma a uma até a quantidade agendada.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  coletarEtiqueta, detalharAgendamento, iniciarCarregamento, listarAgendamentos, registrarChegada, veiculosNoTerminal,
} from '../api/coletor.js';

export const STATUS_LABEL = {
  AGENDADO: 'agendado', NO_PATIO: 'no terminal', EM_DOCA: 'em doca', CARREGANDO: 'carregando',
  CONFERIDO: 'conferido', FINALIZADO: 'finalizado', RETIDO_BLOQUEIO: 'retido', NO_SHOW: 'não compareceu',
};

export function mensagemDe(error) {
  return error instanceof ApiError ? error.message : 'Sem conexão com o servidor. Tente de novo.';
}

function Marca({ ligada, rotulo }) {
  return <span className={ligada ? 'col-ok' : 'col-ajuda'}>{ligada ? '✓' : '—'} {rotulo}</span>;
}

// Detalhe: tudo o que vai ser carregado, com separação e coleta de cada etiqueta.
export function VisaoDetalhe({ token, codigo, onVoltar, onErro }) {
  const [dados, setDados] = useState(null);

  async function carregar() {
    try { setDados(await detalharAgendamento(token, codigo)); } catch (error) { onErro(mensagemDe(error)); }
  }
  useEffect(() => { carregar(); }, [codigo]);

  async function chegou() {
    try {
      const r = await registrarChegada(token, codigo);
      onErro(r.resultado === 'ALLOW' ? '' : r.mensagem);
      await carregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (!dados) return <section className="col-conteudo"><p className="col-ajuda">Carregando…</p></section>;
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
        {dados.etiquetas.map((e) => (
          <li key={e.etiqueta}>
            <strong>{e.etiqueta}</strong>
            <span>Lote {e.lote ?? '—'} · {e.volumes ?? '—'} vol. · {e.endereco ?? 'sem posição'}</span>
            <span>
              <Marca ligada={e.separada} rotulo="separada" />{' '}
              <Marca ligada={e.coletada} rotulo={e.coletada ? `coletada por ${e.coletadaPor}` : 'não coletada'} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function VisaoInicio({ token, onErro }) {
  const [lista, setLista] = useState(null);
  const [aberto, setAberto] = useState(null);

  useEffect(() => {
    listarAgendamentos(token).then(setLista).catch((error) => onErro(mensagemDe(error)));
  }, [token, onErro]);

  if (aberto) return <VisaoDetalhe token={token} codigo={aberto} onVoltar={() => setAberto(null)} onErro={onErro} />;
  return (
    <section className="col-conteudo" aria-label="Início">
      <h1 className="col-titulo">Hoje</h1>
      <p className="col-ajuda">Toque em um agendamento para ver o que vai ser carregado.</p>
      {lista === null && <p className="col-ajuda">Carregando…</p>}
      {lista && lista.length === 0 && <p className="col-ajuda">Nenhum agendamento para hoje.</p>}
      {lista && lista.length > 0 && (
        <ul className="col-lista">
          {lista.map((a) => (
            <li key={a.agendamento}>
              <button type="button" className="col-botao col-botao--secundario" onClick={() => setAberto(a.agendamento)}>
                {a.placa} · {a.transportadora ?? '—'}
              </button>
              <span>{STATUS_LABEL[a.status] ?? a.status} · {Math.round(Number(a.quantidadeColetada))} de {Math.round(Number(a.quantidadeAgendada))} etiquetas coletadas</span>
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
