// Armazenar, Transferir e Separar: o mesmo fluxo guiado, com os passos de cada operação.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buscarColetor, consultarPosicao, enderecarLpn, listaDeSeparacao, listarQuadras, resumoColetor, semPosicao, separarEtiqueta, sugestaoParaEtiqueta, sugestoesPosicao, sugestoesSeparacao, transferirLpn,
} from '../../api/coletor.js';
import { pareceEtiqueta, recusaDaCarga } from '../../utils/carga.js';
import { Destaque, Progresso } from '../../components/Pecas.jsx';
import { lugarEmPalavras } from '../../utils/mapa.js';
import { quandoCurto } from '../../utils/quando.js';
import { CartaoCarga } from './CartaoCarga.jsx';
import { FluxoBipagem } from './FluxoBipagem.jsx';
import { useVoltar } from '../../utils/voltar.js';
import { AvisoAvaria, TermoAvaria } from '../agendamentos/TermoAvaria.jsx';
import { DepoisDesta, EscolherVeiculo, ProximoEndereco, agruparPorVeiculo } from './ListaSeparar.jsx';

const Cartao = ({ dados }) => <CartaoCarga carga={dados.carga} />;

const passoEtiqueta = (token, operacao, ajuda, recusar = () => null) => ({
  chave: 'lpn', curto: 'Etiqueta', rotulo: 'Bipe a etiqueta da carga', ajuda,
  conferir: async (valor) => {
    const r = await buscarColetor(token, valor);
    if (r.tipo !== 'LPN') return { motivo: r.itens.length > 0 ? 'Isto é uma posição. Bipe a etiqueta da carga.' : `Etiqueta ${valor} não existe no sistema.` };
    const [carga] = r.itens;
    const motivo = recusaDaCarga(operacao, carga) ?? recusar(carga);
    return motivo ? { motivo } : { dados: { carga } };
  },
});

// Confere se a leitura é uma posição, e dos tipos aceitos. `atual` é onde a carga já está.
async function conferirPosicao(token, valor, { tipos, recusa, atual }) {
  if (pareceEtiqueta(valor)) return { motivo: 'Isto é uma etiqueta. Bipe a posição.' };
  const p = await consultarPosicao(token, valor);
  if (!p.existe) return { motivo: `Posição ${valor} não existe.` };
  if (tipos && !tipos.includes(p.tipo)) return { motivo: recusa };
  if (atual && p.codigoCurto === atual) return { motivo: `A carga já está em ${atual}. Bipe outra posição.` };
  return {};
}

function Botoes({ enderecos, onEscolher }) {
  return (
    <div className="col-chips">
      {enderecos.map((e) => <button key={e} type="button" className="col-chip" onClick={() => onEscolher(e)}>{e}</button>)}
    </div>
  );
}

// Posições livres, a partir da quadra escolhida.
function PosicoesLivres({ token, onEscolher }) {
  const [quadras, setQuadras] = useState([]);
  const [quadra, setQuadra] = useState(null);
  const [enderecos, setEnderecos] = useState(null);
  useEffect(() => { listarQuadras(token).then(setQuadras).catch(() => setQuadras([])); }, [token]);
  useEffect(() => {
    if (!quadra) return undefined;
    let ativo = true;
    setEnderecos(null);
    sugestoesPosicao(token, quadra).then((r) => ativo && setEnderecos(r.enderecos)).catch(() => ativo && setEnderecos([]));
    return () => { ativo = false; };
  }, [token, quadra]);
  return (
    <details className="col-sugestoes">
      <summary>Escolher outra posição livre</summary>
      <p className="col-ajuda">Escolha a quadra:</p>
      <div className="col-chips">
        {quadras.map((q) => (
          <button key={q.quadra} type="button" className={`col-chip${quadra === q.quadra ? ' col-chip--ativa' : ''}`} aria-pressed={quadra === q.quadra} disabled={q.livres === 0} onClick={() => setQuadra(q.quadra)}>
            {q.quadra} <small>{q.livres} livres</small>
          </button>
        ))}
      </div>
      {quadra && <p className="col-ajuda">{enderecos === null ? 'Buscando…' : enderecos.length > 0 ? `Livres na quadra ${quadra}:` : `Sem posição livre na quadra ${quadra}.`}</p>}
      {enderecos && <Botoes enderecos={enderecos} onEscolher={onEscolher} />}
    </details>
  );
}

