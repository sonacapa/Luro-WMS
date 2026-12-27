// Registro de ações: quem fez o quê e quando, em todo o sistema. Só consulta.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { ACOES } from '../utils/acoes.js';
import { baixarPlanilha } from '../utils/planilha.js';
import { quandoCurto } from '../utils/quando.js';
import '../styles/usuarios.css';

const MAX_DETALHE = 220;
const valor = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
const NOMES = { jaTinha: 'já tinha', outroLote: 'outro lote', posicao: 'posição' };
const detalhe = (d) => Object.entries(d ?? {}).filter(([c, v]) => v !== null && v !== '' && !c.endsWith('_id')).map(([c, v]) => `${NOMES[c] ?? c}: ${valor(v)}`).join(', ').slice(0, MAX_DETALHE);

const NEGADAS = ['OPERACAO_NEGADA', 'LOGIN_FAILED', 'LOGIN_BLOQUEADO', 'RETIDO_POR_TRAVA'];
const GRUPOS = [['', 'Todas'], ['operacoes', 'Operações'], ['negadas', 'Negadas'], ['acessos', 'Acessos'], ['posicoes', 'Mais de 1 etiqueta']];
const POSICOES = 'posicoes';
const MAX_PAGINAS = 100;
const ESPERA_DIGITACAO = 400;
const quem = (a) => a.nome ?? a.quem ?? 'Sistema';

export function RegistroScreen({ session, onSessionExpired }) {
  const [campo, setCampo] = useState('');
  const [busca, setBusca] = useState('');
  const [acao, setAcao] = useState('');
  const [data, setData] = useState('');
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [baixando, setBaixando] = useState(false);

  useEffect(() => { const t = setTimeout(() => setBusca(campo.trim()), ESPERA_DIGITACAO); return () => clearTimeout(t); }, [campo]);
  const pedido = useRef(0);
  const carregar = useCallback(async (antes = null) => {
    pedido.current += 1;
    const meu = pedido.current;
    try {
      const r = await request(`/auditoria?${new URLSearchParams({ busca, ...(acao ? { acao } : {}), ...(data ? { data } : {}), ...(antes ? { antes } : {}) })}`, { token: session.token });
      if (pedido.current !== meu) return undefined;
      setDados((d) => ({ ...r, acoes: antes ? [...d.acoes, ...r.acoes] : r.acoes }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      if (pedido.current !== meu) return undefined;
      setDados((d) => d ?? { acoes: [], temMais: false });
      setErro(error instanceof ApiError ? error.message : 'Não foi possível carregar o registro.');
    }
    return undefined;
  }, [session.token, busca, acao, data, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);

  // Relatório das posições com mais de uma etiqueta: tudo o que o filtro alcança, não só o que já está na tela.
  async function baixarPosicoes() {
    setBaixando(true);
    try {
      let { acoes, temMais } = dados;
      for (let i = 0; temMais && i < MAX_PAGINAS; i += 1) {
        const r = await request(`/auditoria?${new URLSearchParams({ busca, acao, ...(data ? { data } : {}), antes: acoes.at(-1).id })}`, { token: session.token });
        acoes = [...acoes, ...r.acoes];
        temMais = r.temMais;
      }
      baixarPlanilha('posicoes-com-mais-de-uma-etiqueta.csv', [['Data e hora', 'Quem confirmou', 'Login', 'Etiqueta', 'Lote', 'Posição', 'O que já tinha', 'Outro lote'],
        ...acoes.map((a) => [new Date(a.quando).toLocaleString('pt-BR'), quem(a), a.quem, a.item, a.detalhes.lote, a.detalhes.posicao, a.detalhes.jaTinha, a.detalhes.outroLote])]);
    } catch (error) { setErro(error instanceof ApiError ? error.message : 'Não foi possível baixar. Tente de novo.'); } finally { setBaixando(false); }
  }
  const baixar = () => (acao === POSICOES && dados.acoes.every((a) => a.detalhes?.posicao) ? baixarPosicoes() : baixarTudo());
  const baixarTudo = () => baixarPlanilha('registro-de-acoes.csv', [['Data e hora', 'Quem', 'Login', 'Ação', 'Item', 'Detalhe'],
    ...dados.acoes.map((a) => [new Date(a.quando).toLocaleString('pt-BR'), quem(a), a.quem, ACOES[a.acao] ?? a.acao, a.item, detalhe(a.detalhes)])]);

  return (
    <>
      <Cabecalho titulo="Registro de ações" subtitulo="Quem fez o quê e quando. Só consulta."
        acoes={dados?.acoes.length > 0 && <button type="button" disabled={baixando} onClick={baixar}>{baixando ? 'Baixando…' : 'Baixar planilha'}</button>} />
      <main className="usr-page">
        <div className="usr-filtros">
          <label className="usr-field usr-field--busca">Buscar<input className="usr-input" type="search" placeholder="Pessoa, etiqueta, contêiner ou placa" value={campo} onChange={(e) => setCampo(e.target.value)} /></label>
          <label className="usr-field">Ação<select className="usr-input" value={acao} onChange={(e) => setAcao(e.target.value)}>{GRUPOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></label>
          <label className="usr-field">Data<input className="usr-input" type="date" value={data} onChange={(e) => setData(e.target.value)} /></label>
        </div>
        <AvisoCentral texto={erro} onFechar={() => setErro('')} />
        <section className="usr-card usr-card--tabela">
          <table className="usr-tabela">
            <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Item</th><th>Detalhe</th></tr></thead>
            <tbody>
              {dados === null && <tr><td colSpan={5} className="usr-aviso">Carregando…</td></tr>}
              {dados?.acoes.length === 0 && <tr><td colSpan={5} className="usr-aviso">Nenhuma ação encontrada.</td></tr>}
              {dados?.acoes.map((a) => (
                <tr key={a.id}>
                  <td data-rotulo="Quando" className="usr-curta">{quandoCurto(a.quando)}</td>
                  <td data-rotulo="Quem">{quem(a)}</td>
                  <td data-rotulo="Ação">{NEGADAS.includes(a.acao) ? <span className="selo selo--erro">{ACOES[a.acao] ?? a.acao}</span> : ACOES[a.acao] ?? a.acao}</td>
                  <td data-rotulo="Item">{a.item ?? ''}</td>
                  <td data-rotulo="Detalhe" className="usr-longa">{detalhe(a.detalhes)}</td>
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
