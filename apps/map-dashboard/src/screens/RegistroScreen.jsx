// Registro de ações: quem fez o quê e quando, em todo o sistema. Só consulta.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { ACOES } from '../utils/acoes.js';
import '../styles/usuarios.css';

const MAX_DETALHE = 220;
const valor = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
const detalhe = (d) => Object.entries(d ?? {}).filter(([c, v]) => v !== null && v !== '' && !c.endsWith('_id')).map(([c, v]) => `${c}: ${valor(v)}`).join(' · ').slice(0, MAX_DETALHE);

export function RegistroScreen({ session, onBack, onSessionExpired }) {
  const [campo, setCampo] = useState('');
  const [busca, setBusca] = useState('');
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');

  const pedido = useRef(0);
  const carregar = useCallback(async (antes = null) => {
    pedido.current += 1;
    const meu = pedido.current;
    try {
      const r = await request(`/auditoria?${new URLSearchParams({ busca, ...(antes ? { antes } : {}) })}`, { token: session.token });
      if (pedido.current !== meu) return undefined;
      setDados((d) => ({ ...r, acoes: antes ? [...d.acoes, ...r.acoes] : r.acoes }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      if (pedido.current !== meu) return undefined;
      setDados((d) => d ?? { acoes: [], temMais: false });
      setErro(error instanceof ApiError ? error.message : 'Não foi possível carregar o registro.');
    }
    return undefined;
  }, [session.token, busca, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);

  return (
    <>
      <Cabecalho titulo="Registro de ações" onSair={onBack} />
      <main className="usr-page">
      <section className="usr-card">
        <form className="usr-busca" onSubmit={(e) => { e.preventDefault(); setBusca(campo.trim()); }}>
          <input className="usr-input" aria-label="Pessoa, contêiner, etiqueta ou agendamento" placeholder="Pessoa ou item" value={campo} onChange={(e) => setCampo(e.target.value)} />
          <button type="submit" className="usr-btn usr-btn--primario">Buscar</button>
        </form>
      </section>
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
      <section className="usr-card usr-card--tabela">
        <table className="usr-tabela">
          <thead><tr><th>Data e hora</th><th>Quem</th><th>Ação</th><th>Item</th><th>Detalhe</th></tr></thead>
          <tbody>
            {dados === null && <tr><td colSpan={5} className="usr-aviso">Carregando…</td></tr>}
            {dados?.acoes.length === 0 && <tr><td colSpan={5} className="usr-aviso">Nenhuma ação encontrada.</td></tr>}
            {dados?.acoes.map((a) => (
              <tr key={a.id}>
                <td data-rotulo="Data e hora">{new Date(a.quando).toLocaleString('pt-BR')}</td>
                <td data-rotulo="Quem">{a.nome ? `${a.nome} (${a.quem})` : a.quem ?? 'sistema'}</td>
                <td data-rotulo="Ação">{ACOES[a.acao] ?? a.acao}</td>
                <td data-rotulo="Item">{a.item ?? '—'}</td>
                <td data-rotulo="Detalhe" style={{ overflowWrap: 'anywhere' }}>{detalhe(a.detalhes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {dados?.temMais && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => carregar(dados.acoes.at(-1).id)}>Ver mais antigas</button>}
      </main>
    </>
  );
}
