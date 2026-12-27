// Relatórios: a pessoa escolhe o assunto, as colunas, o período e os filtros. Em lista, ou em resumo com quantidade, soma e gráfico.
import { useEffect, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { Filtro } from '../components/Pecas.jsx';
import { baixarPlanilha } from '../utils/planilha.js';
import { NOMES, REGISTROS, REGRAS, cabecalhos, ehData, mostrar, semValor } from '../utils/relatorio.js';
import '../styles/usuarios.css';
import '../styles/pecas.css';
import '../styles/relatorios.css';

const MAX_PAGINAS = 40;
const MAX_BARRAS = 12;
// Texto maior que isso quebra em linhas, entre as palavras. Os outros ficam numa linha só.
const TEXTO_LONGO = 45;
const TIPOS = [['lista', 'Lista'], ['resumo', 'Resumo com gráfico']];
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível gerar o relatório. Tente de novo.');
const numero = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const modeloDe = (a, tipo = 'lista') => ({ assunto: a.id, tipo, colunas: tipo === 'lista' ? a.padrao : [], somas: [], periodo: a.periodo, de: '', ate: '', datasPor: 'dia', filtros: [] });

function Colunas({ titulo, ajuda, opcoes, escolhidas, onMudar }) {
  const alternar = (id) => onMudar(escolhidas.includes(id) ? escolhidas.filter((x) => x !== id) : [...escolhidas, id]);
  return (
    <fieldset className="rel-colunas">
      <legend>{titulo}</legend>
      <p className="usr-nota">{ajuda}</p>
      <div>
        {opcoes.map((c) => {
          const n = escolhidas.indexOf(c.id) + 1;
          return <button key={c.id} type="button" aria-pressed={n > 0} onClick={() => alternar(c.id)}>{n > 0 && <b>{n}</b>}{c.nome}</button>;
        })}
      </div>
    </fieldset>
  );
}

function LinhaDeFiltro({ f, colunas, onMudar, onRemover }) {
  const c = colunas.find((x) => x.id === f.coluna);
  const nomes = c.tipo === 'opcao' ? Object.entries(NOMES[c.nomes]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')) : [['true', 'Sim'], ['false', 'Não']];
  const comLista = ['opcao', 'sim'].includes(c.tipo);
  return (
    <div className="rel-filtro">
      <select className="usr-input" aria-label="Coluna do filtro" value={f.coluna} onChange={(e) => onMudar(filtroNovo(colunas.find((x) => x.id === e.target.value)))}>{colunas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>
      <select className="usr-input" aria-label="Como comparar" value={f.regra} onChange={(e) => onMudar({ ...f, regra: e.target.value })}>{REGRAS[c.tipo].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
      {!semValor(f.regra) && (comLista
        ? <select className="usr-input" aria-label={`Valor de ${c.nome}`} value={f.valor} onChange={(e) => onMudar({ ...f, valor: e.target.value })}>{nomes.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
        : <input className="usr-input" aria-label={`Valor de ${c.nome}`} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} value={f.valor} maxLength={80} onChange={(e) => onMudar({ ...f, valor: e.target.value })} />)}
      <button type="button" className="usr-btn usr-btn--secundario" onClick={onRemover}>Remover</button>
    </div>
  );
}
function filtroNovo(c) {
  const valor = c.tipo === 'opcao' ? Object.entries(NOMES[c.nomes]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))[0][0] : c.tipo === 'sim' ? 'true' : '';
  return { coluna: c.id, regra: REGRAS[c.tipo][0][0], valor };
}

// Barras deitadas: os nomes são compridos e a comparação é pelo tamanho. Uma cor só, com o número escrito.
function Grafico({ colunas, linhas, grupos }) {
  const [medida, setMedida] = useState(grupos);
  const i = medida < colunas.length ? medida : grupos;
  const porData = grupos === 1 && ehData(colunas[0]);
  const ordenadas = [...linhas].sort((a, b) => (porData ? String(a[0] ?? '').localeCompare(String(b[0] ?? '')) : b[i] - a[i]));
  const barras = porData ? ordenadas.slice(-MAX_BARRAS) : ordenadas.slice(0, MAX_BARRAS);
  const maior = Math.max(...barras.map((l) => l[i]), 0);
  const medidas = colunas.map((c, n) => [n, c.nome]).slice(grupos);
  return (
    <section className="usr-card rel-grafico" aria-label="Gráfico">
      <h2>{colunas[i].nome} por {colunas.slice(0, grupos).map((c) => c.nome.toLowerCase()).join(' e ')}</h2>
      {medidas.length > 1 && <Filtro rotulo="O que mostrar no gráfico" opcoes={medidas} valor={i} onEscolher={setMedida} />}
      <ul>
        {barras.map((l, n) => {
          const nome = colunas.slice(0, grupos).map((c, g) => mostrar(l[g], c.tipo, c.nomes) || 'Não informado').join(', ');
          return <li key={n}><span title={nome}>{nome}</span><i><b style={{ width: `${maior > 0 ? Math.max(0, (l[i] / maior) * 100) : 0}%` }} /></i><strong>{numero(l[i])}</strong></li>;
        })}
      </ul>
      {linhas.length > MAX_BARRAS && <p className="usr-nota">O gráfico mostra {porData ? 'as' : 'os'} {MAX_BARRAS} {porData ? 'datas mais recentes' : 'maiores'}. A tabela traz todos.</p>}
    </section>
  );
}

export function RelatoriosScreen({ session, onSessionExpired }) {
  const { token } = session;
  const [assuntos, setAssuntos] = useState(null);
  const [m, setM] = useState(null);
  // O relatório na tela, com o pedido que o gerou: mexer nas escolhas não muda o que já saiu.
  const [saida, setSaida] = useState(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState('');
  const pedido = useRef(0);
  const resultado = useRef(null);

  function falhou(e) { if (e instanceof ApiError && e.status === 401) onSessionExpired(); else setAviso(mensagem(e)); }
  useEffect(() => { request('/relatorios/assuntos', { token }).then((r) => { setAssuntos(r.assuntos); setM(modeloDe(r.assuntos[0])); }).catch(falhou); }, [token]);
  const buscar = (corpo) => request('/relatorios', { method: 'POST', token, body: corpo });

  if (!m) return <><Cabecalho titulo="Relatórios" subtitulo="Monte com as informações que você precisa" /><main className="usr-page">{!aviso && <p className="usr-aviso">Carregando…</p>}<AvisoCentral texto={aviso} onFechar={() => setAviso('')} /></main></>;

  const a = assuntos.find((x) => x.id === m.assunto);
  const resumo = m.tipo === 'resumo';
  const mudar = (parte) => setM({ ...m, ...parte });
  function recomecar(novo) { pedido.current += 1; setOcupado(''); setM(novo); setSaida(null); }

  async function rodar(corpo, assunto) {
    pedido.current += 1;
    const meu = pedido.current;
    setOcupado('gerar');
    try {
      const r = await buscar(corpo);
      if (pedido.current !== meu) return;
      setSaida({ ...r, corpo, assunto, cabecas: cabecalhos(r.colunas, assunto), pagina: 0 });
      return true;
    } catch (e) { if (pedido.current === meu) falhou(e); } finally { if (pedido.current === meu) setOcupado(''); }
    return false;
  }
  async function gerar(e) {
    e.preventDefault();
    if (m.colunas.length === 0) { setAviso(resumo ? 'Escolha por qual informação agrupar.' : 'Escolha pelo menos uma coluna.'); return; }
    if (a.exigePeriodo && !(m.de && m.ate)) { setAviso('Neste assunto, informe a data de início e a de término.'); return; }
    if (m.de && m.ate && m.de > m.ate) { setAviso('A data de término é antes da de início.'); return; }
    const { tipo, ...resto } = m;
    if (await rodar({ ...resto, resumo }, a)) setTimeout(() => resultado.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }
  const ordenar = (coluna) => rodar({ ...saida.corpo, ordem: { coluna, desce: saida.corpo.ordem?.coluna === coluna ? !saida.corpo.ordem.desce : saida.cabecas.find((c) => c.id === coluna).tipo === 'numero' } }, saida.assunto);
  async function verMais() {
    const meu = pedido.current;
    setOcupado('mais');
    try {
      const r = await buscar({ ...saida.corpo, pagina: saida.pagina + 1 });
      if (pedido.current === meu) setSaida({ ...saida, linhas: [...saida.linhas, ...r.linhas], temMais: r.temMais, pagina: saida.pagina + 1 });
    } catch (e) { falhou(e); } finally { if (pedido.current === meu) setOcupado(''); }
  }
  async function baixar() {
    const meu = pedido.current;
    setOcupado('baixar');
    try {
      let { linhas, temMais } = saida;
      for (let p = saida.pagina + 1; !saida.corpo.resumo && temMais && p < MAX_PAGINAS; p += 1) {
        const r = await buscar({ ...saida.corpo, pagina: p });
        linhas = [...linhas, ...r.linhas];
        temMais = r.temMais;
      }
      const { cabecas, assunto } = saida;
      baixarPlanilha(`relatorio-${assunto.id}.csv`, [cabecas.map((c) => c.nome), ...linhas.map((l) => l.map((v, i) => mostrar(v, cabecas[i].tipo, cabecas[i].nomes, true)))]);
      if (temMais) setAviso(`A planilha saiu com as primeiras ${numero(linhas.length)} linhas. Para o restante, escolha um período menor.`);
    } catch (e) { falhou(e); } finally { if (pedido.current === meu) setOcupado(''); }
  }

  const datas = a.colunas.filter(ehData);
  const numeros = a.colunas.filter((c) => c.tipo === 'numero');
  const nada = saida?.registros === 0;
  return (
    <>
      <Cabecalho titulo="Relatórios" subtitulo="Monte com as informações que você precisa"
        acoes={saida && !nada && <button type="button" disabled={Boolean(ocupado)} onClick={baixar}>{ocupado === 'baixar' ? 'Baixando…' : 'Baixar planilha'}</button>} />
      <main className="usr-page usr-page--larga">
        <form className="usr-card rel-montar" onSubmit={gerar} noValidate>
          <div className="usr-filtros">
            <label className="usr-field rel-assunto">Assunto<select className="usr-input" value={m.assunto} onChange={(e) => recomecar(modeloDe(assuntos.find((x) => x.id === e.target.value), m.tipo))}>{assuntos.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
            <Filtro rotulo="Tipo de relatório" opcoes={TIPOS} valor={m.tipo} onEscolher={(tipo) => tipo !== m.tipo && recomecar({ ...m, tipo, colunas: tipo === 'lista' ? a.padrao : [], somas: [] })} />
          </div>
          <div className="usr-filtros">
            {datas.length > 1 && <label className="usr-field">Período pela data de<select className="usr-input" value={m.periodo} onChange={(e) => mudar({ periodo: e.target.value })}>{datas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>}
            <label className="usr-field">Data de início<input className="usr-input" type="date" value={m.de} onChange={(e) => mudar({ de: e.target.value })} /></label>
            <label className="usr-field">Data de término<input className="usr-input" type="date" value={m.ate} onChange={(e) => mudar({ ate: e.target.value })} /></label>
            {!a.exigePeriodo && <p className="usr-nota">Sem datas, traz tudo.</p>}
          </div>
          {resumo ? (
            <>
              <Colunas titulo="Agrupar por" ajuda="Cada combinação vira uma linha, com a quantidade." opcoes={a.colunas.filter((c) => c.tipo !== 'numero')} escolhidas={m.colunas} onMudar={(colunas) => mudar({ colunas })} />
              {m.colunas.some((id) => datas.some((c) => c.id === id)) && <Filtro rotulo="Juntar as datas" opcoes={[['dia', 'Datas por dia'], ['mes', 'Datas por mês']]} valor={m.datasPor} onEscolher={(datasPor) => mudar({ datasPor })} />}
              {numeros.length > 0 && <Colunas titulo="Somar" ajuda="Opcional. A quantidade sempre aparece." opcoes={numeros} escolhidas={m.somas} onMudar={(somas) => mudar({ somas })} />}
            </>
          ) : <Colunas titulo="Colunas" ajuda="A ordem em que você toca é a ordem na tabela." opcoes={a.colunas} escolhidas={m.colunas} onMudar={(colunas) => mudar({ colunas })} />}
          {m.filtros.length > 0 && (
            <fieldset className="rel-colunas"><legend>Filtros</legend>
              {m.filtros.map((f, i) => <LinhaDeFiltro key={i} f={f} colunas={a.colunas} onMudar={(novo) => mudar({ filtros: m.filtros.map((x, n) => (n === i ? novo : x)) })} onRemover={() => mudar({ filtros: m.filtros.filter((_, n) => n !== i) })} />)}
            </fieldset>
          )}
          <div className="rel-acoes">
            {m.filtros.length < 10 && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => mudar({ filtros: [...m.filtros, filtroNovo(a.colunas[0])] })}>Adicionar filtro</button>}
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => recomecar(modeloDe(a, m.tipo))}>Limpar</button>
            <button type="submit" className="usr-btn usr-btn--primario" disabled={ocupado === 'gerar'}>{ocupado === 'gerar' ? 'Gerando…' : 'Gerar relatório'}</button>
          </div>
        </form>

        <div ref={resultado} className="rel-saida">
          {nada && <p className="usr-aviso">Nada encontrado com estas escolhas.</p>}
          {saida && !nada && (
            <>
              <p className="rel-total" role="status"><b>{numero(saida.registros)}</b> {saida.registros === 1 ? 'registro' : 'registros'}{saida.corpo.somas.length > 0 && saida.corpo.resumo && saida.somas.map((s, i) => <span key={saida.corpo.somas[i]}>, <b>{numero(s)}</b> em {saida.assunto.colunas.find((c) => c.id === saida.corpo.somas[i]).nome.toLowerCase()}</span>)}{saida.linhas.length < saida.registros && !saida.corpo.resumo && `, mostrando ${numero(saida.linhas.length)}`}</p>
              {saida.corpo.resumo && <Grafico key={saida.colunas.join()} colunas={saida.cabecas} linhas={saida.linhas} grupos={saida.colunas.indexOf(REGISTROS)} />}
              <section className="usr-card usr-card--tabela rel-tabela" tabIndex={0} aria-label="Resultado do relatório">
                <table className="usr-tabela">
                  <thead><tr>{saida.cabecas.map((c) => { const o = saida.corpo.ordem; const minha = o?.coluna === c.id; return <th key={c.id} className={c.tipo === 'numero' ? 'usr-num' : ''} aria-sort={minha ? (o.desce ? 'descending' : 'ascending') : undefined}><button type="button" title="Ordenar por esta coluna" onClick={() => ordenar(c.id)}>{c.nome}{minha && <span aria-hidden="true">{o.desce ? ' ↓' : ' ↑'}</span>}</button></th>; })}</tr></thead>
                  <tbody>
                    {saida.linhas.map((l, n) => <tr key={n}>{l.map((v, i) => { const c = saida.cabecas[i]; const t = mostrar(v, c.tipo, c.nomes); return <td key={c.id} data-rotulo={c.nome} className={c.tipo === 'numero' ? 'usr-num' : t.length > TEXTO_LONGO ? 'rel-longo' : ''}>{t || (saida.corpo.resumo ? 'Não informado' : '')}</td>; })}</tr>)}
                  </tbody>
                </table>
              </section>
              {saida.temMais && (saida.corpo.resumo ? <p className="usr-aviso">Mostrando os primeiros {numero(saida.linhas.length)} grupos. Agrupe por menos informações ou filtre mais.</p>
                : <button type="button" className="usr-btn usr-btn--secundario" disabled={Boolean(ocupado)} onClick={verMais}>{ocupado === 'mais' ? 'Carregando…' : 'Ver mais linhas'}</button>)}
            </>
          )}
        </div>
        <AvisoCentral texto={aviso} onFechar={() => setAviso('')} />
      </main>
    </>
  );
}
