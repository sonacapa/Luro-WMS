// Armazenar, Transferir e Separar: o mesmo fluxo guiado, com os passos de cada operação.
import { useEffect, useMemo, useState } from 'react';
import {
  buscarColetor, consultarPosicao, enderecarLpn, listarQuadras, separarEtiqueta, sugestoesPosicao, sugestoesSeparacao, transferirLpn,
} from '../../api/coletor.js';
import { pareceEtiqueta, recusaDaCarga } from '../../utils/carga.js';
import { CartaoCarga } from './CartaoCarga.jsx';
import { FluxoBipagem } from './FluxoBipagem.jsx';

const Cartao = ({ dados }) => <CartaoCarga carga={dados.carga} />;

const passoEtiqueta = (token, operacao, ajuda) => ({
  chave: 'lpn', curto: 'Etiqueta', rotulo: 'Bipe a etiqueta da carga', ajuda,
  conferir: async (valor) => {
    const r = await buscarColetor(token, valor);
    if (r.tipo !== 'LPN') return { motivo: r.itens.length > 0 ? 'Isto é uma posição. Bipe a etiqueta da carga.' : `Etiqueta ${valor} não existe no sistema.` };
    const [carga] = r.itens;
    const motivo = recusaDaCarga(operacao, carga);
    return motivo ? { motivo } : { dados: { carga } };
  },
});

// Confere se a leitura é uma posição, e dos tipos aceitos. `iguala` é a posição em que a carga precisa estar.
async function conferirPosicao(token, valor, { tipos, recusa, iguala }) {
  if (pareceEtiqueta(valor)) return { motivo: 'Isto é uma etiqueta. Bipe a posição.' };
  const p = await consultarPosicao(token, valor);
  if (!p.existe) return { motivo: `Posição ${valor} não existe.` };
  if (tipos && !tipos.includes(p.tipo)) return { motivo: recusa };
  if (iguala && p.codigoCurto !== iguala) return { motivo: `A carga está em ${iguala}, não em ${p.codigoCurto}.` };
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
      { chave: 'origem', curto: 'De', rotulo: 'Bipe a posição onde a carga está', ajuda: ({ carga }) => `Pelo sistema, ela está em ${carga.endereco}.`,
        conferir: (v, { carga }) => conferirPosicao(token, v, { iguala: carga.endereco }) },
      { chave: 'destino', curto: 'Para', rotulo: 'Bipe a nova posição', ajuda: 'Cada posição recebe um lote só.',
        conferir: (v) => conferirPosicao(token, v, {}), Extra: (p) => <PosicoesLivres token={token} {...p} /> },
    ],
    enviar: (valores, chave) => transferirLpn(token, valores, chave),
  }),
  separar: (token) => ({
    passos: [
      passoEtiqueta(token, 'SEPARAR', 'Tire a carga da prateleira para levar à área de separação (Heap).'),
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
