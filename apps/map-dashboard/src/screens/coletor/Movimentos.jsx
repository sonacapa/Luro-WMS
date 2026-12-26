// Armazenar, Transferir e Separar: o mesmo fluxo guiado, com os passos de cada operação.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buscarColetor, consultarPosicao, enderecarLpn, listaDeSeparacao, listarQuadras, separarEtiqueta, sugestoesPosicao, sugestoesSeparacao, transferirLpn,
} from '../../api/coletor.js';
import { pareceEtiqueta, recusaDaCarga } from '../../utils/carga.js';
import { CartaoCarga } from './CartaoCarga.jsx';
import { FluxoBipagem } from './FluxoBipagem.jsx';
import { ListaSeparar, agruparPorVeiculo } from './ListaSeparar.jsx';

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
      <summary>Ver posições livres</summary>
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

function AreaDeSeparacao({ token, onEscolher }) {
  const [enderecos, setEnderecos] = useState([]);
  useEffect(() => { sugestoesSeparacao(token).then((r) => setEnderecos(r.enderecos)).catch(() => setEnderecos([])); }, [token]);
  if (enderecos.length === 0) return null;
  return <div className="col-sugestoes"><p className="col-ajuda">Ou toque na área:</p><Botoes enderecos={enderecos} onEscolher={onEscolher} /></div>;
}

const FLUXOS = {
  armazenar: (token) => ({
    passos: [
      passoEtiqueta(token, 'ARMAZENAR', 'Carga que ainda não tem posição, como a que acabou de sair da desova.'),
      { chave: 'destino', curto: 'Posição', rotulo: 'Bipe a posição onde vai guardar', ajuda: 'Cada posição recebe um lote só.',
        conferir: (v) => conferirPosicao(token, v, { tipos: ['RACK'], recusa: 'Esta posição não é de armazenagem.' }),
        Extra: (p) => <PosicoesLivres token={token} {...p} /> },
    ],
    enviar: (valores, chave) => enderecarLpn(token, valores, chave),
  }),
  transferir: (token) => ({
    passos: [
      passoEtiqueta(token, 'TRANSFERIR', 'Carga que já está guardada e vai mudar de lugar.'),
      { chave: 'destino', curto: 'Nova posição', rotulo: 'Bipe a nova posição', ajuda: ({ carga }) => `Sai de ${carga.endereco}. Cada posição recebe um lote só.`,
        conferir: (v, { carga }) => conferirPosicao(token, v, { atual: carga.endereco }), Extra: (p) => <PosicoesLivres token={token} {...p} /> },
    ],
    // A origem é a que o sistema mostrou: se alguém moveu a carga nesse meio tempo, o servidor nega.
    enviar: (valores, chave, { carga }) => transferirLpn(token, { ...valores, origem: carga.endereco }, chave),
  }),
  separar: (token, recusar) => ({
    passos: [
      passoEtiqueta(token, 'SEPARAR', 'Tire a carga da prateleira para levar à área de separação (Heap).', recusar),
      { chave: 'destino', curto: 'Separação', rotulo: 'Bipe a área de separação', ajuda: 'A área de separação não tem limite de carga.',
        conferir: (v) => conferirPosicao(token, v, { tipos: ['SEPARACAO'], recusa: 'Esta posição não é da área de separação.' }),
        Extra: (p) => <AreaDeSeparacao token={token} {...p} /> },
    ],
    enviar: (valores, chave) => separarEtiqueta(token, valores, chave),
  }),
};

export function VisaoMovimento({ tipo, token, bloqueado, onErro }) {
  const fluxo = useMemo(() => FLUXOS[tipo](token), [tipo, token]);
  return <FluxoBipagem {...fluxo} Cartao={Cartao} bloqueado={bloqueado} onErro={onErro} />;
}

// Separar: escolhe o veículo, vê onde está cada etiqueta e bipa. Com veículo escolhido, etiqueta de outro é recusada na hora.
export function VisaoSeparar({ token, bloqueado, onErro }) {
  const [itens, setItens] = useState(null);
  const [codigo, setCodigo] = useState(null);
  const carregar = useCallback(() => listaDeSeparacao(token).then(setItens).catch(() => setItens((atual) => atual ?? [])), [token]);
  useEffect(() => { carregar(); }, [carregar]);
  const veiculos = useMemo(() => agruparPorVeiculo(itens ?? []), [itens]);
  const veiculo = veiculos.find((v) => v.agendamento === codigo) ?? null;
  const fluxo = useMemo(() => FLUXOS.separar(token, (carga) => {
    if (!veiculo || veiculo.etiquetas.some((e) => e.etiqueta === carga.lpn)) return null;
    return `Esta etiqueta não falta para o veículo ${veiculo.placa}. Confira a lista.`;
  }), [token, veiculo]);
  return (
    <>
      <ListaSeparar veiculos={itens === null ? null : veiculos} veiculo={veiculo} onEscolher={setCodigo} />
      <FluxoBipagem {...fluxo} Cartao={Cartao} bloqueado={bloqueado} onErro={onErro} onFeito={carregar} />
    </>
  );
}
