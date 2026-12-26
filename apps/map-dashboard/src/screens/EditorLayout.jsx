// Editar layout (só administrador). O armazém é montado por corredores, no mesmo mapa 2D e 3D da tela Mapa do armazém, em tela cheia.
// Abre o último layout salvo e grava em /layout/salvar. O servidor é quem decide o que pode mudar: corredor com carga não some nem muda de tamanho.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { LIMITES, MEDIDAS, adicionarVarios, cargasDoCorredor, contarMudancas, corredoresDoLayout, corredoresParaOMapa, medidasDe, mudarCorredor, mudarPrateleira, problemas, proximoNome, removerCorredor, repetirCorredor } from '../layout/plano.js';
import { codeFromName, emptyLayout, exportLayout, parseLayout } from '../layout/model.js';
import { POSICOES_POR_VAO } from '../utils/mapa.js';
import { useTituloDaAba } from '../utils/titulo.js';
import { useVoltar, voltarUmNivel } from '../utils/voltar.js';
import { Mapa2D } from './mapa/Mapa2D.jsx';
import { Mapa3D } from './mapa/Mapa3D.jsx';
import '../styles/usuarios.css';
import '../styles/mapa.css';
import '../styles/editor.css';

const MAX_HISTORICO = 60;
const MAX_ARQUIVO = 2 * 1024 * 1024;
const MAX_NOME = 40;
const numero = (n) => n.toLocaleString('pt-BR');
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;

function Contador({ rotulo, ajuda, valor, min = 1, max, bloqueado, onMudar }) {
  const [texto, setTexto] = useState(String(valor));
  useEffect(() => { setTexto(String(valor)); }, [valor]);
  const usar = (n) => { const v = Math.min(max, Math.max(min, Math.round(n) || min)); setTexto(String(v)); if (v !== valor) onMudar(v); };
  return (
    <div className="ed-campo">
      <label>{rotulo}
        <span className="ed-contador">
          <button type="button" aria-label={`Diminuir ${rotulo.toLowerCase()}`} disabled={bloqueado || valor <= min} onClick={() => usar(valor - 1)}>−</button>
          <input type="text" inputMode="numeric" value={texto} disabled={bloqueado} onChange={(e) => setTexto(e.target.value.replace(/\D/g, ''))} onBlur={() => usar(Number(texto))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); usar(Number(texto)); } }} />
          <button type="button" aria-label={`Aumentar ${rotulo.toLowerCase()}`} disabled={bloqueado || valor >= max} onClick={() => usar(valor + 1)}>+</button>
        </span>
      </label>
      {ajuda && <small>{ajuda}</small>}
    </div>
  );
}

function Escolha({ rotulo, opcoes, valor, bloqueado, onMudar }) {
  return (
    <fieldset className="ed-campo ed-escolha" disabled={bloqueado}>
      <legend>{rotulo}</legend>
      <div>{opcoes.map(([v, nome]) => <button key={nome} type="button" aria-pressed={valor === v} onClick={() => onMudar(v)}>{nome}</button>)}</div>
    </fieldset>
  );
}

// Só muda o layout quando a pessoa termina de digitar. Nome vazio ou repetido não entra.
function CampoNome({ rotulo, valor, outros, bloqueado, maximo = MAX_NOME, onMudar }) {
  const [texto, setTexto] = useState(valor);
  useEffect(() => { setTexto(valor); }, [valor]);
  const codigo = codeFromName(texto);
  const erro = !codigo ? 'Digite um nome.' : outros.includes(codigo) ? 'Já existe este nome no armazém.' : '';
  const terminar = () => { if (erro) setTexto(valor); else if (texto.trim() !== valor) onMudar(texto.trim()); };
  return (
    <div className="ed-campo">
      <label>{rotulo}<input type="text" maxLength={maximo} value={texto} disabled={bloqueado} aria-invalid={Boolean(erro)} onChange={(e) => setTexto(e.target.value)} onBlur={terminar} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} /></label>
      {erro && <small className="ed-erro" role="alert">{erro}</small>}
    </div>
  );
}

const SIM_NAO = [[true, 'Sim'], [false, 'Não']];
const vaosEmPosicoes = (v) => `${plural(v, 'vão', 'vãos')} = ${v * POSICOES_POR_VAO} posições em cada nível`;

