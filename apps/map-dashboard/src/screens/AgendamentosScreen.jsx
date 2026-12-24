// Agendamentos (painel): criar sem SQL e conduzir o veículo até a saída.
// Fechar segue a regra de ouro R-04: 0 etiquetas pendentes e 0 travas; com trava o agendamento fica retido.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  chamarParaDoca, criarAgendamento, fecharAgendamento, listarAgendamentosPainel, marcarNaoCompareceu, opcoesDeAgendamento, reverterAgendamento,
} from '../api/agendamentos.js';
import { useVoltar } from '../utils/voltar.js';
import '../styles/usuarios.css';
import '../styles/desova.css';

const STATUS = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Em doca', CARREGANDO: 'Carregando',
  CONFERIDO: 'Conferido', RETIDO_BLOQUEIO: 'Retido', FINALIZADO: 'Finalizado', NO_SHOW: 'Não compareceu',
};
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

const MAX_LOTES_NA_LISTA = 40;

// Lotes que podem sair. Os escolhidos ficam no começo; a busca acha pelo lote ou pelo consignatário.
function EscolherLotes({ lotes, escolhidos, onMudar }) {
  const [busca, setBusca] = useState('');
  const termo = busca.trim().toLowerCase();
  const marcado = (l) => escolhidos.includes(l.lote);
  const achados = lotes.filter((l) => !marcado(l) && (!termo || `${l.lote} ${l.consignatario ?? ''}`.toLowerCase().includes(termo)));
  const visiveis = [...lotes.filter(marcado), ...achados.slice(0, MAX_LOTES_NA_LISTA)];
  const alternar = (lote) => onMudar(escolhidos.includes(lote) ? escolhidos.filter((x) => x !== lote) : [...escolhidos, lote]);
  return (
    <fieldset className="ag-lotes">
      <legend>Lotes que vão sair ({escolhidos.length} escolhido{escolhidos.length === 1 ? '' : 's'})</legend>
      <input className="usr-input" type="search" aria-label="Buscar lote ou consignatário" placeholder="Buscar lote ou consignatário" value={busca} onChange={(e) => setBusca(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      <div className="ag-lotes__lista">
        {visiveis.map((l) => (
          <label key={l.lote} className="dsv-marcar">
            <input type="checkbox" checked={marcado(l)} onChange={() => alternar(l.lote)} />
            <span><b>{l.lote}</b> {l.consignatario ?? ''} <small>{l.etiquetas} etiqueta{l.etiquetas === 1 ? '' : 's'}</small></span>
          </label>
        ))}
        {visiveis.length === 0 && <p className="dsv-nota">Nenhum lote disponível para sair.</p>}
      </div>
      {achados.length > MAX_LOTES_NA_LISTA && <p className="dsv-nota">Mais {achados.length - MAX_LOTES_NA_LISTA} lotes. Digite para achar.</p>}
    </fieldset>
  );
}

function NovoAgendamento({ token, onCriado, onErro }) {
  const [d, setD] = useState({ placa: '', agendadoPara: '', transportadora: '', veiculo: '', doca: '' });
  const [lotes, setLotes] = useState([]);
  const [opcoes, setOpcoes] = useState(null);
  const enviando = useRef(false);
  const campo = (c) => ({ className: 'usr-input', value: d[c], onChange: (e) => setD((x) => ({ ...x, [c]: e.target.value })) });
  useEffect(() => {
    let ativo = true;
    opcoesDeAgendamento(token).then((o) => ativo && setOpcoes(o)).catch((error) => { if (ativo) { setOpcoes({ lotes: [], docas: [] }); onErro(mensagem(error)); } });
    return () => { ativo = false; };
  }, [token]);

  async function enviar(e) {
    e.preventDefault();
    if (enviando.current) return;
    enviando.current = true;
    try {
      if (lotes.length === 0 && !(await confirmar('Nenhum lote escolhido. Criar o agendamento sem carga?'))) return;
      const r = await criarAgendamento(token, { ...d, agendadoPara: new Date(d.agendadoPara).toISOString(), lotes });
      onCriado(`Agendamento ${r.agendamento} criado com ${r.etiquetas} etiqueta(s).`);
    } catch (error) { onErro(mensagem(error)); } finally { enviando.current = false; }
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar} autoComplete="off">
      <div className="dsv-grade">
        <label className="usr-field">Placa<input {...campo('placa')} required placeholder="ABC1D23" /></label>
        <label className="usr-field">Data e hora<input {...campo('agendadoPara')} type="datetime-local" required /></label>
        <label className="usr-field">Transportadora<input {...campo('transportadora')} /></label>
        <label className="usr-field">Veículo<input {...campo('veiculo')} placeholder="Carreta, Truck…" /></label>
        <label className="usr-field">Doca<input {...campo('doca')} list="docas" placeholder="Escolha ou digite" /></label>
        <datalist id="docas">{opcoes?.docas.map((x) => <option key={x} value={x} />)}</datalist>
      </div>
      {opcoes === null ? <p className="usr-aviso">Carregando os lotes…</p> : <EscolherLotes lotes={opcoes.lotes} escolhidos={lotes} onMudar={setLotes} />}
      <button type="submit" className="usr-btn usr-btn--primario">Criar agendamento</button>
    </form>
  );
}

function Agendamento({ a, token, podeConduzir, podeReverter, onFeito, onErro }) {
  const ocupado = useRef(false);
  async function executar(fn, corpo) {
    if (ocupado.current) return;
    ocupado.current = true;
    try {
      const r = await fn(token, a.agendamento, corpo);
      if (r.resultado === 'DENY') onErro(r.mensagem); else onFeito(r.mensagem ?? `Agendamento ${a.agendamento} atualizado.`);
    } catch (error) { onErro(mensagem(error)); } finally { ocupado.current = false; }
  }
  const perguntar = async (texto, acao) => { if (await confirmar(texto)) executar(acao); };
  const alerta = ['RETIDO_BLOQUEIO', 'NO_SHOW'].includes(a.status);
  return (
    <article className="usr-card ag-cartao">
      <div className="dsv-item__linha"><strong className="ag-placa">{a.placa}</strong><span className={`usr-badge ${alerta ? 'usr-badge--pendente' : 'usr-badge--ativo'}`}>{STATUS[a.status] ?? a.status}</span></div>
      <p>{quando(a.agendadoPara)} · {a.doca ?? 'Sem doca'}</p>
      <p>{a.transportadora ?? 'Sem transportadora'}</p>
      <p><b>{a.coletadas} de {a.etiquetas}</b> etiquetas carregadas {a.travadas > 0 && <span className="usr-badge usr-badge--pendente">{a.travadas} travada(s)</span>}</p>
      <small>{a.agendamento}</small>
      {podeConduzir && (
        <div className="usr-acoes">
          {['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status) && (
            <button type="button" className="usr-btn usr-btn--primario" onClick={() => perguntar(`Fechar e expedir ${a.agendamento}? As etiquetas saem do estoque.`, fecharAgendamento)}>Fechar e expedir</button>
          )}
          {a.status === 'NO_PATIO' && <button type="button" className="usr-btn usr-btn--primario" onClick={() => executar(chamarParaDoca, { doca: a.doca })}>Chamar para doca</button>}
          {a.status === 'AGENDADO' && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => perguntar(`Marcar que o veículo de ${a.agendamento} não compareceu?`, marcarNaoCompareceu)}>Não compareceu</button>}
          {podeReverter && a.status !== 'AGENDADO' && (
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => perguntar(`Voltar ${a.agendamento} ao status anterior?`, reverterAgendamento)}>Desfazer status</button>
          )}
        </div>
      )}
    </article>
  );
}

