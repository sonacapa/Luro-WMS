// Editar layout (só administrador). O armazém é montado por corredores, no mesmo mapa 2D e 3D da tela Mapa do armazém, em tela cheia.
// Abre o último layout salvo e grava em /layout/salvar. O servidor é quem decide o que pode mudar: corredor com carga não some nem muda de tamanho.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { LIMITES, MEDIDAS, adicionarVarios, cargasDoCorredor, contarMudancas, corredoresDoLayout, corredoresParaOMapa, medidasDe, minimoDoCorredor, mudarCorredor, mudarPrateleira, problemas, proximoNome, removerCorredor, repetirCorredor } from '../layout/plano.js';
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

// `aoVivo`: o desenho acompanha enquanto a pessoa digita. Sem ele, o valor entra ao sair do campo.
function Contador({ rotulo, ajuda, valor, min = 1, max, bloqueado, aoVivo = false, onMudar }) {
  const id = useId();
  const [texto, setTexto] = useState(String(valor));
  const [aviso, setAviso] = useState('');
  const limite = (n) => (n > max ? `O máximo é ${max}.` : n < min ? `O mínimo é ${min}: há carga até ali.` : '');
  const digitando = useRef(false);
  useEffect(() => { if (!digitando.current) setTexto(String(valor)); }, [valor]);
  const usar = (n) => { const v = Math.min(max, Math.max(min, n)); if (v !== valor) onMudar(v); return v; };
  function digitar(t) {
    const limpo = t.replace(/[^0-9]/g, '').slice(0, 4);
    digitando.current = true;
    setTexto(limpo);
    setAviso(Number(limpo) > max ? limite(Number(limpo)) : '');
    if (aoVivo && Number(limpo) >= 1) usar(Number(limpo));
  }
  // Campo vazio ou zero volta ao valor que estava.
  const terminar = () => { digitando.current = false; if (Number(texto) >= 1) setAviso((a) => limite(Number(texto)) || a); setTexto(String(Number(texto) >= 1 ? usar(Number(texto)) : valor)); };
  const passo = (d) => { setAviso(''); setTexto(String(usar(valor + d))); };
  return (
    <div className="ed-campo">
      <label htmlFor={id}>{rotulo}</label>
      <span className="ed-contador">
        <button type="button" aria-label={`Diminuir ${rotulo.toLowerCase()}`} disabled={bloqueado || valor <= min} onClick={() => passo(-1)}>−</button>
        <input id={id} type="text" inputMode="numeric" autoComplete="off" value={texto} disabled={bloqueado} onFocus={(e) => e.target.select()} onChange={(e) => digitar(e.target.value)} onBlur={terminar} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); terminar(); e.target.select(); } }} />
        <button type="button" aria-label={`Aumentar ${rotulo.toLowerCase()}`} disabled={bloqueado || valor >= max} onClick={() => passo(1)}>+</button>
      </span>
      {aviso ? <small className="ed-erro" role="alert">{aviso}</small> : ajuda && <small>{ajuda}</small>}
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

function erroNoNome(texto, outros, maximo) {
  const codigo = codeFromName(texto);
  if (!codigo) return 'Digite um nome.';
  if (codigo.length > maximo) return `Use até ${maximo} letras e números.`;
  return outros.includes(codigo) ? 'Já existe este nome no armazém.' : '';
}

// Só muda o layout quando a pessoa termina de digitar. Nome com erro não entra.
function CampoNome({ rotulo, valor, outros, bloqueado, maximo = LIMITES.letras, onMudar }) {
  const id = useId();
  const [texto, setTexto] = useState(valor);
  useEffect(() => { setTexto(valor); }, [valor]);
  const erro = erroNoNome(texto, outros, maximo);
  // Com erro, o texto fica na tela com o aviso, e o layout não é salvo até a pessoa corrigir.
  const terminar = () => { if (!erro && texto.trim() !== valor) onMudar(texto.trim()); };
  return (
    <div className="ed-campo">
      <label>{rotulo}<input type="text" autoComplete="off" maxLength={MAX_NOME} value={texto} disabled={bloqueado} aria-invalid={Boolean(erro)} aria-describedby={erro ? id : undefined} onChange={(e) => setTexto(e.target.value)} onBlur={terminar} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); terminar(); } }} /></label>
      {erro && <small id={id} className="ed-erro" role="alert">{erro}</small>}
    </div>
  );
}

