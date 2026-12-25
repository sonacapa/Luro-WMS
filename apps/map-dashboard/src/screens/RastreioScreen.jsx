// Rastreio de etiqueta: trilha completa (quem, quando e o quê) para fiscalização e apuração de divergências.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { trilhaDaEtiqueta } from '../api/rastreio.js';
import { ACOES } from '../utils/acoes.js';
import { STATUS_CARGA } from '../utils/carga.js';
import '../styles/usuarios.css';

const situacao = (s) => STATUS_CARGA[s] ?? s;
const CARREGAMENTO = { AGENDADO: 'agendado', NO_PATIO: 'no terminal', EM_DOCA: 'em doca', CARREGANDO: 'carregando', CONFERIDO: 'conferido', RETIDO_BLOQUEIO: 'retido', FINALIZADO: 'finalizado', NO_SHOW: 'não compareceu' };

function detalhe(e) {
  const d = e.detalhes ?? {};
  if (e.acao === 'STATUS_CHANGED') return `${situacao(d.from)} → ${situacao(d.to)}`;
  // Na saída a posição de destino repete a de origem: a carga só deixou o lugar.
  if (e.acao.startsWith('MOVIMENTO_') && d.de && d.de === d.para) return `saiu de ${d.de}`;
  if (e.acao.startsWith('MOVIMENTO_')) return `${d.de ?? '—'} → ${d.para ?? '—'}`;
  if (e.acao === 'INSERT' || e.acao === 'UPDATE') return `${d.lock_type ?? ''}${d.is_active === false ? ' (baixada)' : ''}`;
  if (e.acao === 'AVARIA_NO_ARMAZEM') return `${d.volumes} volume(s), ${d.peso} kg: ${d.motivo}`;
  if (d.destino) return `destino ${d.destino}`;
  if (d.agendamento) return `agendamento ${d.agendamento} (${d.coletado}/${d.total})`;
  return '';
}

export function RastreioScreen({ session, onBack, onSessionExpired }) {
  const [lpn, setLpn] = useState('');
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const pedido = useRef(0);

  async function buscar(e) {
    e.preventDefault();
    const codigo = lpn.trim().toUpperCase();
    if (!codigo) return;
    pedido.current += 1;
    const meu = pedido.current;
    setLpn('');
    try {
      const r = await trilhaDaEtiqueta(session.token, codigo);
      if (pedido.current === meu) setDados(r);
    } catch (error) {
      if (pedido.current !== meu) return;
      if (error instanceof ApiError && error.status === 401) { onSessionExpired(); return; }
      setDados(null);
      setErro(error instanceof ApiError ? error.message : 'Não foi possível buscar a etiqueta.');
    }
  }

  return (
    <>
      <Cabecalho titulo="Rastreio de etiqueta" onSair={onBack} />
      <main className="usr-page">
      <section className="usr-card">
        <form className="usr-busca" onSubmit={buscar}>
          <input className="usr-input" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Etiqueta" placeholder="Bipe ou digite a etiqueta" value={lpn} onChange={(e) => setLpn(e.target.value)} required />
          <button type="submit" className="usr-btn usr-btn--primario">Ver histórico</button>
        </form>
      </section>
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
      {!dados && <p className="usr-aviso">Mostra tudo o que aconteceu com a etiqueta: de onde veio, por onde passou e quem mexeu.</p>}
      {dados && (
        <>
          <section className="usr-card">
            <h2>{dados.lpn}</h2>
            <p className="usr-aviso">{situacao(dados.status)} · Regime {dados.regime} · Lote {dados.lote ?? '—'} · Posição {dados.endereco ?? '—'} · Travas ativas {dados.travas}</p>
            {dados.origem && (
              <p className="usr-aviso usr-aviso--info">Origem: desova do contêiner <b>{dados.origem.conteiner}</b> · BL master {dados.origem.masterBl} · BL house <b>{dados.origem.houseBl}</b> (CE {dados.origem.ceHouse}) · {dados.origem.consignatario} · regime {dados.origem.regime}</p>
            )}
            {dados.carregamentos.map((c) => (
              <p key={c.agendamento} className="usr-aviso usr-aviso--info">Carregamento: <b>{c.agendamento}</b> · placa {c.placa} · {CARREGAMENTO[c.status] ?? c.status}{c.coletadaPor ? ` · coletada por ${c.coletadaPor} em ${new Date(c.coletadaEm).toLocaleString('pt-BR')}` : ''}</p>
            ))}
          </section>
          <section className="usr-card usr-card--tabela">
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
    </>
  );
}
