// Separar: escolhe o veículo e segue o caminho, um endereço por vez. Etiqueta de outro veículo é recusada na hora.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { avisarNaoAchei, buscarColetor, consultarPosicao, listaDeSeparacao, separarEtiqueta, sugestoesSeparacao } from '../../api/coletor.js';
import { Folha, confirmar } from '../../components/Dialogo.jsx';
import { recusaDaCarga } from '../../utils/carga.js';
import { lugarEmLinha } from '../../utils/mapa.js';
import { quandoCurto } from '../../utils/quando.js';
import { sinal } from '../../utils/sinal.js';
import { useVoltar } from '../../utils/voltar.js';
import { AvisoAvaria, TermoAvaria } from '../agendamentos/TermoAvaria.jsx';
import { EscolherVeiculo, agruparPorVeiculo, livresDe } from './ListaSeparar.jsx';
import { Endereco, Etiqueta, Feito, Leitura, Prateleira, Tela, Traco, contarCarga, mensagemDe, useGravar } from './Pecas.jsx';

const MAX_DEPOIS = 4;
const onde = (e) => e.lugar ?? e.endereco;

function NaoAchei({ etiqueta, onFechar, onAvisar, onAvaria, onDepois }) {
  const opcoes = [['vazia', 'A posição está vazia', () => onAvisar('POSICAO_VAZIA')], ['caixa', 'Tem outra carga no lugar', () => onAvisar('OUTRA_CARGA')], ['avaria', 'Está com avaria', onAvaria], ['fim', 'Deixar para o fim', onDepois]];
  return (
    <Folha titulo="O que aconteceu?" texto={`${etiqueta.etiqueta}, ${lugarEmLinha(onde(etiqueta))}`} onFechar={onFechar} botoes={[{ rotulo: 'Achei, voltar', onClick: onFechar }]}>
      <ul className="folha-col__opcoes">{opcoes.map(([icone, nome, f]) => <li key={nome}><button type="button" onClick={f}><Traco nome={icone} /><span>{nome}</span><Traco nome="seta" /></button></li>)}</ul>
    </Folha>
  );
}

export function OutroVeiculo({ etiqueta, saida, placa, onFechar }) {
  return (
    <Folha tom="erro" titulo={saida ? 'Carga de outro veículo' : 'Carga sem veículo'} texto={`${etiqueta} não entrou aqui`} onFechar={onFechar} botoes={[{ rotulo: 'Entendi', principal: true, onClick: onFechar }]}>
      {saida
        ? <div className="folha-col__par"><div><span>Ela é do</span><b>{saida.placa}</b><small>{saida.doca ?? 'Sem doca ainda'}</small></div><div><span>Aqui é</span><b>{placa}</b></div></div>
        : <p>Ela não está em nenhum carregamento. Deixe de lado e avise a coordenação.</p>}
    </Folha>
  );
}