function PainelNovo({ form, setForm, nomesUsados, previa, onAdicionar, onFechar }) {
  const mudar = (parte) => setForm({ ...form, ...parte });
  const novos = corredoresDoLayout(previa).slice(-form.quantos);
  const total = novos.reduce((s, c) => s + c.total, 0);
  const codigo = codeFromName(form.nome);
  const erroNome = !codigo ? 'Digite um nome.' : nomesUsados.includes(codigo) ? 'Já existe este nome no armazém.' : '';
  const medida = (chave, rotulo) => (
    <label key={chave}>{rotulo}<input type="number" min="0.3" max="10" step="0.05" value={form.medidas[chave]} onChange={(e) => mudar({ medidas: { ...form.medidas, [chave]: e.target.value } })} /></label>
  );
  const medidasCertas = Object.values(form.medidas).every((m) => Number(m) >= 0.3 && Number(m) <= 10);
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (form.alfandegado !== null && !erroNome && medidasCertas) onAdicionar(); }}>
      <header><h2>Novo corredor</h2><button type="button" className="ed-fechar" onClick={onFechar}>Fechar</button></header>
      <div className="ed-painel__corpo">
        <Contador rotulo="Quantos corredores" valor={form.quantos} max={LIMITES.corredores} onMudar={(quantos) => mudar({ quantos })} />
        <div className="ed-campo">
          <label>{form.quantos > 1 ? 'Nome do primeiro' : 'Nome'}<input type="text" maxLength={MAX_NOME} value={form.nome} aria-invalid={Boolean(erroNome)} onChange={(e) => mudar({ nome: e.target.value })} /></label>
          {erroNome ? <small className="ed-erro" role="alert">{erroNome}</small> : form.quantos > 1 && <small>Os outros seguem o número.</small>}
        </div>
        <Escolha rotulo="É alfandegado?" opcoes={SIM_NAO} valor={form.alfandegado} onMudar={(alfandegado) => mudar({ alfandegado })} />
        <Escolha rotulo="Prateleiras" opcoes={[[2, 'Dois lados'], [1, 'Um lado']]} valor={form.lados} onMudar={(lados) => mudar({ lados })} />
        <Contador rotulo="Vãos por lado" ajuda={vaosEmPosicoes(form.vaos)} valor={form.vaos} max={LIMITES.vaos} onMudar={(vaos) => mudar({ vaos })} />
        <Contador rotulo="Níveis" valor={form.niveis} max={LIMITES.niveis} onMudar={(niveis) => mudar({ niveis })} />
        <details className="ed-medidas"><summary>Medidas em metros</summary>
          <div>{medida('larguraPosicao', 'Largura da posição')}{medida('profundidade', 'Profundidade')}{medida('alturaNivel', 'Altura do nível')}{medida('larguraCorredor', 'Largura do corredor')}</div>
          {!medidasCertas && <small className="ed-erro" role="alert">Use medidas entre 0,3 e 10 metros.</small>}
        </details>
      </div>
      <footer>
        <p>{plural(total, 'posição', 'posições')} em {novos.length === 1 ? `${novos[0].nomes.length === 1 ? 'uma prateleira' : 'duas prateleiras'}, ${novos[0].nomes.join(' e ')}` : `${numero(novos.length)} corredores`}</p>
        {form.alfandegado === null && <small>Falta dizer se é alfandegado.</small>}
        <button type="submit" className="usr-btn usr-btn--primario" disabled={form.alfandegado === null || Boolean(erroNome) || !medidasCertas}>{form.quantos > 1 ? `Adicionar ${form.quantos} corredores` : 'Adicionar corredor'}</button>
      </footer>
    </form>
  );
}

