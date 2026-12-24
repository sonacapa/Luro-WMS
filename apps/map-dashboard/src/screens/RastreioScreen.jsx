// Rastreio de etiqueta: trilha completa (quem, quando e o quê) para fiscalização e apuração de divergências.
import { useState } from 'react';
import { ApiError } from '../api/client.js';
import { trilhaDaEtiqueta } from '../api/rastreio.js';
import '../styles/usuarios.css';

const ACOES = {
  ETIQUETA_SEPARADA: 'Separada (Heap)', ETIQUETA_COLETADA: 'Coletada no carregamento', ENDERECADA: 'Endereçada',
  TRANSFERIDA: 'Transferida', STATUS_CHANGED: 'Mudança de status', INSERT: 'Trava aplicada', UPDATE: 'Trava alterada/baixada',
  AVARIA_NO_ARMAZEM: 'Avaria registrada no armazém', AVARIADOS_SEPARADOS: 'Volumes avariados separados', ETIQUETA_GERADA_PARA_AVARIA: 'Gerada para os avariados',
  ETIQUETA_GERADA_DESOVA: 'Gerada na desova', ETIQUETA_CANCELADA_DESOVA: 'Cancelada na desova',
  MOVIMENTO_PUTAWAY: 'Movimento: endereçamento', MOVIMENTO_TRANSFERENCIA: 'Movimento: transferência', MOVIMENTO_CARGA: 'Movimento: carga',
};

function detalhe(e) {
  const d = e.detalhes ?? {};
  if (e.acao === 'STATUS_CHANGED') return `${d.from} → ${d.to}`;
  if (e.acao.startsWith('MOVIMENTO_')) return `${d.de ?? '—'} → ${d.para ?? '—'}`;
  if (e.acao === 'INSERT' || e.acao === 'UPDATE') return `${d.lock_type ?? ''}${d.is_active === false ? ' (baixada)' : ''}`;
  if (e.acao === 'AVARIA_NO_ARMAZEM') return `${d.volumes} volume(s), ${d.peso} kg: ${d.motivo}`;
  if (d.destino) return `destino ${d.destino}`;
  if (d.agendamento) return `agendamento ${d.agendamento} (${d.coletado}/${d.total})`;
  return '';
}

export function RastreioScreen({ session, onBack }) {
  const [lpn, setLpn] = useState('');
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');

  async function buscar(e) {
    e.preventDefault();
    try { setDados(await trilhaDaEtiqueta(session.token, lpn.trim().toUpperCase())); setErro(''); } catch (error) {
      setDados(null);
      setErro(error instanceof ApiError ? error.message : 'Não foi possível buscar a etiqueta.');
    }
  }

  return (
    <main className="usr-page">
      <header className="usr-header">
        <h1>Rastreio de etiqueta</h1>
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onBack}>Voltar</button>
      </header>
      <section className="usr-card">
        <form className="usr-acoes" onSubmit={buscar}>
          <input className="usr-input" style={{ maxWidth: 360 }} placeholder="Etiqueta (LPN)" value={lpn} onChange={(e) => setLpn(e.target.value)} required />
          <button type="submit" className="usr-btn usr-btn--primario">Ver trilha</button>
        </form>
      </section>
      {erro && <p className="usr-aviso usr-aviso--erro" role="alert">{erro}</p>}
      {dados && (
        <>
          <section className="usr-card">
            <h2>{dados.lpn}</h2>
            <p className="usr-aviso">Status {dados.status} · Regime {dados.regime} · Lote {dados.lote ?? '—'} · Posição {dados.endereco ?? '—'} · Travas ativas {dados.travas}</p>
            {dados.origem && (
              <p className="usr-aviso usr-aviso--info">Origem: desova do contêiner <b>{dados.origem.conteiner}</b> · BL master {dados.origem.masterBl} · BL house <b>{dados.origem.houseBl}</b> (CE {dados.origem.ceHouse}) · {dados.origem.consignatario} · regime {dados.origem.regime}</p>
            )}
            {dados.carregamentos.map((c) => (
              <p key={c.agendamento} className="usr-aviso usr-aviso--info">Carregamento: <b>{c.agendamento}</b> · placa {c.placa} · {c.status}{c.coletadaPor ? ` · coletada por ${c.coletadaPor} em ${new Date(c.coletadaEm).toLocaleString('pt-BR')}` : ''}</p>
            ))}
          </section>
          <section className="usr-card" style={{ padding: 0, overflow: 'hidden' }}>
            <table className="usr-tabela">
              <thead><tr><th>Data e hora</th><th>Ação</th><th>Detalhe</th><th>Quem</th></tr></thead>
              <tbody>
                {dados.eventos.length === 0 && <tr><td colSpan={4} className="usr-aviso">Sem eventos registrados.</td></tr>}
                {dados.eventos.map((e, i) => (
                  <tr key={`${e.quando}-${i}`}>
                    <td data-rotulo="Data e hora">{new Date(e.quando).toLocaleString('pt-BR')}</td>
                    <td data-rotulo="Ação">{ACOES[e.acao] ?? e.acao}</td>
                    <td data-rotulo="Detalhe">{detalhe(e)}</td>
                    <td data-rotulo="Quem">{e.quem ?? 'sistema'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  );
}
