// Agendamentos (painel): criar sem SQL e conduzir o veículo até a saída.
// Fechar segue a regra de ouro R-04: 0 etiquetas pendentes e 0 travas; com trava o agendamento fica retido.
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  chamarParaDoca, criarAgendamento, fecharAgendamento, listarAgendamentosPainel, marcarNaoCompareceu, reverterAgendamento,
} from '../api/agendamentos.js';
import '../styles/usuarios.css';

const STATUS = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Em doca', CARREGANDO: 'Carregando',
  CONFERIDO: 'Conferido', RETIDO_BLOQUEIO: 'Retido', NO_SHOW: 'Não compareceu',
};
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

function NovoAgendamento({ token, onCriado, onErro }) {
  const vazio = { placa: '', agendadoPara: '', transportadora: '', veiculo: '', doca: '', lotes: '' };
  const [d, setD] = useState(vazio);
  const alterar = (c) => (e) => setD((x) => ({ ...x, [c]: e.target.value }));
  async function enviar(e) {
    e.preventDefault();
    try {
      const r = await criarAgendamento(token, {
        ...d, agendadoPara: new Date(d.agendadoPara).toISOString(),
        lotes: d.lotes.split(/[,;\s]+/).map((l) => l.trim()).filter(Boolean),
      });
      setD(vazio);
      onCriado(`Agendamento ${r.agendamento} criado com ${r.etiquetas} etiqueta(s).`);
    } catch (error) { onErro(mensagem(error)); }
  }
  return (
    <section className="usr-card">
      <h2>Novo agendamento</h2>
      <form className="usr-form-grid usr-form-grid--agenda" onSubmit={enviar} autoComplete="off">
        <label className="usr-field">Placa<input className="usr-input" value={d.placa} onChange={alterar('placa')} required placeholder="ABC1D23" /></label>
        <label className="usr-field">Data e hora<input className="usr-input" type="datetime-local" value={d.agendadoPara} onChange={alterar('agendadoPara')} required /></label>
        <label className="usr-field">Transportadora<input className="usr-input" value={d.transportadora} onChange={alterar('transportadora')} /></label>
        <label className="usr-field">Veículo<input className="usr-input" value={d.veiculo} onChange={alterar('veiculo')} placeholder="Carreta, Truck…" /></label>
        <label className="usr-field">Doca<input className="usr-input" value={d.doca} onChange={alterar('doca')} placeholder="DOCA-01" /></label>
        <label className="usr-field">Lotes (separados por vírgula)<input className="usr-input" value={d.lotes} onChange={alterar('lotes')} placeholder="271042, 271043" /></label>
        <button type="submit" className="usr-btn usr-btn--primario">Criar</button>
      </form>
    </section>
  );
}

function Linha({ a, token, podeConduzir, podeReverter, onFeito, onErro }) {
  async function executar(fn, corpo) {
    try {
      const r = await fn(token, a.agendamento, corpo);
      if (r.resultado === 'DENY') onErro(r.mensagem); else onFeito(r.mensagem ?? `Agendamento ${a.agendamento} atualizado.`);
    } catch (error) { onErro(mensagem(error)); }
  }
  const perguntar = async (texto, acao) => { if (await confirmar(texto)) executar(acao); };
  return (
    <tr>
      <td data-rotulo="Agendado">{quando(a.agendadoPara)}</td>
      <td data-rotulo="Placa"><span className="usr-login">{a.placa}</span><br /><small>{a.agendamento}</small></td>
      <td data-rotulo="Transportadora">{a.transportadora ?? '—'}</td>
      <td data-rotulo="Doca">{a.doca ?? '—'}</td>
      <td data-rotulo="Status"><span className={`usr-badge ${['RETIDO_BLOQUEIO', 'NO_SHOW'].includes(a.status) ? 'usr-badge--pendente' : 'usr-badge--ativo'}`}>{STATUS[a.status] ?? a.status}</span></td>
      <td data-rotulo="Etiquetas">{a.coletadas}/{a.etiquetas}{a.travadas > 0 && <span className="usr-badge usr-badge--pendente">{a.travadas} travada(s)</span>}</td>
      <td data-rotulo="Ações">
        {podeConduzir && (
          <div className="usr-acoes">
            {a.status === 'AGENDADO' && <button type="button" className="usr-btn usr-btn--perigo" onClick={() => perguntar(`Marcar que o veículo de ${a.agendamento} não compareceu?`, marcarNaoCompareceu)}>Não compareceu</button>}
            {a.status === 'NO_PATIO' && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => executar(chamarParaDoca, { doca: a.doca })}>Chamar para doca</button>}
            {podeReverter && a.status !== 'AGENDADO' && (
              <button type="button" className="usr-btn usr-btn--secundario" onClick={() => perguntar(`Voltar ${a.agendamento} ao status anterior?`, reverterAgendamento)}>Voltar status</button>
            )}
            {['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status) && (
              <button type="button" className="usr-btn usr-btn--primario" onClick={() => perguntar(`Fechar e expedir ${a.agendamento}? As etiquetas saem do estoque.`, fecharAgendamento)}>Fechar e expedir</button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

export function AgendamentosScreen({ session, onBack, onSessionExpired }) {
  const [lista, setLista] = useState([]);
  const [aviso, setAviso] = useState({ tipo: '', texto: '' });
  const podeConduzir = ['COORDENADOR', 'ADMIN'].includes(session.user.role);
  const podeReverter = session.user.role === 'ADMIN';

  const carregar = useCallback(async () => {
    try { setLista(await listarAgendamentosPainel(session.token)); } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setAviso({ tipo: 'erro', texto: mensagem(error) });
    }
  }, [session.token, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);

  const ok = (texto) => { setAviso({ tipo: 'info', texto }); carregar(); };
  const erro = (texto) => { setAviso({ tipo: 'erro', texto }); carregar(); };

  return (
    <main className="usr-page">
      <header className="usr-header">
        <h1>Agendamentos</h1>
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onBack}>Voltar</button>
      </header>
      {podeConduzir && <NovoAgendamento token={session.token} onCriado={ok} onErro={erro} />}
      <AvisoCentral texto={aviso.texto} tom={aviso.tipo === 'erro' ? 'erro' : 'ok'} onFechar={() => setAviso({ tipo: '', texto: '' })} />
      <section className="usr-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="usr-tabela">
          <thead><tr><th>Agendado</th><th>Placa</th><th>Transportadora</th><th>Doca</th><th>Status</th><th>Etiquetas</th><th>Ações</th></tr></thead>
          <tbody>
            {lista.length === 0 && <tr><td colSpan={7} className="usr-aviso">Nenhum agendamento aberto.</td></tr>}
            {lista.map((a) => <Linha key={a.agendamento} a={a} token={session.token} podeConduzir={podeConduzir} podeReverter={podeReverter} onFeito={ok} onErro={erro} />)}
          </tbody>
        </table>
      </section>
    </main>
  );
}