// Onde guardar: a posição livre mais perto do resto do lote. Tocar em Usar só preenche o campo; quem confirma é o bipe ou o botão.
function SugestaoDePosicao({ token, dados: { carga }, onEscolher }) {
  const [sugestao, setSugestao] = useState(undefined);
  useEffect(() => {
    let ativo = true;
    sugestaoParaEtiqueta(token, carga.lpn).then((r) => ativo && setSugestao(r.sugestao)).catch(() => ativo && setSugestao(null));
    return () => { ativo = false; };
  }, [token, carga.lpn]);
  if (!sugestao) return <><p className="col-ajuda" role="status">{sugestao === undefined ? 'Procurando uma posição livre…' : 'Sem sugestão agora. Bipe uma posição livre.'}</p><Cartao dados={{ carga }} /></>;
  const [rua, resto] = lugarEmPalavras(sugestao.lugar);
  return (
    <Destaque acima="Sugestão de posição" titulo={rua} detalhe={resto}>
      <p><b>{carga.lpn}</b>{carga.lote && `, lote ${carga.lote}`}<br /><small>{sugestao.pertoDoLote ? 'Perto das outras etiquetas do mesmo lote' : 'Primeira posição livre para este regime'}. Código: {sugestao.endereco}</small></p>
      <button type="button" className="col-botao col-botao--secundario" onClick={() => onEscolher(sugestao.endereco)}>Usar {sugestao.endereco}</button>
    </Destaque>
  );
}

function ProximasSemPosicao({ lista, onEscolher }) {
  if (!lista?.length) return null;
  return (
    <>
      <h2 className="col-subtitulo">Próximas sem posição</h2>
      <ul className="pc-lista">{lista.slice(0, MAX_SEM_POSICAO).map((e) => <li key={e.etiqueta}><button type="button" className="col-linha" onClick={() => onEscolher(e.etiqueta)}><b>{e.etiqueta}</b><small>{[e.lote && `Lote ${e.lote}`, e.doca].filter(Boolean).join(', ')}</small></button></li>)}</ul>
    </>
  );
}

function AreaDeSeparacao({ token, onEscolher }) {
  const [enderecos, setEnderecos] = useState([]);
  useEffect(() => { sugestoesSeparacao(token).then((r) => setEnderecos(r.enderecos)).catch(() => setEnderecos([])); }, [token]);
  if (enderecos.length === 0) return null;
  return <div className="col-sugestoes"><p className="col-ajuda">Ou toque na área:</p><Botoes enderecos={enderecos} onEscolher={onEscolher} /></div>;
}

const MAX_SEM_POSICAO = 6;

const FLUXOS = {
  armazenar: (token) => ({
    passos: [
      passoEtiqueta(token, 'ARMAZENAR', 'Carga que ainda não tem posição, como a que acabou de sair da desova.'),
      { chave: 'destino', curto: 'Posição', rotulo: 'Bipe a posição onde vai guardar', ajuda: 'Uma etiqueta por posição. Se já houver carga, o sistema avisa antes.',
        conferir: (v) => conferirPosicao(token, v, { tipos: ['RACK'], recusa: 'Esta posição não é de armazenagem.' }),
        Destaque: (p) => <SugestaoDePosicao token={token} {...p} />,
        Extra: (p) => <PosicoesLivres token={token} {...p} /> },
    ],
    enviar: (valores, chave, _, confirmado) => enderecarLpn(token, valores, chave, confirmado),
  }),
  transferir: (token) => ({
    passos: [
      passoEtiqueta(token, 'TRANSFERIR', 'Carga que já está guardada e vai mudar de lugar.'),
      { chave: 'destino', curto: 'Nova posição', rotulo: 'Bipe a nova posição', ajuda: ({ carga }) => `Sai de ${carga.endereco}. Se a nova posição já tiver carga, o sistema avisa antes.`,
        conferir: (v, { carga }) => conferirPosicao(token, v, { atual: carga.endereco }), Extra: (p) => <PosicoesLivres token={token} {...p} /> },
    ],
    // A origem é a que o sistema mostrou: se alguém moveu a carga nesse meio tempo, o servidor nega.
    enviar: (valores, chave, { carga }, confirmado) => transferirLpn(token, { ...valores, origem: carga.endereco }, chave, confirmado),
  }),
  separar: (token, recusar) => ({
    passos: [
      passoEtiqueta(token, 'SEPARAR', 'Tire a carga da prateleira para levar à área de separação (Heap).', recusar),
      { chave: 'destino', curto: 'Separação', rotulo: 'Bipe a área de separação', ajuda: 'A área de separação não tem limite de carga.',
        conferir: (v) => conferirPosicao(token, v, { tipos: ['SEPARACAO'], recusa: 'Esta posição não é da área de separação.' }),
        Extra: (p) => <AreaDeSeparacao token={token} {...p} /> },
    ],
    enviar: (valores, chave, _, confirmado) => separarEtiqueta(token, valores, chave, confirmado),
  }),
};

