// Liberar veículo: lista os agendamentos e abre o detalhe (o que vai ser carregado e o que está separado). Carregar fica em coletor/Carregar.jsx.
import { useEffect, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  detalharAgendamento, etiquetasPendentesLote, listarAgendamentos, listarLotes, registrarChegada, registroAgendamento,
} from '../api/coletor.js';
import { confirmar } from '../components/Dialogo.jsx';
import { Pares, Progresso } from '../components/Pecas.jsx';
import { horaDe, quandoCurto } from '../utils/quando.js';
import { AvisoAvaria, TermoAvaria, lotesComAvaria } from './agendamentos/TermoAvaria.jsx';
import { CartaoVeiculo } from './coletor/CartaoVeiculo.jsx';
import { useVoltar } from '../utils/voltar.js';

const STATUS_LABEL = {
  AGENDADO: 'Agendado', NO_PATIO: 'No terminal', EM_DOCA: 'Liberado', CARREGANDO: 'Carregando',
  CONFERIDO: 'Conferido', FINALIZADO: 'Finalizado', RETIDO_BLOQUEIO: 'Retido', NO_SHOW: 'Não compareceu',
};

const ROTULO_ACAO = {
  VEICULO_CHEGOU: 'Veículo chegou ao terminal',
  CARREGAMENTO_INICIADO: 'Carregamento iniciado',
  ETIQUETA_COLETADA: 'Etiqueta coletada',
  CARREGAMENTO_CONCLUIDO: 'Carregamento concluído',
  TERMO_AVARIA_IMPRESSO: 'Termo de avaria impresso',
  ETIQUETA_SEPARADA: 'Etiqueta separada',
  ENDERECADA: 'Etiqueta endereçada',
  TRANSFERIDA: 'Etiqueta transferida',
};

export function mensagemDe(error) {
  return error instanceof ApiError ? error.message : 'Sem conexão com o servidor. Tente de novo.';
}

const empresa = (v) => [v.transportadora ?? 'Sem transportadora', v.doca].filter(Boolean).join(', ');

// Detalhe do veículo: o que vai ser carregado, com separação e coleta, e tudo o que já aconteceu. Também abre pela tela de docas.
export function VisaoDetalhe({ token, codigo, onVoltar, onErro, onResultado, onTitulo }) {
  const [dados, setDados] = useState(null);
  const [lotes, setLotes] = useState(null);
  const [lote, setLote] = useState(null);
  const [registro, setRegistro] = useState([]);
  const [termo, setTermo] = useState(null);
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

  if (termo) return <section className="col-conteudo"><TermoAvaria token={token} codigo={codigo} lote={termo} onVoltar={() => setTermo(null)} onErro={onErro} /></section>;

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
  return (
    <section className="col-conteudo" aria-label="Detalhe do agendamento">
      {travadas.length > 0 && <p className="col-alerta">{travadas.length === 1 ? `A etiqueta ${travadas[0].etiqueta} tem trava ativa.` : `${travadas.length} etiquetas têm trava ativa.`} O veículo só sai sem travas e com tudo carregado.</p>}
      <AvisoAvaria lotes={lotesComAvaria(dados.etiquetas)} onVer={setTermo} />
      <div className="col-carga"><Pares itens={[['Situação', STATUS_LABEL[dados.status] ?? dados.status], ['Doca', dados.doca ?? (['AGENDADO', 'NO_PATIO'].includes(dados.status) ? 'Definida na liberação' : 'Sem doca')], ['Veículo', dados.veiculo], dados.chegada && ['Chegou', quandoCurto(dados.chegada)], dados.iniciadoPor && ['Carregamento iniciado por', dados.iniciadoPor]]} /></div>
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