const SIM_NAO = [[true, 'Sim'], [false, 'Não']];
const vaosEmPosicoes = (v) => `${plural(v, 'vão', 'vãos')} = ${v * POSICOES_POR_VAO} posições em cada nível`;

function PainelNovo({ form, setForm, nomesUsados, previa, onAdicionar, onFechar }) {
  const mudar = (parte) => setForm({ ...form, ...parte });
  const novos = corredoresDoLayout(previa).slice(-form.quantos);
  const total = novos.reduce((s, c) => s + c.total, 0);
  const cheio = corredoresDoLayout(previa).reduce((s, c) => s + c.total, 0) > LIMITES.posicoes;
  const erroNome = erroNoNome(form.nome, nomesUsados, LIMITES.letras - (form.quantos > 1 ? 2 : 0));
  const titulo = useRef(null);
  useEffect(() => { titulo.current.focus(); }, []);
  const medida = (chave, rotulo) => (
    <label key={chave}>{rotulo}<input type="number" min="0.3" max="10" step="0.01" value={form.medidas[chave]} onChange={(e) => mudar({ medidas: { ...form.medidas, [chave]: e.target.value } })} /></label>
  );
  const medidasCertas = Object.values(form.medidas).every((m) => Number(m) >= 0.3 && Number(m) <= 10);
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (form.alfandegado !== null && !erroNome && medidasCertas && !cheio) onAdicionar(); }}>
      <header><h2 ref={titulo} tabIndex={-1}>Novo corredor</h2><button type="button" className="ed-fechar" onClick={onFechar}>Fechar</button></header>
      <div className="ed-painel__corpo">
        <Contador rotulo="Quantos corredores" valor={form.quantos} max={LIMITES.corredores} aoVivo onMudar={(quantos) => mudar({ quantos })} />
        <div className="ed-campo">
          <label>{form.quantos > 1 ? 'Nome do primeiro' : 'Nome'}<input type="text" maxLength={MAX_NOME} value={form.nome} aria-invalid={Boolean(erroNome)} onChange={(e) => mudar({ nome: e.target.value })} /></label>
          {erroNome ? <small className="ed-erro" role="alert">{erroNome}</small> : form.quantos > 1 && <small>{novos.length > 2 ? `Depois: ${novos[1].nome} até ${novos.at(-1).nome}` : `Depois: ${novos[1]?.nome}`}</small>}
        </div>
        <Escolha rotulo="É alfandegado?" opcoes={SIM_NAO} valor={form.alfandegado} onMudar={(alfandegado) => mudar({ alfandegado })} />
        <Escolha rotulo="Prateleiras" opcoes={[[2, 'Dois lados'], [1, 'Um lado']]} valor={form.lados} onMudar={(lados) => mudar({ lados })} />
        <Contador rotulo="Vãos por lado" ajuda={vaosEmPosicoes(form.vaos)} valor={form.vaos} max={LIMITES.vaos} aoVivo onMudar={(vaos) => mudar({ vaos })} />
        <Contador rotulo="Níveis" valor={form.niveis} max={LIMITES.niveis} aoVivo onMudar={(niveis) => mudar({ niveis })} />
        <details className="ed-medidas"><summary>Medidas em metros</summary>
          <div>{medida('larguraPosicao', 'Largura da posição')}{medida('profundidade', 'Profundidade')}{medida('alturaNivel', 'Altura do nível')}{medida('larguraCorredor', 'Largura do corredor')}</div>
          {!medidasCertas && <small className="ed-erro" role="alert">Use medidas entre 0,3 e 10 metros.</small>}
        </details>
      </div>
      <footer>
        <p>{plural(total, 'posição', 'posições')} em {novos.length === 1 ? `${novos[0].nomes.length === 1 ? 'uma prateleira' : 'duas prateleiras'}, ${novos[0].nomes.join(' e ')}` : `${numero(novos.length)} corredores`}</p>
        {cheio && <small className="ed-erro" role="alert">O armazém passaria de {numero(LIMITES.posicoes)} posições, que é o limite.</small>}
        {form.alfandegado === null && <small>Falta dizer se é alfandegado.</small>}
        <button type="submit" className="usr-btn usr-btn--primario" disabled={form.alfandegado === null || Boolean(erroNome) || !medidasCertas || cheio}>{form.quantos > 1 ? `Adicionar ${form.quantos} corredores` : 'Adicionar corredor'}</button>
      </footer>
    </form>
  );
}