export function VisaoMovimento({ tipo, token, bloqueado, onErro, onTitulo }) {
  const fluxo = useMemo(() => FLUXOS[tipo](token), [tipo, token]);
  const armazenar = tipo === 'armazenar';
  const [lista, setLista] = useState(null);
  const carregar = useCallback(() => {
    if (!armazenar) return;
    semPosicao(token).then(setLista).catch(() => setLista([]));
    resumoColetor(token).then((r) => onTitulo('Armazenar', r.semPosicao === 1 ? '1 etiqueta sem posição' : `${r.semPosicao} etiquetas sem posição`)).catch(() => {});
  }, [armazenar, token, onTitulo]);
  useEffect(() => { carregar(); if (!armazenar) onTitulo('Transferir', 'Mudar a carga de lugar'); }, [carregar, armazenar, onTitulo]);
  return <FluxoBipagem {...fluxo} Cartao={Cartao} bloqueado={bloqueado} onErro={onErro} onFeito={carregar} depois={(passo, sugerir) => armazenar && passo === 0 && <ProximasSemPosicao lista={lista} onEscolher={sugerir} />} />;
}

// Separar: escolhe o veículo, vê onde está cada etiqueta e bipa. Etiqueta de outro veículo é recusada na hora.
export function VisaoSeparar({ token, bloqueado, onErro, onTitulo }) {
  const [itens, setItens] = useState(null);
  const [aberto, setAberto] = useState(null); // Guarda o veículo inteiro: quando a última etiqueta sai, ele some da lista.
  const [termo, setTermo] = useState(null);
  const carregar = useCallback(() => listaDeSeparacao(token).then(setItens).catch(() => setItens((atual) => atual ?? [])), [token]);
  useEffect(() => { carregar(); }, [carregar]);
  const veiculos = useMemo(() => agruparPorVeiculo(itens ?? []), [itens]);
  const naLista = veiculos.find((v) => v.agendamento === aberto?.agendamento);
  const veiculo = aberto && (naLista ?? { ...aberto, etiquetas: [], separadas: aberto.total });
  useVoltar(Boolean(aberto), () => setAberto(null), 0.5);
  useEffect(() => {
    if (aberto) onTitulo(`Separar ${aberto.placa}`, [aberto.transportadora, quandoCurto(aberto.agendadoPara)].filter(Boolean).join(', '));
    else onTitulo('Separar', 'Escolha o carregamento');
    window.scrollTo(0, 0);
  }, [aberto, onTitulo]);
  const fluxo = useMemo(() => FLUXOS.separar(token, (carga) => {
    if (!veiculo || veiculo.etiquetas.some((e) => e.etiqueta === carga.lpn)) return null;
    return `Esta etiqueta não falta para o veículo ${veiculo.placa}. Confira a lista.`;
  }), [token, veiculo]);
  if (!veiculo) return <EscolherVeiculo veiculos={itens === null ? null : veiculos} onEscolher={(codigo) => setAberto(veiculos.find((v) => v.agendamento === codigo))} />;
  if (termo) return <section className="col-conteudo"><TermoAvaria token={token} codigo={veiculo.agendamento} lote={termo} onVoltar={() => setTermo(null)} onErro={onErro} /></section>;
  const avisos = <AvisoAvaria lotes={veiculo.lotesAvariados} onVer={setTermo} />;
  const progresso = <Progresso feito={veiculo.separadas} total={veiculo.total} texto={`${veiculo.separadas} de ${veiculo.total} etiquetas separadas`} />;
  if (veiculo.etiquetas.length === 0) return <section className="col-conteudo">{progresso}<p className="col-feito" role="status">Tudo separado para {veiculo.placa}.</p>{avisos}<button type="button" className="col-botao" onClick={() => setAberto(null)}>Escolher outro carregamento</button></section>;
  return (
    <FluxoBipagem {...fluxo} Cartao={Cartao} bloqueado={bloqueado} onErro={onErro} onFeito={carregar}
      antes={(passo) => <>{progresso}{passo === 0 && <ProximoEndereco veiculo={veiculo} />}</>} depois={(passo) => passo === 0 && <>{avisos}<DepoisDesta veiculo={veiculo} /></>} />
  );
}
