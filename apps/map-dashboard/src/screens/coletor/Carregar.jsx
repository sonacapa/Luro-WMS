// Carregar: veículos no terminal, iniciar e bipar cada etiqueta. O caminhão enche na tela, uma cor por lote, até a quantidade agendada.
import { useCallback, useEffect, useRef, useState } from 'react';
import { coletarEtiqueta, detalharAgendamento, iniciarCarregamento, veiculosNoTerminal } from '../../api/coletor.js';
import { nomeDaDoca } from '../../utils/docas.js';
import { lugarEmLinha } from '../../utils/mapa.js';
import { sinal } from '../../utils/sinal.js';
import { useVoltar } from '../../utils/voltar.js';
import { AvisoAvaria, TermoAvaria, lotesComAvaria } from '../agendamentos/TermoAvaria.jsx';
import { CartaoVeiculo } from './CartaoVeiculo.jsx';
import { Aguarde, Feito, Leitura, Tela, Traco, mensagemDe } from './Pecas.jsx';
import { OutroVeiculo } from './Separar.jsx';
import { vagasDoCaminhao, resumoPorLote } from './caminhao.js';

const TOM_VEICULO = { NO_PATIO: 'aviso', EM_DOCA: 'andamento', CARREGANDO: 'andamento', CONFERIDO: 'ok', RETIDO_BLOQUEIO: 'erro' };
const SELO_VEICULO = { NO_PATIO: 'Esperando liberação', EM_DOCA: 'Liberado', CARREGANDO: 'Carregando', CONFERIDO: 'Conferido', RETIDO_BLOQUEIO: 'Retido' };
const empresa = (v) => [v.transportadora ?? 'Sem transportadora', v.doca].filter(Boolean).join(', ');
const MAX_LOTES = 5;
const contar = (n) => `${n} ${n === 1 ? 'etiqueta' : 'etiquetas'}`;

function Caminhao({ etiquetas, ultima }) {
  const { vagas, porVaga } = vagasDoCaminhao(etiquetas, ultima);
  const dentro = etiquetas.filter((e) => e.coletada).length;
  return (
    <div className="cl-cam__desenho" role="img" aria-label={`Caminhão com ${dentro} de ${contar(etiquetas.length)} dentro`}>
      <div className="cl-cam__cabine"><i /></div>
      <div className="cl-cam__bau" data-cheio={vagas.length > 24 ? '' : undefined}>{vagas.map((v, i) => <i key={i} className={v.agora ? 'cl-cam--agora' : v.cor === null ? '' : `cl-cam--${v.cor}`} />)}</div>
      <p className="cl-s">Porta</p>
      {porVaga > 1 && <p className="cl-s">Cada quadro vale {porVaga} etiquetas</p>}
    </div>
  );
}

function Faltam({ faltam }) {
  return (
    <Tela nome="O que falta carregar">
      <ul className="cl-cartao cl-lista">{faltam.map((e) => <li key={e.etiqueta}><span><b>{e.etiqueta}</b><small>{e.lote ? `Lote ${e.lote}` : 'Sem lote'}</small></span>{e.travada ? <span className="selo selo--erro">Com trava</span> : <small className={e.separada ? '' : 'cl-atencao'}>{e.separada ? 'Na separação' : e.lugar ? lugarEmLinha(e.lugar) : 'Sem posição'}</small>}</li>)}</ul>
    </Tela>
  );
}

