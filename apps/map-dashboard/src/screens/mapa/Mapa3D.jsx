// Moldura da vista 3D: carrega a cena só quando a pessoa abre, e desenha nomes e a marca por cima dela.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SITUACOES, situacaoDe } from '../../utils/mapa.js';

const NENHUM = [];
export function Mapa3D({ corredores, nivel = null, filtro = null, atual = '', escolhido = null, doLote = NENHUM, foco = 0, onEscolher, onCorredor }) {
  const caixa = useRef(null);
  const cena = useRef(null);
  const escolher = useRef(onEscolher);
  escolher.current = onEscolher;
  const corredor = useRef(onCorredor);
  corredor.current = onCorredor;
  const [pronta, setPronta] = useState(false);
  const [falhou, setFalhou] = useState('');
  const [sobre, setSobre] = useState({ rotulos: [], marca: null, sobre: null, mexeu: false });

  // useLayoutEffect: limpa antes de o quadro sair da página. Depois disso o navegador guardaria a memória de cada abertura.
  useLayoutEffect(() => {
    let ativo = true;
    let baixou = false;
    import('./cena3d.js').then(({ criarCena }) => {
      baixou = true;
      if (!ativo) return;
      cena.current = criarCena(caixa.current, { aoEscolher: (s) => escolher.current(s), aoEscolherCorredor: corredor.current ? (c) => corredor.current(c) : null, aoDesenhar: setSobre });
      setPronta(true);
    }).catch(() => { if (ativo) setFalhou(baixou ? 'aparelho' : 'arquivo'); });
    return () => { ativo = false; cena.current?.descartar(); cena.current = null; };
  }, []);
  useEffect(() => { if (pronta) cena.current.montar(corredores, { nivel, atual }); }, [pronta, corredores, nivel, String(atual)]);
  useEffect(() => { if (pronta) cena.current.filtrar(filtro); }, [pronta, corredores, nivel, String(atual), filtro]);
  const pedido = useRef('');
  useEffect(() => {
    if (!pronta) return;
    const agora = `${escolhido?.endereco}|${foco}`;
    cena.current.marcar(escolhido?.endereco, pedido.current !== agora);
    pedido.current = agora;
  }, [pronta, corredores, nivel, String(atual), escolhido?.endereco, foco]);

  useEffect(() => { if (pronta) cena.current.marcarLote(doLote.length > 0 && escolhido ? [escolhido, ...doLote].map((s) => s.endereco) : []); }, [pronta, corredores, nivel, String(atual), doLote]);

  if (falhou === 'arquivo') return <p className="mp__aviso">O 3D não abriu. A internet falhou ou o sistema foi atualizado. <button type="button" className="usr-btn usr-btn--secundario" onClick={() => window.location.reload()}>Recarregar a página</button></p>;
  if (falhou) return <p className="mp__aviso">Este aparelho não consegue mostrar o mapa em 3D. Use o mapa em 2D, com as mesmas informações.</p>;
  const { marca, rotulos, mexeu, sobre: mira } = sobre;
  const nome = escolhido && corredores.find((c) => c.codigo === (escolhido.rua ?? escolhido.zona))?.nome;
  return (
    <div className="mp__vista">
      <div className="mp3" ref={caixa} role="img" aria-label="Vista em 3D dos corredores, com a carga colorida pela situação">
        {!pronta && <p className="mp__aviso" role="status">Montando o 3D…</p>}
        {rotulos.map((r) => <span key={r.codigo} className={`mp3__rua${onCorredor ? ' mp3__rua--toque' : ''}${r.atual ? ' mp3__rua--atual' : ''}`} style={{ left: r.x, top: r.y }} onClick={onCorredor ? () => onCorredor(r.codigo) : undefined}>{r.nome}</span>)}
        {mira && <p className="mp3__mira" aria-hidden="true" style={{ left: Math.min(Math.max(mira.x, 90), caixa.current.clientWidth - 90), top: Math.max(mira.y, 34) }}>N{mira.slot.nivel} P{String(mira.slot.posicao).padStart(2, '0')}, {mira.slot.lpn}</p>}
        {marca && escolhido && (
          <div className="mp3__marca" style={{ left: marca.x, top: marca.y, '--haste': `${Math.max(14, Math.min(84, marca.y - 62))}px` }}>
            <p style={{ left: Math.max(0, 116 - marca.x) + Math.min(0, caixa.current.clientWidth - 116 - marca.x) }}><b>{nome ? `${nome}, nível` : 'Nível'} {escolhido.nivel}, P{String(escolhido.posicao).padStart(2, '0')}</b><span>{escolhido.lpn ? `${escolhido.lpn}, ` : ''}{SITUACOES[situacaoDe(escolhido)].nome.toLowerCase()}</span></p>
          </div>
        )}
      </div>
      {mexeu && <button type="button" className="mp__inteiro" onClick={() => cena.current.enquadrar()}>Vista inicial</button>}
    </div>
  );
}