export function AgendamentosScreen({ session, onBack, onSessionExpired, abas }) {
  const [lista, setLista] = useState(null);
  const [criando, setCriando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const podeConduzir = ['COORDENADOR', 'ADMIN'].includes(session.user.role);
  const podeReverter = session.user.role === 'ADMIN';

  const carregar = useCallback(async () => {
    try { setLista(await listarAgendamentosPainel(session.token)); } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setLista((l) => l ?? []);
      setAviso({ tom: 'erro', texto: mensagem(error) });
    }
    return undefined;
  }, [session.token, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);
  useVoltar(criando, () => setCriando(false), 0);

  const ok = (texto) => { setCriando(false); setAviso({ tom: 'ok', texto }); carregar(); };
  const erro = (texto) => { setAviso({ tom: 'erro', texto }); carregar(); };

  return (
    <>
      <Cabecalho titulo={criando ? 'Novo carregamento' : 'Agendamentos'} onSair={onBack}
        acoes={podeConduzir && !criando && <button type="button" className="cab__novo" aria-label="Novo carregamento" onClick={() => setCriando(true)}>Novo</button>}>
        {!criando && abas}
      </Cabecalho>
      <main className={`usr-page dsv ${criando ? '' : 'ag-pagina'}`}>
        {criando && <NovoAgendamento token={session.token} onCriado={ok} onErro={erro} />}
        {!criando && lista === null && <p className="usr-aviso">Carregando…</p>}
        {!criando && lista?.length === 0 && <p className="usr-aviso">Nenhum carregamento agendado.</p>}
        {!criando && (
          <div className="ag-grade">
            {lista?.map((a) => <Agendamento key={a.agendamento} a={a} token={session.token} podeConduzir={podeConduzir} podeReverter={podeReverter} onFeito={ok} onErro={erro} />)}
          </div>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}
