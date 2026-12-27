// Liberar veículo e Carregar do coletor. Liberar lista os agendamentos e abre o detalhe (o que vai ser carregado e o que está separado).
// Carregar mostra os veículos no terminal: escolhe o veículo, inicia e bipa as etiquetas uma a uma até a quantidade agendada.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  coletarEtiqueta, detalharAgendamento, etiquetasPendentesLote, iniciarCarregamento, listarAgendamentos, listarLotes,
  registrarChegada, registroAgendamento, veiculosNoTerminal,
} from '../api/coletor.js';
import { confirmar } from '../components/Dialogo.jsx';
import { Destaque, Pares, Progresso } from '../components/Pecas.jsx';
import { lugarEmLinha } from '../utils/mapa.js';
import { horaDe, quandoCurto } from '../utils/quando.js';
import { TermoAvaria } from './agendamentos/TermoAvaria.jsx';
import { CartaoVeiculo } from './coletor/CartaoVeiculo.jsx';
import { sinal } from '../utils/sinal.js';
import { useLeitor } from './coletor/leitor.js';
import { BotaoCamera } from '../components/BotaoCamera.jsx';
import { useVoltar } from '../utils/voltar.js';

const STATUS_LABEL = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Em doca', CARREGANDO: 'Carregando',
  CONFERIDO: 'Conferido', FINALIZADO: 'Finalizado', RETIDO_BLOQUEIO: 'Retido', NO_SHOW: 'Não compareceu',
};

const ROTULO_ACAO = {
  VEICULO_CHEGOU: 'Veículo chegou ao terminal',
  CARREGAMENTO_INICIADO: 'Carregamento iniciado',
  ETIQUETA_COLETADA: 'Etiqueta coletada',
  CARREGAMENTO_CONCLUIDO: 'Carregamento concluído',
  TERMO_AVARIA_ENTREGUE: 'Termo de avaria entregue ao motorista',
  ETIQUETA_SEPARADA: 'Etiqueta separada',
  ENDERECADA: 'Etiqueta endereçada',
  TRANSFERIDA: 'Etiqueta transferida',
};

export function mensagemDe(error) {
  return error instanceof ApiError ? error.message : 'Sem conexão com o servidor. Tente de novo.';
}

const TOM_VEICULO = { NO_PATIO: 'aviso', EM_DOCA: 'andamento', CARREGANDO: 'andamento', CONFERIDO: 'ok', RETIDO_BLOQUEIO: 'erro' };
const SELO_VEICULO = { NO_PATIO: 'Sem doca', EM_DOCA: 'Em doca', CARREGANDO: 'Carregando', CONFERIDO: 'Conferido', RETIDO_BLOQUEIO: 'Retido' };
const empresa = (v) => [v.transportadora ?? 'Sem transportadora', v.doca].filter(Boolean).join(', ');

