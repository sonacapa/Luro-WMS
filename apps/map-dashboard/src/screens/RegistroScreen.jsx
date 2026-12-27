// Registro de ações: quem fez o quê e quando, em todo o sistema. Só consulta.
import { useRef, useState } from 'react';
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

const POSICOES = 'posicoes';
const NEGADAS = ['OPERACAO_NEGADA', 'LOGIN_FAILED', 'LOGIN_BLOQUEADO', 'RETIDO_POR_TRAVA'];
const GRUPOS = [['', 'Todas'], ['operacoes', 'Operações'], ['negadas', 'Negadas'], ['acessos', 'Acessos'], ['posicoes', 'Mais de 1 etiqueta']];
const MAX_PAGINAS = 100;
const VAZIO = { busca: '', acao: '', de: '', ate: '' };
const quem = (a) => a.nome ?? a.quem ?? 'Sistema';
const mensagem = (e, padrao) => (e instanceof ApiError ? e.message : padrao);

export function RegistroScreen({ session, onSessionExpired }) {
  const [campos, setCampos] = useState(VAZIO);
  // O que está valendo na tela. Nulo: nada foi pedido ainda, e a tela fica em branco.
  const [filtro, setFiltro] = useState(null);
  const [dados, setDados] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [baixando, setBaixando] = useState(false);
  const pedido = useRef(0);

  const alterar = (campo) => (e) => setCampos({ ...campos, [campo]: e.target.value });
  const pagina = (f, antes = null) => request(`/auditoria?${new URLSearchParams({ ...f, ...(antes ? { antes } : {}) })}`, { token: session.token });
  async function carregar(f, antes = null) {
    pedido.current += 1;
    const meu = pedido.current;
    try {
      const r = await pagina(f, antes);
      if (pedido.current === meu) setDados((d) => ({ ...r, acoes: antes ? [...d.acoes, ...r.acoes] : r.acoes }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) { onSessionExpired(); return; }
      if (pedido.current !== meu) return;
      if (!antes) setFiltro(null);
      setAviso({ texto: mensagem(error, 'Não foi possível carregar o registro.') });
    }
  }
  function filtrar(e) {
    e.preventDefault();
    if (!campos.de || !campos.ate) { setAviso({ texto: 'Informe a data de início e a de término.' }); return; }
    if (campos.de > campos.ate) { setAviso({ texto: 'A data de término é antes da de início.' }); return; }
    const f = { ...campos, busca: campos.busca.trim() };
    setFiltro(f);
    setDados(null);
    carregar(f);
  }
  function limpar() { pedido.current += 1; setCampos(VAZIO); setFiltro(null); setDados(null); }

  // A planilha leva tudo o que o filtro alcança, não só o que já está na tela.
  async function baixar() {
    setBaixando(true);
    try {
      let { acoes, temMais } = dados;
      for (let i = 0; temMais && i < MAX_PAGINAS; i += 1) {
        const r = await pagina(filtro, acoes.at(-1).id);
        acoes = [...acoes, ...r.acoes];
        temMais = r.temMais;
      }
      const hora = (a) => new Date(a.quando).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      if (filtro.acao === POSICOES) {
        baixarPlanilha('posicoes-com-mais-de-uma-etiqueta.csv', [['Data e hora', 'Quem confirmou', 'Login', 'Etiqueta', 'Lote', 'Posição', 'O que já tinha', 'Outro lote'],
          ...acoes.map((a) => [hora(a), quem(a), a.quem, a.item, a.detalhes?.lote, a.detalhes?.posicao, a.detalhes?.jaTinha, a.detalhes?.outroLote])]);
      } else {
        baixarPlanilha(`registro-de-acoes-${filtro.de}-a-${filtro.ate}.csv`, [['Data e hora', 'Quem', 'Login', 'Ação', 'Item', 'Detalhe'],
          ...acoes.map((a) => [hora(a), quem(a), a.quem, ACOES[a.acao] ?? a.acao, a.item, detalhe(a.detalhes)])]);
      }
      if (temMais) setAviso({ texto: `A planilha saiu com as ${acoes.length.toLocaleString('pt-BR')} ações mais recentes. Para as outras, escolha um período menor.` });
    } catch (error) { setAviso({ texto: mensagem(error, 'Não foi possível baixar. Tente de novo.') }); } finally { setBaixando(false); }
  }

  return (
    <>
      <Cabecalho titulo="Registro de ações" subtitulo="Quem fez o quê e quando. Só consulta."
        acoes={dados?.acoes.length > 0 && <button type="button" disabled={baixando} onClick={baixar}>{baixando ? 'Baixando…' : 'Baixar planilha'}</button>} />
      <main className="usr-page">
        <form className="usr-filtros" onSubmit={filtrar} noValidate>
          <label className="usr-field">Data de início<input className="usr-input" type="date" value={campos.de} max={campos.ate || undefined} onChange={alterar('de')} /></label>
          <label className="usr-field">Data de término<input className="usr-input" type="date" value={campos.ate} min={campos.de || undefined} onChange={alterar('ate')} /></label>
          <label className="usr-field">Ação<select className="usr-input" value={campos.acao} onChange={alterar('acao')}>{GRUPOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></label>
          <label className="usr-field usr-field--busca">Buscar<input className="usr-input" type="search" placeholder="Pessoa, etiqueta, contêiner ou placa" value={campos.busca} onChange={alterar('busca')} /></label>
          <button type="submit" className="usr-btn usr-btn--primario">Filtrar</button>
          {filtro && <button type="button" className="usr-btn usr-btn--secundario" onClick={limpar}>Limpar</button>}
        </form>
        <AvisoCentral texto={aviso?.texto} onFechar={() => setAviso(null)} />
        {!filtro && <p className="usr-aviso">Escolha a data de início e a de término e toque em Filtrar.</p>}
        {filtro && <section className="usr-card usr-card--tabela">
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
        </section>}
        {dados?.temMais && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => carregar(filtro, dados.acoes.at(-1).id)}>Ver mais antigas</button>}
      </main>
    </>
  );
}