function PainelCorredor({ c, layout, cargas, minimo, nomesUsados, prateleirasUsadas, onMudar, onRepetir, onExcluir, onFechar }) {
  const preso = cargas > 0;
  return (
    <div>
      <header><h2 tabIndex={-1}>{c.nome}</h2><button type="button" className="ed-fechar" onClick={onFechar}>Fechar</button></header>
      <div className="ed-painel__corpo">
        <p className="ed-resumo">{plural(c.total, 'posição', 'posições')}, {cargas > 0 ? `${numero(cargas)} com carga` : 'nenhuma com carga'}</p>
        {preso && <p className="ed-nota">Este corredor tem carga. Pode aumentar, e diminuir só até a última posição ocupada. Para trocar o nome ou excluir, tire a carga antes.</p>}
        <CampoNome rotulo="Nome" valor={c.nome} outros={nomesUsados} bloqueado={preso} onMudar={(nome) => onMudar(mudarCorredor(layout, c.id, { nome }))} />
        <Escolha rotulo="É alfandegado?" opcoes={SIM_NAO} valor={c.alfandegado} bloqueado={preso} onMudar={(alfandegado) => alfandegado !== c.alfandegado && onMudar(mudarCorredor(layout, c.id, { alfandegado }))} />
        {c.prateleiras.length > 0 && (
          <>
            <Contador rotulo="Vãos por lado" ajuda={vaosEmPosicoes(c.vaos)} valor={c.vaos} min={minimo.vaos} max={LIMITES.vaos} onMudar={(vaos) => onMudar(mudarCorredor(layout, c.id, { vaos }))} />
            <Contador rotulo="Níveis" valor={c.niveis} min={minimo.niveis} max={LIMITES.niveis} onMudar={(niveis) => onMudar(mudarCorredor(layout, c.id, { niveis }))} />
            <div className="ed-dupla">
              {c.prateleiras.map((p, i) => <CampoNome key={p.id} rotulo={c.prateleiras.length > 1 ? `Prateleira ${i + 1}` : 'Prateleira'} maximo={LIMITES.letrasPrateleira} valor={p.nome} outros={prateleirasUsadas.filter((n) => n !== codeFromName(p.nome))} bloqueado={preso} onMudar={(nome) => onMudar(mudarPrateleira(layout, p.id, nome))} />)}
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
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setAberto(false); caixa.current.querySelector('button').focus(); } };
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
  const [gravou, setGravou] = useState(false); // Acabou de salvar: a situação diz isso até a próxima mudança.
  const versao = useRef(0); // Versão do layout que foi aberta. O servidor recusa se outra pessoa salvou depois.
  const [falhou, setFalhou] = useState(false);
  const [aviso, setAviso] = useState(null);
  const arquivo = useRef(null);
  const topo = useRef(null);
  const botaoNovo = useRef(null);

  const recarregar = useRef(null);
  const falha = useCallback(async (e) => {
    if (e instanceof ApiError && e.status === 401) { onSessionExpired(); return; }
    if (e.code === 'LAYOUT_MUDOU') {
      if (await confirmar('Outra pessoa salvou o layout depois que você abriu esta tela. Ao abrir a versão nova, o que você mudou aqui se perde.', 'O layout mudou', 'Abrir a versão nova')) recarregar.current();
      return;
    }
    setAviso({ texto: e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.' });
  }, [onSessionExpired]);

  const carregar = useCallback(async () => {
    setFalhou(false);
    try {
      const [atual, mapa] = await Promise.all([request('/layout/atual', { token: session.token }), request('/warehouse/map', { token: session.token })]);
      const { numero: n, ...desenho } = atual ?? {};
      const l = desenho.versao ? desenho : emptyLayout();
      versao.current = n ?? 0;
      setSlots(mapa.slots); setSalvo(l); setLayout(l); setHistorico([]); setPainel(null); setForm(null); setGravou(false);
    } catch (e) { setFalhou(true); falha(e); }
  }, [session.token, falha]);
  useEffect(() => { recarregar.current = carregar; carregar(); }, [carregar]);

  const corredores = useMemo(() => corredoresDoLayout(layout), [layout]);
  // Corredor novo preenchido e ainda não adicionado: aparece no mapa, então não pode se perder calado.
  const porAdicionar = form !== null && form.alfandegado !== null;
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
  // No 2D do editor o nome diz quem é alfandegado, que é a regra que mais pesa na hora de guardar carga. No 3D não cabe no celular.
  const noMapa2d = useMemo(() => {
    const alfandegados = new Set(corredoresDoLayout(comNovos).filter((c) => c.alfandegado).map((c) => c.codigo));
    return noMapa.map((c) => (alfandegados.has(c.codigo) ? { ...c, nome: `${c.nome}, alfandegado` } : c));
  }, [comNovos, noMapa]);
  const escolhido = corredores.find((c) => c.id === painel) ?? null;
  const destaque = useMemo(() => (painel === 'novo' ? corredoresDoLayout(comNovos).slice(corredores.length).map((c) => c.codigo) : escolhido ? [escolhido.codigo] : []), [painel, comNovos, corredores.length, escolhido]);
  const posicoes = corredores.reduce((s, c) => s + c.total, 0);

  const mudar = useCallback((novo) => { setHistorico((h) => [...h.slice(1 - MAX_HISTORICO), layout]); setLayout(novo); setGravou(false); }, [layout]);
  const desfazer = useCallback(() => {
    if (historico.length === 0) return;
    const anterior = historico.at(-1);
    setGravou(false);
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

  const sair = async () => { if ((mudancas === 0 && !porAdicionar) || await confirmar('O que você mudou e não salvou será perdido.', 'Sair sem salvar?', 'Sair sem salvar')) onSair(); };
  useVoltar(true, sair, 0);
  // O campo em que a pessoa está digitando grava ao perder o foco, antes de o painel fechar.
  const fecharPainel = useCallback(() => {
    document.activeElement?.blur?.();
    setPainel(null);
    setTimeout(() => { if (document.activeElement === document.body) botaoNovo.current?.focus({ preventScroll: true }); }, 0);
  }, []);
  useVoltar(painel !== null, fecharPainel, 1);
  // O editor cobre a tela: o menu que ficou por baixo não recebe Tab nem toque.
  useEffect(() => {
    const deBaixo = document.querySelectorAll('.menu, .topo, .barra');
    deBaixo.forEach((el) => { el.inert = true; });
    topo.current.focus();
    return () => deBaixo.forEach((el) => { el.inert = false; });
  }, []);
  useEffect(() => {
    if (painel === null) return undefined;
    const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .ed-mais > div')) fecharPainel(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [painel, fecharPainel]);
  useEffect(() => {
    if (mudancas === 0 && !porAdicionar) return undefined;
    const segurar = (e) => { e.preventDefault(); };
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [mudancas, porAdicionar]);
  // Quem usa teclado não perde o lugar quando o painel troca.
  useEffect(() => {
    if (painel !== null && document.activeElement === document.body) document.querySelector('.ed-painel h2')?.focus({ preventScroll: true });
  }, [painel]);

  function abrirNovo() {
    // O que já foi preenchido e não adicionado continua ali.
    if (form && !corredores.some((c) => c.codigo === codeFromName(form.nome))) { setPainel('novo'); return; }
    const ultimo = corredores.at(-1);
    setForm({ quantos: 1, nome: proximoNome(layout), alfandegado: null, lados: 2, vaos: ultimo?.vaos || 10, niveis: ultimo?.niveis || 4, medidas: ultimo ? medidasDe(layout, ultimo.id) : MEDIDAS });
    setPainel('novo');
  }
  function escolherNoMapa(codigo) {
    if (painel === 'novo') return; // Quem está preenchendo o corredor novo não perde o que digitou por tocar no mapa.
    setPainel(corredores.find((c) => c.codigo === codigo)?.id ?? null);
  }

  async function salvar() {
    if (painel === 'novo' && porAdicionar) { setAviso({ texto: 'O corredor novo ainda não foi adicionado. Toque em Adicionar corredor e depois salve.' }); return; }
    if (document.querySelector('.ed-painel [aria-invalid="true"]')) { setAviso({ texto: 'Corrija o nome marcado antes de salvar.' }); return; }
    const [problema] = problemas(layout);
    if (problema) { setAviso({ texto: problema }); return; }
    setOcupado('Salvando…');
    try {
      const r = await request('/layout/salvar', { method: 'POST', token: session.token, body: { ...layout, numero: versao.current } });
      versao.current = r.numero;
      setSalvo(layout);
      setGravou(true);
      // Já salvou: se só a leitura do mapa falhar, o desenho continua certo com as cargas de antes.
      await request('/warehouse/map', { token: session.token }).then((m) => setSlots(m.slots)).catch(() => {});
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
      if (f.size > MAX_ARQUIVO) throw new Error();
      const { numero: _, ...desenho } = parseLayout(await f.text());
      const comRua = new Set(desenho.prateleiras.map((p) => p.ruaId));
      if (desenho.ruas.some((r) => !comRua.has(r.id)) || comRua.has(null) || comRua.has(undefined)) throw new Error();
      mudar(desenho);
      setPainel(null);
    } catch { setAviso({ texto: 'Este arquivo não é um layout do LuRo. Use um arquivo criado em Mais, Exportar arquivo.' }); }
  }
  async function exemplo(caminho, pergunta, titulo, resposta) {
    if (!(await confirmar(pergunta, titulo))) return;
    setOcupado('Criando…');
    try {
      const r = await request(caminho, { method: 'POST', token: session.token });
      await carregar();
      setAviso(r.motivo ? { texto: `Estoque não gerado: ${r.motivo}.` } : { tom: 'ok', texto: resposta(r) });
    } catch (e) { falha(e); } finally { setOcupado(''); }
  }
  const perde = mudancas > 0 ? ' O que você mudou e não salvou será perdido.' : '';
  const mais = [
    ['Exportar arquivo', exportar],
    ['Importar arquivo', () => arquivo.current.click()],
    // Dados de exemplo só entram num armazém vazio: nunca no lugar do que é de verdade.
    salvo.ruas.length === 0 && ['Criar armazém de exemplo', () => exemplo('/layout/exemplo', `Entram 4 corredores prontos, sem carga, para conhecer o sistema.${perde}`, 'Criar armazém de exemplo?', (r) => `Armazém criado com ${numero(r.positionsGenerated)} posições.`)],
    salvo.ruas.length > 0 && slots.length > 0 && slots.every((x) => x.lpn === null) && ['Gerar estoque de exemplo', () => exemplo('/warehouse/estoque-exemplo', `Cargas fictícias, só para teste, entram nas posições livres do armazém.${perde}`, 'Gerar estoque de exemplo?', (r) => `Estoque criado com ${numero(r.criadas)} cargas.`)],
  ].filter(Boolean);

  const podeSalvar = !ocupado && (mudancas > 0 || (painel === 'novo' && porAdicionar));
  const situacao = ocupado || (mudancas > 0 ? 'Alterações não salvas' : `${gravou ? 'Layout salvo. ' : ''}${plural(corredores.length, 'corredor', 'corredores')}, ${plural(posicoes, 'posição', 'posições')}`);
  return (
    <div className="ed" ref={topo} tabIndex={-1} aria-label="Editar layout" role="region">
      <header className="ed-topo">
        <button type="button" className="usr-btn usr-btn--secundario ed-voltar" onClick={painel === null ? sair : voltarUmNivel}>Voltar</button>
        <div className="ed-titulo"><h1>Editar layout</h1><p role="status" className={mudancas > 0 && !ocupado ? 'ed-pendente' : ''}>{layout ? situacao : 'Carregando…'}</p></div>
        {layout && (
          <div className="ed-acoes">
            <button ref={botaoNovo} type="button" className="usr-btn usr-btn--secundario" aria-pressed={painel === 'novo'} onClick={abrirNovo}>Novo corredor</button>
            <button type="button" className="usr-btn usr-btn--secundario" disabled={historico.length === 0} onClick={desfazer}>Desfazer</button>
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setEm3d(!em3d)}>{em3d ? 'Ver em 2D' : 'Ver em 3D'}</button>
            <Mais itens={mais} />
          </div>
        )}
        {/* aria-disabled e não disabled: o clique que tira o cursor de um campo já vale para salvar. */}
        {layout && <button type="button" className="usr-btn usr-btn--primario ed-salvar" aria-disabled={!podeSalvar} onClick={() => { if (podeSalvar) salvar(); }}>Salvar layout</button>}
      </header>
      <input ref={arquivo} type="file" accept=".json,application/json" hidden onChange={importar} />
      <div className={`ed-corpo${painel ? ' ed-corpo--painel' : ''}`}>
        <main className="ed-mapa">
          {falhou && <div className="ed-vazio"><p>Não foi possível abrir o layout.</p><button type="button" className="usr-btn usr-btn--secundario" onClick={carregar}>Tentar de novo</button></div>}
          {layout && noMapa.length === 0 && painel === null && <div className="ed-vazio"><p>O armazém ainda não tem corredores.</p><button type="button" className="usr-btn usr-btn--primario" onClick={abrirNovo}>Novo corredor</button></div>}
          {noMapa.length > 0 && (em3d
            ? <Mapa3D corredores={noMapa} atual={destaque} onCorredor={escolherNoMapa} />
            : <Mapa2D corredores={noMapa2d} destaque={destaque} onCorredor={escolherNoMapa} />)}
          {noMapa.length > 0 && painel === null && <p className="ed-dica">Toque num corredor para mudar, repetir ou excluir</p>}
        </main>
        {painel === 'novo' && form && (
          <aside className="ed-painel" aria-label="Novo corredor">
            <PainelNovo form={form} setForm={setForm} nomesUsados={corredores.map((c) => c.codigo)} previa={comNovos} onFechar={() => { setForm(null); fecharPainel(); }}
              onAdicionar={() => { mudar(comNovos); setForm(null); setPainel(form.quantos === 1 ? comNovos.ruas.at(-1).id : null); }} />
          </aside>
        )}
        {escolhido && (
          <aside className="ed-painel" aria-label="Corredor escolhido" key={escolhido.id}>
            <PainelCorredor c={escolhido} layout={layout} cargas={cargasDoCorredor(escolhido.codigo, slots)} minimo={minimoDoCorredor(escolhido.codigo, slots)} nomesUsados={corredores.filter((c) => c !== escolhido).map((c) => c.codigo)}
              prateleirasUsadas={[...corredores.flatMap((c) => c.nomes.map(codeFromName)), ...foraDoDesenho]} onMudar={mudar} onFechar={fecharPainel}
              onRepetir={() => { const novo = repetirCorredor(layout, escolhido.id, foraDoDesenho); mudar(novo); setPainel(novo.ruas.at(-1).id); }}
              onExcluir={() => { document.activeElement?.blur?.(); mudar(removerCorredor(layout, escolhido.id)); fecharPainel(); }} />
          </aside>
        )}
      </div>
      <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
    </div>
  );
}