function PainelCorredor({ c, layout, cargas, nomesUsados, prateleirasUsadas, onMudar, onRepetir, onExcluir, onFechar }) {
  const preso = cargas > 0;
  return (
    <div>
      <header><h2>{c.nome}</h2><button type="button" className="ed-fechar" onClick={onFechar}>Fechar</button></header>
      <div className="ed-painel__corpo">
        <p className="ed-resumo">{plural(c.total, 'posição', 'posições')}, {cargas > 0 ? `${numero(cargas)} com carga` : 'nenhuma com carga'}</p>
        {preso && <p className="ed-nota">Este corredor tem carga. Para mudar ou excluir, tire a carga antes. Repetir pode.</p>}
        <CampoNome rotulo="Nome" valor={c.nome} outros={nomesUsados} bloqueado={preso} onMudar={(nome) => onMudar(mudarCorredor(layout, c.id, { nome }))} />
        <Escolha rotulo="É alfandegado?" opcoes={SIM_NAO} valor={c.alfandegado} bloqueado={preso} onMudar={(alfandegado) => alfandegado !== c.alfandegado && onMudar(mudarCorredor(layout, c.id, { alfandegado }))} />
        {c.prateleiras.length > 0 && (
          <>
            <Contador rotulo="Vãos por lado" ajuda={vaosEmPosicoes(c.vaos)} valor={c.vaos} max={LIMITES.vaos} bloqueado={preso} onMudar={(vaos) => onMudar(mudarCorredor(layout, c.id, { vaos }))} />
            <Contador rotulo="Níveis" valor={c.niveis} max={LIMITES.niveis} bloqueado={preso} onMudar={(niveis) => onMudar(mudarCorredor(layout, c.id, { niveis }))} />
            <div className="ed-dupla">
              {c.prateleiras.map((p, i) => <CampoNome key={p.id} rotulo={c.prateleiras.length > 1 ? `Prateleira ${i + 1}` : 'Prateleira'} maximo={10} valor={p.nome} outros={prateleirasUsadas.filter((n) => n !== codeFromName(p.nome))} bloqueado={preso} onMudar={(nome) => onMudar(mudarPrateleira(layout, p.id, nome))} />)}
            </div>
          </>
        )}
      </div>
      <footer className="ed-dupla">
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onRepetir}>Repetir</button>
        <button type="button" className="usr-btn usr-btn--perigo" disabled={preso} onClick={onExcluir}>Excluir</button>
      </footer>
    </div>
  );
}

function Mais({ itens }) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef(null);
  useVoltar(aberto, () => setAberto(false), 3);
  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (!caixa.current.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === 'Escape') { setAberto(false); caixa.current.querySelector('button').focus(); } };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);
  return (
    <div className="ed-mais" ref={caixa}>
      <button type="button" className="usr-btn usr-btn--secundario" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>Mais</button>
      {aberto && <div>{itens.map(([nome, acao]) => <button key={nome} type="button" onClick={() => { setAberto(false); acao(); }}>{nome}</button>)}</div>}
    </div>
  );
}

