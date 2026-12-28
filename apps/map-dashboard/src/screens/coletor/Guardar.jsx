// Armazenar e Transferir: bipa a etiqueta e o sistema diz a posição mais perto do mesmo lote.
// Basta confirmar a sugestão ou pedir outra. Bipar uma posição também vale. Em Armazenar, o lote inteiro aparece: quantas etiquetas e onde elas vão ficar.
import { useCallback, useEffect, useRef, useState } from 'react';
import { buscarColetor, consultarPosicao, enderecarLpn, resumoColetor, semPosicao, sugestaoParaEtiqueta, transferirLpn } from '../../api/coletor.js';
import { Folha } from '../../components/Dialogo.jsx';
import { pareceEtiqueta, recusaDaCarga } from '../../utils/carga.js';
import { inicioDoGrupo, lugarEmLinha, resumoDoPlano } from '../../utils/mapa.js';
import { sinal } from '../../utils/sinal.js';
import { useVoltar } from '../../utils/voltar.js';
import { Aguarde, Endereco, Feito, Leitura, Prateleira, Tela, Traco, contarCarga, mensagemDe, useGravar } from './Pecas.jsx';

const MAX_NA_FILA = 6;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// Por que esta posição, em uma linha.
function porQue(s, armazenar) {
  const livre = armazenar ? 'Posição livre' : 'A livre mais perto de onde ela está';
  if (!s.lote) return livre;
  const { outras, faltam } = s.lote;
  if (s.encostada) return 'Encostada nas outras do mesmo lote';
  if (s.pertoDoLote) return 'Na mesma quadra das outras do lote';
  if (s.mesmaRua) return 'Na mesma rua das outras do lote';
  if (outras > 0) return 'A livre mais perto do lote';
  return armazenar && faltam > 1 ? 'Primeira posição do lote' : livre;
}

// O lote inteiro: quantas etiquetas, quantas posições e entre quais elas ficam.
function PlanoDoLote({ sugestao }) {
  const { codigo, guardadas: ja, faltam, reservadas } = sugestao.lote;
  if (ja + faltam < 2) return null;
  const { quadras, semLugar } = resumoDoPlano([sugestao.lugar, ...reservadas], faltam);
  return (
    <section className="cl-cartao cl-plano">
      <div><b>Lote {codigo}</b><span className="cl-s">{ja} de {ja + faltam} guardadas</span></div>
      <p className="cl-m">{plural(faltam, 'etiqueta vai ocupar', 'etiquetas vão ocupar')} {plural(faltam - semLugar, 'posição', 'posições')}: {quadras.join(' e ')}</p>
      {semLugar > 0 && <p className="cl-atencao">Falta posição livre para {plural(semLugar, 'etiqueta', 'etiquetas')} deste lote.</p>}
    </section>
  );
}

const guardadas = (e) => (e.totalDoLote > 1 ? `, ${e.guardadas} de ${e.totalDoLote} guardadas` : '');

function Fila({ lista, onEscolher }) {
  if (lista === null) return <Aguarde />;
  if (lista.length === 0) return <p className="cl-cartao cl-vazio">Toda a carga conferida já tem posição.</p>;
  const [proxima, ...depois] = lista;
  return (
    <>
      <section className="cl-cartao cl-proxima"><button type="button" onClick={() => onEscolher(proxima.etiqueta)}>
        <span className="cl-s cl-pontas"><span>Próxima</span><span>{proxima.doca}</span></span><b>{proxima.etiqueta}</b><span className="cl-m">{proxima.lote ? `Lote ${proxima.lote}${guardadas(proxima)}` : 'Sem lote'}</span>
      </button></section>
      {depois.length > 0 && (
        <section><h2 className="cl-s cl-acima">Depois</h2>
          <ul className="cl-cartao cl-lista">{depois.slice(0, MAX_NA_FILA).map((e) => <li key={e.etiqueta}><button type="button" onClick={() => onEscolher(e.etiqueta)}><span><b>{e.etiqueta}</b><small>{e.lote ? `Lote ${e.lote}${guardadas(e)}` : 'Sem lote'}</small></span><small>{e.doca}</small></button></li>)}</ul>
          {depois.length > MAX_NA_FILA && <p className="cl-s cl-abaixo">E mais {depois.length - MAX_NA_FILA}.</p>}
        </section>
      )}
    </>
  );
}