export function VisaoSeparar({ token, bloqueado, onErro, onTitulo, onAvaria }) {
  const [itens, setItens] = useState(null);
  const [areas, setAreas] = useState([]);
  const [aberto, setAberto] = useState(null); // Guarda o veículo inteiro: quando a última etiqueta sai, ele some da lista.
  const [adiadas, setAdiadas] = useState([]);
  const [naMao, setNaMao] = useState(null); // Etiqueta bipada que espera a área, quando há mais de uma.
  const [termo, setTermo] = useState(null);
  const [folha, setFolha] = useState(null);
  const [feito, setFeito] = useState('');
  const gravar = useGravar();
  const carregar = useCallback(() => listaDeSeparacao(token).then(setItens).catch(() => setItens((atual) => atual ?? [])), [token]);
  useEffect(() => { carregar(); sugestoesSeparacao(token).then((r) => setAreas(r.enderecos)).catch(() => {}); }, [carregar, token]);
  const veiculos = useMemo(() => agruparPorVeiculo(itens ?? []), [itens]);
  const naLista = veiculos.find((v) => v.agendamento === aberto?.agendamento);
  const veiculo = aberto && (naLista ?? { ...aberto, etiquetas: [], separadas: aberto.total });
  useVoltar(Boolean(aberto), () => { setAberto(null); setFeito(''); setAdiadas([]); }, 0.5);
  useVoltar(Boolean(naMao), () => setNaMao(null), 1);
  const separadas = veiculo?.separadas;
  useEffect(() => {
    if (aberto) onTitulo(`Separar ${aberto.placa}`, `Sai ${quandoCurto(aberto.agendadoPara).toLowerCase()}`, { feito: separadas, total: aberto.total });
    else onTitulo('Separar', 'Escolha o carregamento');
  }, [aberto, separadas, onTitulo]);
  useEffect(() => { window.scrollTo(0, 0); }, [aberto]);

  const negar = (texto) => { sinal(false); onErro(texto); };
  async function separar(etiqueta, destino, confirmado) {
    const r = await gravar([etiqueta, destino, confirmado], (chave) => separarEtiqueta(token, { lpn: etiqueta, destino }, chave, confirmado));
    if (r.resultado === 'CONFIRMAR') {
      sinal(false);
      if (await confirmar(r.mensagem, 'Esta posição já tem carga', 'Deixar aqui')) await separar(etiqueta, destino, r.etiquetas);
      return;
    }
    if (r.resultado !== 'ALLOW') { if (r.campo !== 'destino') setNaMao(null); negar(r.mensagem); return; }
    sinal(true);
    setNaMao(null);
    setFeito(`${etiqueta} separada. Leve para a área de separação`);
    await carregar();
    window.scrollTo(0, 0);
  }
  async function lerEtiqueta(valor) {
    const r = await buscarColetor(token, valor);
    if (r.tipo !== 'LPN') { negar(r.itens.length > 0 ? 'Isto é uma posição. Bipe a etiqueta da carga.' : `Etiqueta ${valor} não existe no sistema.`); return; }
    const [carga] = r.itens;
    if (carga.saida?.agendamento !== veiculo.agendamento) { sinal(false); setFolha({ tipo: 'outro', etiqueta: valor, saida: carga.saida }); return; }
    const motivo = recusaDaCarga('SEPARAR', carga);
    if (motivo) { negar(motivo); return; }
    if (areas.length === 1) await separar(valor, areas[0]); else { sinal(true); setNaMao(valor); }
  }
  async function lerArea(valor) {
    const p = await consultarPosicao(token, valor);
    if (!p.existe || p.tipo !== 'SEPARACAO') { negar(p.existe ? 'Esta posição não é da área de separação.' : `Posição ${valor} não existe.`); return; }
    await separar(naMao, valor);
  }
  const aoLer = async (valor) => { setFeito(''); try { await (naMao ? lerArea(valor) : lerEtiqueta(valor)); } catch (error) { negar(mensagemDe(error)); } };

  if (!veiculo) return <EscolherVeiculo veiculos={itens === null ? null : veiculos} onEscolher={(codigo) => setAberto(veiculos.find((v) => v.agendamento === codigo))} />;
  if (termo) return <section className="col-conteudo"><TermoAvaria token={token} codigo={veiculo.agendamento} lote={termo} onVoltar={() => setTermo(null)} onErro={onErro} /></section>;
  const avisos = <AvisoAvaria lotes={veiculo.lotesAvariados} onVer={setTermo} />;
  if (veiculo.etiquetas.length === 0) return <Tela nome="Separação completa" rodape={<button type="button" className="cl-botao" onClick={() => setAberto(null)}>Escolher outro carregamento</button>}><Feito>Tudo separado para {veiculo.placa}</Feito>{avisos}</Tela>;
  const parado = bloqueado || Boolean(folha);
  if (naMao) {
    return (
      <Tela nome="Área de separação" rodape={<Leitura key="area" rotulo="Bipe a área" bloqueado={parado} aoLer={aoLer} />}>
        <div className="cl-endereco"><p className="cl-s">{naMao}</p><div><h2>Leve para a separação</h2></div><p className="cl-s">Bipe a área onde deixar, ou toque nela.</p></div>
        <ul className="cl-cartao cl-lista">{areas.map((a) => <li key={a}><button type="button" onClick={() => aoLer(a)}><b>{a}</b><Traco nome="seta" /></button></li>)}</ul>
      </Tela>
    );
  }
  const livres = livresDe(veiculo);
  const travadas = veiculo.etiquetas.length - livres.length;
  const caminho = [...livres.filter((e) => !adiadas.includes(e.etiqueta)), ...livres.filter((e) => adiadas.includes(e.etiqueta))];
  const [proxima, ...depois] = caminho;
  const adiar = () => { setAdiadas((a) => [...a.filter((e) => e !== proxima.etiqueta), proxima.etiqueta]); setFolha(null); window.scrollTo(0, 0); };
  async function avisar(motivo) {
    try { const r = await avisarNaoAchei(token, proxima.etiqueta, motivo); if (r.resultado !== 'ALLOW') { setFolha(null); negar(r.mensagem); return; } setFeito('A coordenação foi avisada. Siga para a próxima'); adiar(); } catch (error) { setFolha(null); negar(mensagemDe(error)); }
  }
  return (
    <Tela nome="Próximo endereço" duas rodape={<Leitura key="etiqueta" rotulo="Bipe a etiqueta" bloqueado={parado} aoLer={aoLer}>{proxima && <button type="button" className="cl-botao cl-botao--texto" onClick={() => setFolha({ tipo: 'nao-achei' })}>Não achei</button>}</Leitura>}>
      <div className="cl-coluna">
        <Feito>{feito}</Feito>
        {proxima && <Endereco lugar={onde(proxima)} codigo={proxima.endereco} nota={adiadas.includes(proxima.etiqueta) ? 'Ficou para o fim' : null} />}
        {proxima && <Etiqueta codigo={proxima.etiqueta} carga={contarCarga(proxima)} />}
      </div>
      {proxima && <Prateleira token={token} codigo={onde(proxima)} />}
      <div className="cl-coluna">
        {travadas > 0 && <p className="cl-atencao">{travadas === 1 ? '1 etiqueta deste veículo tem trava e não pode sair.' : `${travadas} etiquetas deste veículo têm trava e não podem sair.`} Avise a coordenação.</p>}
        {avisos}
        {depois.length > 0 && <section><h2 className="cl-s cl-acima">Depois</h2><ul className="cl-linhas">{depois.slice(0, MAX_DEPOIS).map((e) => <li key={e.etiqueta}><b>{lugarEmLinha(onde(e))}</b><small>{contarCarga(e)}</small></li>)}</ul>{depois.length > MAX_DEPOIS && <p className="cl-s cl-abaixo">E mais {depois.length - MAX_DEPOIS}.</p>}</section>}
      </div>
      {folha?.tipo === 'nao-achei' && proxima && <NaoAchei etiqueta={proxima} onFechar={() => setFolha(null)} onAvisar={avisar} onDepois={adiar} onAvaria={() => onAvaria(proxima.etiqueta)} />}
      {folha?.tipo === 'outro' && <OutroVeiculo etiqueta={folha.etiqueta} saida={folha.saida} placa={veiculo.placa} onFechar={() => setFolha(null)} />}
    </Tela>
  );
}