export function EditorLayout({ session, onSair, onSessionExpired }) {
  useTituloDaAba('Editar layout');
  const [layout, setLayout] = useState(null);
  const [salvo, setSalvo] = useState(emptyLayout());
  const [historico, setHistorico] = useState([]);
  const [slots, setSlots] = useState([]);
  const [painel, setPainel] = useState(null); // 'novo' ou o id do corredor
  const [form, setForm] = useState(null);
  const [em3d, setEm3d] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const [falhou, setFalhou] = useState(false);
  const [aviso, setAviso] = useState(null);
  const arquivo = useRef(null);

  const falha = useCallback((e) => {
    if (e instanceof ApiError && e.status === 401) { onSessionExpired(); return; }
    setAviso({ texto: e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.' });
  }, [onSessionExpired]);

  const carregar = useCallback(async () => {
    setFalhou(false);
    try {
      const [atual, mapa] = await Promise.all([request('/layout/atual', { token: session.token }), request('/warehouse/map', { token: session.token })]);
      const l = atual?.versao ? atual : emptyLayout();
      setSlots(mapa.slots); setSalvo(l); setLayout(l); setHistorico([]); setPainel(null);
    } catch (e) { setFalhou(true); falha(e); }
  }, [session.token, falha]);
  useEffect(() => { carregar(); }, [carregar]);

  const corredores = useMemo(() => corredoresDoLayout(layout), [layout]);
  const mudancas = useMemo(() => contarMudancas(salvo, layout), [salvo, layout]);
  // Prateleiras que estão no banco e não no desenho: o nome delas não pode ser usado de novo.
  const foraDoDesenho = useMemo(() => {
    const doSalvo = new Set(corredoresDoLayout(salvo).flatMap((c) => c.nomes.map(codeFromName)));
    return [...new Set(slots.map((s) => s.rack).filter((r) => !doSalvo.has(r)))];
  }, [salvo, slots]);
  const comNovos = useMemo(() => (painel === 'novo' && form
    ? adicionarVarios(layout, { ...form, alfandegado: form.alfandegado ?? false, medidas: Object.fromEntries(Object.entries(form.medidas).map(([k, v]) => [k, Number(v) || MEDIDAS[k]])), outros: foraDoDesenho })
    : layout), [layout, painel, form, foraDoDesenho]);
  const noMapa = useMemo(() => corredoresParaOMapa(comNovos, slots), [comNovos, slots]);
  const escolhido = corredores.find((c) => c.id === painel) ?? null;
  const destaque = useMemo(() => (painel === 'novo' ? corredoresDoLayout(comNovos).slice(corredores.length).map((c) => c.codigo) : escolhido ? [escolhido.codigo] : []), [painel, comNovos, corredores.length, escolhido]);
  const posicoes = corredores.reduce((s, c) => s + c.total, 0);

  const mudar = useCallback((novo) => { setHistorico((h) => [...h.slice(1 - MAX_HISTORICO), layout]); setLayout(novo); }, [layout]);
  const desfazer = useCallback(() => {
    if (historico.length === 0) return;
    const anterior = historico.at(-1);
    setLayout(anterior);
    setHistorico(historico.slice(0, -1));
    setPainel((p) => (p === 'novo' || anterior.ruas.some((r) => r.id === p) ? p : null));
  }, [historico]);
  useEffect(() => {
    const tecla = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || e.target.matches?.('input') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      desfazer();
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [desfazer]);

  const sair = async () => { if (mudancas === 0 || await confirmar('O que você mudou e não salvou será perdido.', 'Sair sem salvar?')) onSair(); };
  useVoltar(true, sair, 0);
  useVoltar(painel !== null, () => setPainel(null), 1);
  useEffect(() => {
    if (mudancas === 0) return undefined;
    const segurar = (e) => { e.preventDefault(); };
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [mudancas]);

  function abrirNovo() {
    const ultimo = corredores.at(-1);
    setForm({ quantos: 1, nome: proximoNome(layout), alfandegado: null, lados: 2, vaos: ultimo?.vaos || 10, niveis: ultimo?.niveis || 4, medidas: ultimo ? medidasDe(layout, ultimo.id) : MEDIDAS });
    setPainel('novo');
  }
  function escolherNoMapa(codigo) {
    if (painel === 'novo') return; // Quem está preenchendo o corredor novo não perde o que digitou por tocar no mapa.
    setPainel(corredores.find((c) => c.codigo === codigo)?.id ?? null);
  }

  async function salvar() {
    const [problema] = problemas(layout);
    if (problema) { setAviso({ texto: problema }); return; }
    setOcupado('Salvando…');
    try {
      await request('/layout/salvar', { method: 'POST', token: session.token, body: layout });
      setSalvo(layout);
      setSlots((await request('/warehouse/map', { token: session.token })).slots);
    } catch (e) { falha(e); } finally { setOcupado(''); }
  }

  function exportar() {
    const url = URL.createObjectURL(new Blob([exportLayout(layout)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `layout-luro-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importar(e) {
    const [f] = e.target.files;
    e.target.value = '';
    if (!f) return;
    try {
      if (f.size > MAX_ARQUIVO) throw new Error('o arquivo passa de 2 MB');
      mudar(parseLayout(await f.text()));
      setPainel(null);
    } catch (erro) { setAviso({ texto: `Não foi possível importar: ${erro.message}` }); }
  }
  async function exemplo(caminho, pergunta, titulo, resposta) {
    if (!(await confirmar(pergunta, titulo))) return;
    setOcupado('Criando…');
    try {
      const r = await request(caminho, { method: 'POST', token: session.token });
      await carregar();
      setAviso({ tom: 'ok', texto: resposta(r) });
    } catch (e) { falha(e); } finally { setOcupado(''); }
  }
  const perde = mudancas > 0 ? ' O que você mudou e não salvou será perdido.' : '';
  const mais = [
    ['Exportar arquivo', exportar],
    ['Importar arquivo', () => arquivo.current.click()],
    ['Criar armazém de exemplo', () => exemplo('/layout/exemplo', `O exemplo anterior e o estoque dele serão substituídos.${perde}`, 'Criar armazém de exemplo?', (r) => `Armazém criado com ${numero(r.positionsGenerated)} posições.`)],
    ['Gerar estoque de exemplo', () => exemplo('/warehouse/estoque-exemplo', `Cargas de exemplo entram nas posições livres do armazém.${perde}`, 'Gerar estoque de exemplo?', (r) => (r.motivo ? `Estoque não gerado: ${r.motivo}.` : `Estoque criado com ${numero(r.criadas)} cargas.`))],
  ];

  const situacao = ocupado || (mudancas > 0 ? 'Alterações não salvas' : `${plural(corredores.length, 'corredor', 'corredores')}, ${plural(posicoes, 'posição', 'posições')}`);
  const atual = destaque[0] ?? '';
  return (
    <div className="ed">
      <header className="ed-topo">
        <button type="button" className="usr-btn usr-btn--secundario ed-voltar" onClick={painel === null ? sair : voltarUmNivel}>Voltar</button>
        <div className="ed-titulo"><h1>Editar layout</h1><p role="status" className={mudancas > 0 && !ocupado ? 'ed-pendente' : ''}>{layout ? situacao : 'Carregando…'}</p></div>
        {layout && (
          <div className="ed-acoes">
            <button type="button" className="usr-btn usr-btn--secundario" aria-pressed={painel === 'novo'} onClick={abrirNovo}>Novo corredor</button>
            <button type="button" className="usr-btn usr-btn--secundario" disabled={historico.length === 0} onClick={desfazer}>Desfazer</button>
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setEm3d(!em3d)}>{em3d ? 'Ver em 2D' : 'Ver em 3D'}</button>
            <Mais itens={mais} />
          </div>
        )}
        {layout && <button type="button" className="usr-btn usr-btn--primario ed-salvar" disabled={mudancas === 0 || Boolean(ocupado)} onClick={salvar}>Salvar layout</button>}
      </header>
      <input ref={arquivo} type="file" accept=".json,application/json" hidden onChange={importar} />
      <div className={`ed-corpo${painel ? ' ed-corpo--painel' : ''}`}>
        <main className="ed-mapa">
          {falhou && <div className="ed-vazio"><p>Não foi possível abrir o layout.</p><button type="button" className="usr-btn usr-btn--secundario" onClick={carregar}>Tentar de novo</button></div>}
          {layout && noMapa.length === 0 && <div className="ed-vazio"><p>O armazém ainda não tem corredores.</p><button type="button" className="usr-btn usr-btn--primario" onClick={abrirNovo}>Novo corredor</button></div>}
          {noMapa.length > 0 && (em3d
            ? <Mapa3D corredores={noMapa} atual={atual} onCorredor={escolherNoMapa} />
            : <Mapa2D corredores={noMapa} destaque={destaque} onCorredor={escolherNoMapa} />)}
          {noMapa.length > 0 && painel === null && <p className="ed-dica">Toque num corredor para mudar, repetir ou excluir</p>}
        </main>
        {painel === 'novo' && form && (
          <aside className="ed-painel" aria-label="Novo corredor">
            <PainelNovo form={form} setForm={setForm} nomesUsados={corredores.map((c) => c.codigo)} previa={comNovos} onFechar={() => setPainel(null)}
              onAdicionar={() => { mudar(comNovos); setPainel(form.quantos === 1 ? comNovos.ruas.at(-1).id : null); }} />
          </aside>
        )}
        {escolhido && (
          <aside className="ed-painel" aria-label="Corredor escolhido" key={escolhido.id}>
            <PainelCorredor c={escolhido} layout={layout} cargas={cargasDoCorredor(escolhido.codigo, slots)} nomesUsados={corredores.filter((c) => c !== escolhido).map((c) => c.codigo)}
              prateleirasUsadas={[...corredores.flatMap((c) => c.nomes.map(codeFromName)), ...foraDoDesenho]} onMudar={mudar} onFechar={() => setPainel(null)}
              onRepetir={() => { const novo = repetirCorredor(layout, escolhido.id, foraDoDesenho); mudar(novo); setPainel(novo.ruas.at(-1).id); }}
              onExcluir={() => { mudar(removerCorredor(layout, escolhido.id)); setPainel(null); }} />
          </aside>
        )}
      </div>
      <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
    </div>
  );
}