// Detalhe do veículo: o que vai ser carregado, com separação e coleta, e tudo o que já aconteceu. Também abre pela tela de docas.
export function VisaoDetalhe({ token, codigo, onVoltar, onErro, onResultado, onTitulo }) {
  const [dados, setDados] = useState(null);
  const [lotes, setLotes] = useState(null);
  const [lote, setLote] = useState(null);
  const [registro, setRegistro] = useState([]);
  const [termo, setTermo] = useState(false);
  useVoltar(true, onVoltar);

  async function carregar() {
    try {
      const [d, l, r] = await Promise.all([detalharAgendamento(token, codigo), listarLotes(token, codigo), registroAgendamento(token, codigo)]);
      setDados(d); setLotes(l); setRegistro(r);
      onTitulo(d.placa, `${codigo}, ${empresa(d)}, ${quandoCurto(d.agendadoPara)}`);
    } catch (error) { onErro(mensagemDe(error)); }
  }
  useEffect(() => { carregar(); }, [codigo]);

  if (lote) return <VisaoLote token={token} codigo={codigo} lote={lote} onVoltar={() => { setLote(null); carregar(); }} onErro={onErro} />;

  if (termo) return <section className="col-conteudo"><TermoAvaria token={token} codigo={codigo} podeEntregar={dados.status !== 'AGENDADO'} onVoltar={() => { setTermo(false); carregar(); }} onErro={onErro} onFeito={(texto) => { onResultado({ ok: true, texto }); setTermo(false); carregar(); }} /></section>;

  async function chegou() {
    if (!(await confirmar(`Confira a placa: ${dados.placa}. Registrar a chegada?`, 'Registrar chegada?'))) return;
    try {
      const r = await registrarChegada(token, codigo);
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      await carregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (!dados || !lotes) return <section className="col-conteudo"><p className="col-ajuda">Carregando…</p></section>;
  const { total, separadas, coletadas } = dados.resumo;
  const travadas = dados.etiquetas.filter((e) => e.travada);
  const avariadas = dados.etiquetas.filter((e) => e.avariada);
  const semTermo = avariadas.some((e) => e.semTermo);
  return (
    <section className="col-conteudo" aria-label="Detalhe do agendamento">
      {travadas.length > 0 && <p className="col-alerta">{travadas.length === 1 ? `A etiqueta ${travadas[0].etiqueta} tem trava ativa.` : `${travadas.length} etiquetas têm trava ativa.`} O veículo só sai sem travas e com tudo carregado.</p>}
      {avariadas.length > 0 && <p className={semTermo ? 'col-alerta' : 'col-feito'}>{avariadas.length === 1 ? '1 etiqueta avariada.' : `${avariadas.length} etiquetas avariadas.`} {semTermo ? 'Entregue o termo de avaria ao motorista antes de ele sair.' : 'O termo de avaria já foi entregue ao motorista.'}</p>}
      {avariadas.length > 0 && <button type="button" className={`col-botao${semTermo ? '' : ' col-botao--linha'}`} onClick={() => setTermo(true)}>{semTermo ? 'Abrir termo de avaria' : 'Ver termo de avaria'}</button>}
      <div className="col-carga"><Pares itens={[['Situação', STATUS_LABEL[dados.status] ?? dados.status], ['Doca', dados.doca ?? 'Sem doca'], ['Veículo', dados.veiculo], dados.chegada && ['Chegou', quandoCurto(dados.chegada)], dados.iniciadoPor && ['Carregamento iniciado por', dados.iniciadoPor]]} /></div>
      <Progresso feito={separadas} total={total} texto={`${separadas} de ${total} etiquetas separadas`} />
      <Progresso feito={coletadas} total={total} texto={`${coletadas} de ${total} etiquetas no veículo`} />
      {dados.status === 'AGENDADO' && <button type="button" className="col-botao" onClick={chegou}>Registrar chegada</button>}
      <h2 className="col-subtitulo">Lotes</h2>
      <ul className="pc-lista">
        {lotes.map((l) => (
          <li key={l.lote}><button type="button" className="col-linha" onClick={() => setLote(l.lote)}><b>{l.lote === 'SEM LOTE' ? 'Sem lote' : `Lote ${l.lote}`}</b><small>{l.etiquetasSeparadas} de {l.etiquetas} separadas, {Math.round(l.volumes)} volumes</small></button></li>
        ))}
      </ul>
      <h2 className="col-subtitulo">Registro</h2>
      {registro.length === 0 && <p className="col-ajuda">Nenhuma ação registrada ainda.</p>}
      {registro.length > 0 && <ul className="pc-lista">{registro.map((e, i) => <li key={`${e.quando}-${i}`}><span><b>{ROTULO_ACAO[e.acao] ?? e.acao}</b><small>{[e.alvo, `por ${e.quem}`].filter(Boolean).join(', ')}</small></span><small>{quandoCurto(e.quando)}</small></li>)}</ul>}
    </section>
  );
}

// Etiquetas de um lote que ainda faltam separar (estão fora da área de separação).
export function VisaoLote({ token, codigo, lote, onVoltar, onErro }) {
  const [etiquetas, setEtiquetas] = useState(null);
  useVoltar(true, onVoltar, 2);

  useEffect(() => {
    etiquetasPendentesLote(token, codigo, lote).then(setEtiquetas).catch((error) => onErro(mensagemDe(error)));
  }, [token, codigo, lote]);

  return (
    <section className="col-conteudo" aria-label="Etiquetas a separar">
      <h2 className="col-titulo">{lote === 'SEM LOTE' ? 'Sem lote' : `Lote ${lote}`}</h2>
      {etiquetas === null && <p className="col-ajuda">Carregando…</p>}
      {etiquetas?.length === 0 && <p className="col-feito">Todas as etiquetas deste lote já estão separadas.</p>}
      {etiquetas?.length > 0 && (
        <>
          <p className="col-ajuda">{etiquetas.length === 1 ? 'Falta separar 1 etiqueta.' : `Faltam separar ${etiquetas.length} etiquetas.`}</p>
          <ul className="pc-lista">{etiquetas.map((e) => <li key={e.etiqueta}><b>{e.etiqueta}</b><small>{Math.round(e.volumes ?? 0)} volumes, {e.endereco ?? 'sem posição'}</small></li>)}</ul>
        </>
      )}
    </section>
  );
}

// Veículos agendados, do mais cedo ao mais tarde. Tocar no veículo mostra os lotes; Chegou põe no terminal.
export function VisaoLiberar({ token, onErro, onResultado, onTitulo }) {
  const [lista, setLista] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [placa, setPlaca] = useState('');
  const [periodo, setPeriodo] = useState('hoje');
  const [versao, setVersao] = useState(0);
  const recarregar = () => setVersao((v) => v + 1);

  useEffect(() => {
    let ativo = true;
    setLista(null);
    listarAgendamentos(token, periodo).then((l) => ativo && setLista(l)).catch((error) => { if (ativo) { setLista([]); onErro(mensagemDe(error)); } });
    return () => { ativo = false; };
  }, [token, periodo, versao]);
  useEffect(() => {
    if (!aberto && lista) onTitulo('Liberar veículo', periodo === 'hoje' ? `${lista.length} ${lista.length === 1 ? 'esperado' : 'esperados'} hoje` : `${lista.length} nos próximos dias`);
  }, [aberto, lista, periodo, onTitulo]);

  async function chegou(v) {
    if (!(await confirmar(`Confira a placa: ${v.placa}. Registrar a chegada?`, 'Registrar chegada?'))) return;
    try {
      const r = await registrarChegada(token, v.agendamento);
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      recarregar();
    } catch (error) { onErro(mensagemDe(error)); }
  }

  if (aberto) return <VisaoDetalhe token={token} codigo={aberto} onVoltar={() => { setAberto(null); recarregar(); }} onErro={onErro} onResultado={onResultado} onTitulo={onTitulo} />;
  const so = (t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const visiveis = lista?.filter((v) => so(v.placa).includes(so(placa))) ?? [];
  return (
    <section className="col-conteudo" aria-label="Veículos agendados">
      <label className="col-campo"><span>Placa</span><input className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Digite a placa do veículo" value={placa} onChange={(e) => setPlaca(e.target.value)} /></label>
      <div className="col-alternar" role="group" aria-label="Período">
        {[['hoje', 'Hoje'], ['futuros', 'Próximos dias']].map(([v, r]) => <button key={v} type="button" aria-pressed={periodo === v} onClick={() => setPeriodo(v)}>{r}</button>)}
      </div>
      {lista === null && <p className="col-ajuda" role="status">Carregando…</p>}
      {lista !== null && visiveis.length === 0 && <p className="col-vazio">{placa.trim() ? `Nenhum veículo com a placa "${placa.trim()}" neste período.` : periodo === 'hoje' ? 'Nenhum veículo esperado para hoje.' : 'Nenhum agendamento nos próximos dias.'}</p>}
      {visiveis.map((a) => (
        <CartaoVeiculo key={a.agendamento} placa={a.placa} apoio={a.transportadora ?? 'Sem transportadora'} selo={a.etiquetasTotal === 0 ? 'Sem carga' : a.etiquetasSeparadas < a.etiquetasTotal ? 'Falta separar' : 'Separado'} tom={a.etiquetasTotal === 0 ? 'neutro' : a.etiquetasSeparadas < a.etiquetasTotal ? 'aviso' : 'ok'}
          detalhe={`${periodo === 'hoje' ? horaDe(a.agendadoPara) : quandoCurto(a.agendadoPara)}, ${a.etiquetasSeparadas} de ${a.etiquetasTotal} separadas`} onAbrir={() => setAberto(a.agendamento)}>
          <button type="button" className="col-botao col-botao--linha" aria-label={`Chegou ${a.placa}`} onClick={() => chegou(a)}>Chegou</button>
        </CartaoVeiculo>
      ))}
      {visiveis.length > 0 && <p className="col-ajuda col-fim">O sistema pede confirmação da placa antes de registrar a chegada.</p>}
    </section>
  );
}

const MAX_NA_LISTA = 8;

// Carregar: veículos no terminal, iniciar, bipar etiquetas uma a uma até completar.
export function VisaoCarregar({ token, bloqueado, onResultado, onErro, onTitulo }) {
  const [veiculos, setVeiculos] = useState(null);
  const [escolhido, setEscolhido] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [etiqueta, setEtiqueta] = useState('');
  const [feito, setFeito] = useState('');
  const [enviando, setEnviando] = useState(false);
  const campo = useRef(null);
  const ocupado = useRef(false);
  useLeitor(campo);
  // Veículo aberto agora: resposta que chega depois de sair dele é ignorada.
  const atual = useRef(null);

  async function carregarVeiculos() {
    try { setVeiculos(await veiculosNoTerminal(token)); } catch (error) { setVeiculos([]); onErro(mensagemDe(error)); }
  }
  async function carregarDetalhe(codigo) {
    const d = await detalharAgendamento(token, codigo);
    if (atual.current === codigo) setDetalhe(d);
  }
  useEffect(() => { carregarVeiculos(); return () => { atual.current = null; }; }, []);
  useEffect(() => { if (!bloqueado) campo.current?.focus(); }, [bloqueado, detalhe?.status]);

  useEffect(() => {
    if (escolhido && detalhe) onTitulo(`Carregar ${detalhe.placa}`, detalhe.doca ?? 'Sem doca'); else if (!escolhido) onTitulo('Carregar', 'Veículos no terminal');
  }, [escolhido, detalhe, onTitulo]);

  function voltar() {
    atual.current = null;
    setEscolhido(null); setDetalhe(null); setEtiqueta(''); setFeito('');
    carregarVeiculos();
  }
  useVoltar(Boolean(escolhido), voltar);

  async function selecionar(codigo) {
    atual.current = codigo;
    setEscolhido(codigo);
    try { await carregarDetalhe(codigo); } catch (error) { voltar(); onErro(mensagemDe(error)); }
  }
  async function iniciar() {
    try {
      const r = await iniciarCarregamento(token, escolhido);
      if (r.resultado !== 'ALLOW') onResultado({ ok: false, texto: r.mensagem });
      await carregarDetalhe(escolhido);
    } catch (error) { onErro(mensagemDe(error)); }
  }
  async function bipar(valor) {
    const lpn = valor.trim().toUpperCase();
    if (!lpn || ocupado.current) return;
    const codigo = escolhido;
    ocupado.current = true;
    setEnviando(true); setEtiqueta(''); setFeito('');
    try {
      const r = await coletarEtiqueta(token, { agendamento: codigo, lpn });
      if (atual.current !== codigo) return;
      if (r.resultado === 'ALLOW') { sinal(true); setFeito(r.mensagem); } else onResultado({ ok: false, texto: r.mensagem });
      await carregarDetalhe(codigo);
    } catch (error) { if (atual.current === codigo) onErro(mensagemDe(error)); } finally {
      ocupado.current = false;
      setEnviando(false);
    }
  }

  if (!escolhido) {
    return (
      <section className="col-conteudo" aria-label="Veículos no terminal">
        {veiculos === null && <p className="col-ajuda" role="status">Carregando…</p>}
        {veiculos?.length === 0 && <p className="col-vazio">Nenhum veículo no terminal agora.</p>}
        {veiculos?.map((v) => <CartaoVeiculo key={v.agendamento} placa={v.placa} apoio={empresa(v)} selo={SELO_VEICULO[v.status] ?? v.status} tom={TOM_VEICULO[v.status] ?? 'neutro'} detalhe={`${v.coletadas} de ${v.etiquetas} no veículo`} onAbrir={() => selecionar(v.agendamento)} />)}
        {veiculos !== null && <p className="col-ajuda col-fim">Se o veículo não aparece, registre a chegada em Liberar veículo.</p>}
      </section>
    );
  }
  if (!detalhe) return <section className="col-conteudo"><p className="col-ajuda" role="status">Carregando…</p></section>;

  const { total, coletadas, separadas } = detalhe.resumo;
  const progresso = <Progresso feito={coletadas} total={total} texto={`${coletadas} de ${total} etiquetas no veículo`} />;
  if (['CONFERIDO', 'FINALIZADO'].includes(detalhe.status)) {
    return (
      <section className="col-conteudo" aria-label="Carregamento completo">
        {progresso}
        <p className="col-feito" role="status">Carregamento completo. {detalhe.etiquetas.some((e) => e.semTermo) ? 'Falta entregar o termo de avaria ao motorista.' : 'A coordenação já pode fechar e expedir.'}</p>
        <button type="button" className="col-botao" onClick={voltar}>Escolher outro veículo</button>
      </section>
    );
  }
  if (detalhe.status !== 'CARREGANDO') {
    return (
      <section className="col-conteudo" aria-label="Iniciar carregamento">
        <Destaque acima={empresa(detalhe)} titulo={`${total} ${total === 1 ? 'etiqueta' : 'etiquetas'} para carregar`}><p>{separadas === total ? 'Todas já estão na área de separação.' : `${separadas} na área de separação. Faltam separar ${total - separadas}.`}</p></Destaque>
        <button type="button" className="col-botao" onClick={iniciar}>Iniciar carregamento</button>
      </section>
    );
  }
  const faltam = detalhe.etiquetas.filter((e) => !e.coletada);
  const dentro = detalhe.etiquetas.filter((e) => e.coletada).sort((a, b) => new Date(b.coletadaEm) - new Date(a.coletadaEm));
  const mais = (lista) => lista.length > MAX_NA_LISTA && <p className="col-ajuda">E mais {lista.length - MAX_NA_LISTA}.</p>;
  return (
    <section className="col-conteudo" aria-label="Coleta de etiquetas">
      {progresso}
      <form className="col-passo" onSubmit={(e) => { e.preventDefault(); bipar(campo.current.value); }}>
        <label className="col-campo"><span>Bipe a etiqueta que está entrando</span>
          <input ref={campo} className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} readOnly={enviando} placeholder="Bipe ou digite"
            value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} />
        </label>
        <BotaoCamera campo={campo} />
        {(etiqueta.trim() || enviando) && <button type="submit" className="col-botao" disabled={enviando}>{enviando ? 'Conferindo…' : 'Confirmar'}</button>}
      </form>
      {feito && <p className="col-feito" role="status">{feito}</p>}
      {faltam.length > 0 && <h2 className="col-subtitulo">Ainda faltam</h2>}
      {faltam.length > 0 && <ul className="pc-lista">{faltam.slice(0, MAX_NA_LISTA).map((e) => <li key={e.etiqueta}><b>{e.etiqueta}</b>{e.travada ? <span className="selo selo--erro">Com trava</span> : <small>{e.separada ? 'Na separação' : e.lugar ? lugarEmLinha(e.lugar) : 'Sem posição'}</small>}</li>)}</ul>}
      {mais(faltam)}
      {dentro.length > 0 && <h2 className="col-subtitulo">Já no veículo</h2>}
      {dentro.length > 0 && <ul className="pc-lista">{dentro.slice(0, MAX_NA_LISTA).map((e) => <li key={e.etiqueta}><b>{e.etiqueta}</b><small>{[e.coletadaEm && horaDe(e.coletadaEm), e.coletadaPor].filter(Boolean).join(', ')}</small></li>)}</ul>}
      {mais(dentro)}
      <p className="col-ajuda col-fim">O carregamento conclui sozinho quando a última etiqueta entra.</p>
    </section>
  );
}
