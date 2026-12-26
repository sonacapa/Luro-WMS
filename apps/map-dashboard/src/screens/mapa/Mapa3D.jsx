// Moldura da vista 3D: carrega a cena só quando a pessoa abre, e desenha nomes e a marca por cima dela.
import { useEffect, useRef, useState } from 'react';
import { SITUACOES, situacaoDe } from '../../utils/mapa.js';

export function Mapa3D({ corredores, nivel = null, filtro = null, atual = '', escolhido = null, onEscolher, onCorredor }) {
  const caixa = useRef(null);
  const cena = useRef(null);
  const escolher = useRef(onEscolher);
  escolher.current = onEscolher;
  const corredor = useRef(onCorredor);
  corredor.current = onCorredor;
  const [pronta, setPronta] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [sobre, setSobre] = useState({ rotulos: [], marca: null, mexeu: false });

  useEffect(() => {
    let ativo = true;
    import('./cena3d.js').then(({ criarCena }) => {
      if (!ativo) return;
      cena.current = criarCena(caixa.current, { aoEscolher: (s) => escolher.current(s), aoEscolherCorredor: corredor.current ? (c) => corredor.current(c) : null, aoDesenhar: setSobre });
      setPronta(true);
    }).catch(() => { if (ativo) setFalhou(true); });
    return () => { ativo = false; cena.current?.descartar(); cena.current = null; };
  }, []);
  useEffect(() => { if (pronta) cena.current.montar(corredores, { nivel, atual }); }, [pronta, corredores, nivel, atual]);
  useEffect(() => { if (pronta) cena.current.filtrar(filtro); }, [pronta, corredores, nivel, atual, filtro]);
  useEffect(() => { if (pronta) cena.current.marcar(escolhido?.endereco); }, [pronta, corredores, nivel, atual, escolhido?.endereco]);

  if (falhou) return <p className="mp__aviso">Este aparelho não consegue mostrar o mapa em 3D. Use o mapa em 2D, com as mesmas informações.</p>;
  const { marca, rotulos, mexeu } = sobre;
  return (
    <div className="mp__vista">
      <div className="mp3" ref={caixa} role="img" aria-label="Vista em 3D dos corredores, com a carga colorida pela situação">
        {!pronta && <p className="mp__aviso" role="status">Montando o 3D…</p>}
        {rotulos.map((r) => <span key={r.codigo} className={`mp3__rua${r.atual ? ' mp3__rua--atual' : ''}`} style={{ left: r.x, top: r.y }}>{r.nome}</span>)}
        {marca && escolhido && (
          <div className="mp3__marca" style={{ left: marca.x, top: marca.y, '--haste': `${Math.max(14, Math.min(84, marca.y - 62))}px` }}>
            <p style={{ left: Math.max(0, 100 - marca.x) + Math.min(0, caixa.current.clientWidth - 100 - marca.x) }}><b>Nível {escolhido.nivel}, P{String(escolhido.posicao).padStart(2, '0')}</b><span>{escolhido.lpn ? `${escolhido.lpn}, ` : ''}{SITUACOES[situacaoDe(escolhido)].nome.toLowerCase()}</span></p>
          </div>
        )}
      </div>
      {mexeu && <button type="button" className="mp__inteiro" onClick={() => cena.current.enquadrar()}>Vista inicial</button>}
    </div>
  );
}