export function VisaoCarregar({ token, bloqueado, onErro, onTitulo }) {
  const [veiculos, setVeiculos] = useState(null);
  const [escolhido, setEscolhido] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [ultima, setUltima] = useState(null);
  const [termo, setTermo] = useState(null);
  const [vendoFalta, setVendoFalta] = useState(false);
  const [outro, setOutro] = useState(null);
  const atual = useRef(null); // Veículo aberto agora: resposta que chega depois de sair dele é ignorada.

  const negar = (texto) => { sinal(false); onErro(texto); };
  const carregarVeiculos = useCallback(async () => {
    try { setVeiculos(await veiculosNoTerminal(token)); } catch (error) { setVeiculos([]); onErro(mensagemDe(error)); }
  }, [token]);
  async function carregarDetalhe(codigo) {
    const d = await detalharAgendamento(token, codigo);
    if (atual.current === codigo) setDetalhe(d);
  }
  useEffect(() => { carregarVeiculos(); return () => { atual.current = null; }; }, [carregarVeiculos]);
  useEffect(() => {
    if (escolhido && detalhe) onTitulo(vendoFalta ? 'Falta carregar' : `Carregar ${detalhe.placa}`, [nomeDaDoca(detalhe.doca, detalhe.status), detalhe.transportadora].filter(Boolean).join(', '), { feito: detalhe.resumo.coletadas, total: detalhe.resumo.total });
    else if (!escolhido) onTitulo('Carregar', 'Veículos no terminal');
  }, [escolhido, detalhe, vendoFalta, onTitulo]);

  function voltar() {
    atual.current = null;
    setEscolhido(null); setDetalhe(null); setUltima(null); setVendoFalta(false);
    carregarVeiculos();
  }
  useVoltar(Boolean(escolhido), voltar);
  useVoltar(vendoFalta, () => setVendoFalta(false), 2);

  async function selecionar(codigo) {
    atual.current = codigo;
    setEscolhido(codigo);
    window.scrollTo(0, 0);
    try { await carregarDetalhe(codigo); } catch (error) { voltar(); onErro(mensagemDe(error)); }
  }
  async function iniciar() {
    try {
      const r = await iniciarCarregamento(token, escolhido);
      if (r.resultado !== 'ALLOW') negar(r.mensagem);
      await carregarDetalhe(escolhido);
    } catch (error) { onErro(mensagemDe(error)); }
  }
  async function bipar(lpn) {
    const codigo = escolhido;
    try {
      const r = await coletarEtiqueta(token, { agendamento: codigo, lpn });
      if (atual.current !== codigo) return;
      if (r.resultado === 'ALLOW') { sinal(true); setUltima(lpn); } else if (r.motivo === 'LPN_FORA_DO_AGENDAMENTO') { sinal(false); setOutro({ etiqueta: lpn, saida: r.saida }); } else negar(r.mensagem);
      await carregarDetalhe(codigo);
    } catch (error) { if (atual.current === codigo) negar(mensagemDe(error)); }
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
  if (!detalhe) return <Tela nome="Carregar"><Aguarde /></Tela>;
  if (termo) return <section className="col-conteudo"><TermoAvaria token={token} codigo={escolhido} lote={termo} onVoltar={() => setTermo(null)} onErro={onErro} /></section>;
  const avisos = <AvisoAvaria lotes={lotesComAvaria(detalhe.etiquetas)} onVer={setTermo} />;
  const { total, coletadas, separadas } = detalhe.resumo;
  const pronto = ['CONFERIDO', 'FINALIZADO'].includes(detalhe.status);
  if (!pronto && detalhe.status !== 'CARREGANDO') {
    return (
      <Tela nome="Iniciar carregamento" rodape={<button type="button" className="cl-botao" onClick={iniciar}>Iniciar carregamento</button>}>
        <section className="cl-cartao cl-placa"><div><span className="cl-s">Confira a placa</span><b>{detalhe.placa}</b></div>{detalhe.doca && <div><span className="cl-s">Doca</span><b>{detalhe.doca.replace(/^DOCA[-_ ]*0*/i, '') || detalhe.doca}</b></div>}</section>
        <p className="cl-m">{contar(total)} para carregar. {separadas === total ? 'Todas já estão na área de separação.' : `${separadas} na área de separação, faltam separar ${total - separadas}.`}</p>
        {avisos}
      </Tela>
    );
  }
  const faltam = detalhe.etiquetas.filter((e) => !e.coletada);
  if (vendoFalta && faltam.length > 0) return <Faltam faltam={faltam} />;
  const lotes = resumoPorLote(detalhe.etiquetas);
  const naoSeparadas = faltam.filter((e) => !e.separada).length;
  return (
    <Tela nome={pronto ? 'Carregamento completo' : 'Coleta de etiquetas'} rodape={pronto
      ? <button type="button" className="cl-botao" onClick={voltar}>Escolher outro veículo</button>
      : <><Feito>{ultima && `${ultima} entrou`}</Feito><Leitura rotulo="Bipe o que entra" bloqueado={bloqueado || Boolean(outro)} aoLer={bipar} /></>}>
      {pronto && <Feito>Carregamento completo. A coordenação já pode expedir</Feito>}
      <div className="cl-cam">
        <Caminhao etiquetas={detalhe.etiquetas} ultima={pronto ? null : ultima} />
        <div className="cl-coluna">
          <div className="cl-cam__conta"><b>{coletadas}</b><span className="cl-m">de {total} dentro</span></div>
          <ul className="cl-cam__lotes">{lotes.slice(0, MAX_LOTES).map((l) => <li key={l.lote}><b><i className={`cl-cam--${l.cor}`} />{l.lote === 'SEM LOTE' ? 'Sem lote' : `Lote ${l.lote}`}</b><small>{l.dentro === l.total ? `Completo, ${l.total} de ${l.total}` : `${l.dentro} de ${l.total}, ${l.total - l.dentro === 1 ? 'falta 1' : `faltam ${l.total - l.dentro}`}`}</small></li>)}</ul>
          {lotes.length > MAX_LOTES && <p className="cl-s">E mais {lotes.length - MAX_LOTES} lotes.</p>}
        </div>
      </div>
      {faltam.length > 0 && <button type="button" className="cl-cartao cl-acao" onClick={() => { setVendoFalta(true); window.scrollTo(0, 0); }}><span><b>{faltam.length === 1 ? 'Falta 1' : `Faltam ${faltam.length}`}</b><small>{naoSeparadas > 0 ? `${faltam.length > naoSeparadas ? `${faltam.length - naoSeparadas} na separação, ` : ''}${naoSeparadas} ainda na prateleira` : 'Todas na área de separação'}</small></span><Traco nome="seta" /></button>}
      {avisos}
      {outro && <OutroVeiculo etiqueta={outro.etiqueta} saida={outro.saida} placa={detalhe.placa} onFechar={() => setOutro(null)} />}
    </Tela>
  );
}