function PosicaoComCarga({ aviso, carga, sugestao, onSugerida, onGuardar }) {
  const outras = aviso.jaTem.reduce((s, g) => s + g.etiquetas, 0);
  const lotes = aviso.jaTem.map((g) => (g.lote ? `Lote ${g.lote}` : 'Sem lote')).join(', ');
  const temOutra = sugestao && sugestao.endereco !== aviso.posicao;
  return (
    <Folha tom="aviso" titulo="Esta posição já tem carga" texto={aviso.posicao} onFechar={onSugerida}
      botoes={[{ rotulo: temOutra ? 'Usar a posição sugerida' : 'Escolher outra posição', principal: true, onClick: onSugerida }, { rotulo: 'Guardar aqui mesmo assim', onClick: onGuardar }]}>
      <div className="folha-col__par"><div><span>Já está lá</span><b>{lotes}</b><small>{plural(outras, 'etiqueta', 'etiquetas')}</small></div><div><span>A sua carga</span><b>{carga.lote ? `Lote ${carga.lote}` : 'Sem lote'}</b><small>1 etiqueta</small></div></div>
      {aviso.outroLote && <p className="cl-atencao">Guardar aqui mistura dois lotes.</p>}
      {temOutra && <p>Sugerida: {lugarEmLinha(sugestao.lugar)}</p>}
    </Folha>
  );
}

