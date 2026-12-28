// Separar: escolhe o veículo e segue o caminho, um endereço por vez. Etiqueta de outro veículo é recusada na hora.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { buscarColetor, listaDeSeparacao, registrarNaoAchei, separarEtiqueta, sugestoesSeparacao } from '../../api/coletor.js';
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
const AREA = 'HEAP'; // Tudo o que é separado vai para cá.
const onde = (e) => e.lugar ?? e.endereco;

function NaoAchei({ etiqueta, onFechar, onAnotar, onAvaria, onDepois }) {
  const opcoes = [['vazia', 'A posição está vazia', () => onAnotar('POSICAO_VAZIA')], ['caixa', 'Tem outra carga no lugar', () => onAnotar('OUTRA_CARGA')], ['avaria', 'Está com avaria', onAvaria], ['fim', 'Deixar para o fim', onDepois]];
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
  const [area, setArea] = useState(null);
  const [aberto, setAberto] = useState(null); // Guarda o veículo inteiro: quando a última etiqueta sai, ele some da lista.
  const [adiadas, setAdiadas] = useState([]);
  const [naMao, setNaMao] = useState(null); // Etiqueta bipada, a caminho da área de separação.
  const [gravando, setGravando] = useState(false);
  const [termo, setTermo] = useState(null);
  const [folha, setFolha] = useState(null);
  const [feito, setFeito] = useState('');
  const gravar = useGravar();
  const carregar = useCallback(() => listaDeSeparacao(token).then(setItens).catch(() => setItens((atual) => atual ?? [])), [token]);
  useEffect(() => { carregar(); sugestoesSeparacao(token).then((r) => setArea(r.enderecos.includes(AREA) ? AREA : r.enderecos[0] ?? null)).catch(() => {}); }, [carregar, token]);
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
    setFeito(`${etiqueta} separada na ${destino}`);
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
    if (!area) { negar('A área de separação (HEAP) não está no layout. Avise a coordenação.'); return; }
    sinal(true);
    setNaMao({ etiqueta: valor, carga: contarCarga(carga) });
    window.scrollTo(0, 0);
  }
  async function confirmarHeap() {
    if (gravando) return;
    setGravando(true);
    try { await separar(naMao.etiqueta, area); } catch (error) { negar(mensagemDe(error)); } finally { setGravando(false); }
  }
  const aoLer = async (valor) => { setFeito(''); try { await lerEtiqueta(valor); } catch (error) { negar(mensagemDe(error)); } };

  if (!veiculo) return <EscolherVeiculo veiculos={itens === null ? null : veiculos} onEscolher={(codigo) => setAberto(veiculos.find((v) => v.agendamento === codigo))} />;
  if (termo) return <section className="col-conteudo"><TermoAvaria token={token} codigo={veiculo.agendamento} lote={termo} onVoltar={() => setTermo(null)} onErro={onErro} /></section>;
  const avisos = <AvisoAvaria lotes={veiculo.lotesAvariados} onVer={setTermo} />;
  if (veiculo.etiquetas.length === 0) return <Tela nome="Separação completa" rodape={<button type="button" className="cl-botao" onClick={() => setAberto(null)}>Escolher outro carregamento</button>}><Feito>Tudo separado para {veiculo.placa}</Feito>{avisos}</Tela>;
  const parado = bloqueado || Boolean(folha);
  if (naMao) {
    return (
      <Tela nome="Levar para a separação" rodape={<button type="button" className="cl-botao" disabled={gravando || parado} onClick={confirmarHeap}>{gravando ? 'Gravando…' : 'Confirmar'}</button>}>
        <div className="cl-endereco"><p className="cl-s">Leve para</p><div><h2>{area}</h2><strong>Área de separação</strong></div><p className="cl-s">Confirme quando a carga estiver lá.</p></div>
        <Etiqueta codigo={naMao.etiqueta} carga={naMao.carga} />
      </Tela>
    );
  }
  const livres = livresDe(veiculo);
  const travadas = veiculo.etiquetas.length - livres.length;
  const caminho = [...livres.filter((e) => !adiadas.includes(e.etiqueta)), ...livres.filter((e) => adiadas.includes(e.etiqueta))];
  const [proxima, ...depois] = caminho;
  const adiar = () => { setAdiadas((a) => [...a.filter((e) => e !== proxima.etiqueta), proxima.etiqueta]); setFolha(null); window.scrollTo(0, 0); };
  async function anotar(motivo) {
    try { const r = await registrarNaoAchei(token, proxima.etiqueta, motivo); if (r.resultado !== 'ALLOW') { setFolha(null); negar(r.mensagem); return; } setFeito('Anotado. Siga para a próxima'); adiar(); } catch (error) { setFolha(null); negar(mensagemDe(error)); }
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
      {folha?.tipo === 'nao-achei' && proxima && <NaoAchei etiqueta={proxima} onFechar={() => setFolha(null)} onAnotar={anotar} onDepois={adiar} onAvaria={() => onAvaria(proxima.etiqueta)} />}
      {folha?.tipo === 'outro' && <OutroVeiculo etiqueta={folha.etiqueta} saida={folha.saida} placa={veiculo.placa} onFechar={() => setFolha(null)} />}
    </Tela>
  );
}