export function VisaoGuardar({ tipo, token, bloqueado, onErro, onTitulo, inicial }) {
  const armazenar = tipo === 'armazenar';
  const [lista, setLista] = useState(null);
  const [total, setTotal] = useState(0);
  const [preencher, setPreencher] = useState(null);
  const [carga, setCarga] = useState(null);
  const [sugestao, setSugestao] = useState(undefined);
  const [recusadas, setRecusadas] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [feito, setFeito] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const gravar = useGravar();
  const pedido = useRef(0);

  const carregar = useCallback(() => {
    if (!armazenar) return;
    semPosicao(token).then(setLista).catch(() => setLista((l) => l ?? []));
    resumoColetor(token).then((r) => setTotal(r.semPosicao)).catch(() => {});
  }, [armazenar, token]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const titulo = armazenar ? 'Armazenar' : 'Transferir';
    if (carga) onTitulo(titulo, [carga.lpn, carga.lote && `lote ${carga.lote}`].filter(Boolean).join(', '), { texto: contarCarga(carga) });
    else onTitulo(titulo, armazenar ? 'Carga sem posição' : 'Mudar a carga de lugar', armazenar && total > 0 ? { texto: `${total} para guardar` } : null);
  }, [armazenar, carga, total, onTitulo]);

  const pedirSugestao = useCallback((lpn, fora) => {
    const meu = pedido.current + 1;
    pedido.current = meu;
    setSugestao(undefined);
    sugestaoParaEtiqueta(token, lpn, fora).then((s) => pedido.current === meu && setSugestao(s)).catch(() => pedido.current === meu && setSugestao(null));
  }, [token]);
  const sair = useCallback(() => { pedido.current += 1; setCarga(null); setAviso(null); setRecusadas([]); }, []);
  useVoltar(Boolean(carga), sair);

  const negar = (texto) => { sinal(false); onErro(texto); };

  async function lerEtiqueta(valor) {
    const r = await buscarColetor(token, valor);
    if (r.tipo !== 'LPN') { negar(r.itens.length > 0 ? 'Isto é uma posição. Bipe a etiqueta da carga.' : `Etiqueta ${valor} não existe no sistema.`); return; }
    const [achada] = r.itens;
    const motivo = recusaDaCarga(armazenar ? 'ARMAZENAR' : 'TRANSFERIR', achada);
    if (motivo) { negar(motivo); return; }
    sinal(true);
    setFeito(null); setCarga(achada); setRecusadas([]);
    pedirSugestao(achada.lpn, []);
    window.scrollTo(0, 0);
  }
  async function guardar(destino, confirmado, semBipe = false) {
    const r = await gravar([carga.lpn, destino, confirmado, semBipe], (chave) => (armazenar
      ? enderecarLpn(token, { lpn: carga.lpn, destino, semBipe }, chave, confirmado)
      : transferirLpn(token, { lpn: carga.lpn, origem: carga.endereco, destino, semBipe }, chave, confirmado))); // A origem é a que o sistema mostrou: se alguém moveu a carga antes, o servidor nega.
    if (r.resultado === 'ALLOW') {
      sinal(true);
      const { itens: [depois] } = await buscarColetor(token, carga.lpn).catch(() => ({ itens: [] }));
      setFeito({ lpn: carga.lpn, carga: contarCarga(carga), de: carga.lugar ?? carga.endereco, para: depois?.lugar ?? destino });
      sair(); carregar();
      window.scrollTo(0, 0);
      return;
    }
    if (r.resultado === 'CONFIRMAR') {
      sinal(false);
      setAviso({ ...r, posicao: destino, semBipe });
      // Alguém guardou antes na posição sugerida: o sistema já procura outra.
      if (destino === sugestao?.endereco || destino === sugestao?.lugar) pedirSugestao(carga.lpn, recusadas);
      return;
    }
    if (r.campo !== 'destino') sair();
    negar(r.mensagem);
  }
  async function lerPosicao(valor) {
    if (pareceEtiqueta(valor)) { negar('Isto é uma etiqueta. Bipe a posição.'); return; }
    const p = await consultarPosicao(token, valor);
    if (!p.existe) { negar(`Posição ${valor} não existe.`); return; }
    if (armazenar && p.tipo !== 'RACK') { negar('Esta posição não é de armazenagem.'); return; }
    if (p.codigoCurto === carga.endereco) { negar(`A carga já está em ${carga.endereco}. Bipe outra posição.`); return; }
    await guardar(p.codigoCurto);
  }
  const aoLer = async (valor) => { try { await (carga ? lerPosicao(valor) : lerEtiqueta(valor)); } catch (error) { negar(mensagemDe(error)); } };
  const abriu = useRef(false);
  useEffect(() => { if (inicial && !abriu.current) { abriu.current = true; aoLer(inicial); } }, [inicial]);

  async function confirmarSugestao() {
    if (confirmando) return;
    setConfirmando(true);
    try { await guardar(sugestao.endereco, undefined, true); } catch (error) { negar(mensagemDe(error)); } finally { setConfirmando(false); }
  }

  const parado = bloqueado || Boolean(aviso);
  if (!carga) {
    return (
      <Tela key="etiqueta" nome={armazenar ? 'Armazenar' : 'Transferir'} duas={armazenar} rodape={<Leitura rotulo={feito && !armazenar ? 'Bipe a próxima' : 'Bipe a etiqueta'} bloqueado={parado} aoLer={aoLer} preencher={preencher} />}>
        {armazenar && <><div className="cl-inteira"><Feito>{feito && `${feito.lpn} guardada em ${lugarEmLinha(feito.para)}`}</Feito></div><Fila lista={lista} onEscolher={(valor) => setPreencher({ valor })} /></>}
        {!armazenar && !feito && <p className="cl-m cl-guia">Bipe a carga que vai mudar de lugar. O sistema diz para onde levar, perto do mesmo lote.</p>}
        {!armazenar && feito && (
          <>
            <Feito>Carga transferida</Feito>
            <section className="cl-cartao cl-depara"><div><span className="cl-s">Estava em</span><b>{lugarEmLinha(feito.de)}</b></div><Traco nome="desce" /><div><span className="cl-s">Agora está em</span><b>{lugarEmLinha(feito.para)}</b></div></section>
            <p className="cl-s">{feito.lpn}, {feito.carga}. Para mudar outra carga, bipe a próxima etiqueta.</p>
          </>
        )}
      </Tela>
    );
  }
  const outra = () => { const fora = [...recusadas, sugestao.endereco]; setRecusadas(fora); pedirSugestao(carga.lpn, fora); };
  return (
    <Tela key="posicao" nome="Onde guardar" duas rodape={(
      <>
        <Leitura rotulo={sugestao === null ? 'Bipe a posição' : 'Ou bipe outra posição'} bloqueado={parado} aoLer={aoLer} />
        {sugestao !== null && <div className="cl-dois"><button type="button" className="cl-botao cl-botao--claro" disabled={!sugestao || confirmando} onClick={outra}>Sugerir outra</button><button type="button" className="cl-botao" disabled={!sugestao || confirmando || parado} onClick={confirmarSugestao}>{confirmando ? 'Gravando…' : 'Confirmar'}</button></div>}
      </>
    )}>
      <div className="cl-coluna">
        {!armazenar && <p className="cl-saide"><span className="cl-s">Sai de</span> <b>{lugarEmLinha(carga.lugar ?? carga.endereco)}</b></p>}
        {sugestao === undefined && <Aguarde>Procurando a posição mais perto do lote…</Aguarde>}
        {sugestao === null && <p className="cl-cartao cl-vazio">{recusadas.length > 0 ? 'Não há outra posição livre para esta carga.' : 'Não há posição livre para esta carga.'} Se você conhece uma, bipe a posição.</p>}
        {sugestao && <Endereco acima={armazenar ? null : 'Leve para'} lugar={sugestao.lugar} codigo={sugestao.endereco} nota={porQue(sugestao, armazenar)} />}
        {armazenar && sugestao?.lote && <PlanoDoLote sugestao={sugestao} />}
      </div>
      {sugestao && <Prateleira token={token} codigo={sugestao.endereco} lote={carga.lote} reservadas={armazenar ? sugestao.lote?.reservadas : undefined} desde={armazenar ? inicioDoGrupo(sugestao.lugar, sugestao.lote?.reservadas ?? []) : undefined} />}
      {aviso && <PosicaoComCarga aviso={aviso} carga={carga} sugestao={sugestao} onSugerida={() => setAviso(null)}
        onGuardar={() => { const { posicao, etiquetas, semBipe } = aviso; setAviso(null); guardar(posicao, etiquetas, semBipe).catch((error) => negar(mensagemDe(error))); }} />}
    </Tela>
  );
}
