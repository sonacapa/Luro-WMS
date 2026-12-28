// Buscar: bipa a etiqueta e vê onde está a carga, ou bipa a posição e vê o que há nela. Daqui dá para transferir ou registrar avaria.
// Bloquear não é do galpão: fica com a documentação e a coordenação, na tela Travas.
import { useEffect, useRef, useState } from 'react';
import { buscarColetor, consultarPosicao } from '../../api/coletor.js';
import { STATUS_CARGA, totalDoLote } from '../../utils/carga.js';
import { NOME_REGIME, lugarEmPalavras } from '../../utils/mapa.js';
import { sinal } from '../../utils/sinal.js';
import { useVoltar } from '../../utils/voltar.js';
import { Endereco, Leitura, Prateleira, Tela, Traco, contarCarga, mensagemDe } from './Pecas.jsx';

const TOM = { DISPONIVEL: 'ok', RESERVADA_CARGA: 'andamento', CARREGADA: 'andamento' };
const dataUTC = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' });

function Situacao({ carga }) {
  const tom = carga.travaDeSaida ? 'erro' : carga.travas > 0 ? 'aviso' : TOM[carga.status] ?? 'neutro';
  return <span className={`selo selo--${tom}`}>{carga.travaDeSaida ? 'Travada' : carga.travas > 0 ? 'Avariada' : STATUS_CARGA[carga.status] ?? carga.status}</span>;
}

function Carga({ carga, onIr }) {
  const [rua, resto] = lugarEmPalavras(carga.lugar ?? carga.endereco);
  const linhas = [
    ['Nesta etiqueta', carga.volumes && contarCarga(carga)], ['Lote', carga.lote], carga.lote && ['Total do lote', totalDoLote(carga.totalDoLote)],
    carga.houseBl && ['BL', carga.houseBl], carga.consignatario && ['Consignatário', carga.consignatario], ['Regime', NOME_REGIME[carga.regime] ?? carga.regime],
    carga.endereco && carga.endereco !== carga.lugar && ['Código da posição', carga.endereco], carga.saida && ['Sai no veículo', [carga.saida.placa, carga.saida.doca].filter(Boolean).join(', ')],
  ].filter(Boolean);
  return (
    <>
      <div className="cl-coluna">
        <section className="cl-cartao cl-onde"><div><b>{carga.lpn}</b><Situacao carga={carga} /></div><h2>{rua}</h2>{resto && <strong>{resto}</strong>}</section>
        {carga.dtaVencida && <p className="cl-atencao">DTA vencida em {dataUTC(carga.dtaVence)}</p>}
        {carga.travaDeSaida && <p className="cl-atencao">Não pode sair: tem trava ativa.</p>}
        {!carga.travaDeSaida && carga.travas > 0 && <p className="cl-atencao">Carga avariada. Sai com o lote, com o termo de avaria.</p>}
        <div className="cl-atalhos">
          <button type="button" onClick={() => onIr(carga.endereco ? 'transferir' : 'armazenar', carga.lpn)}><Traco nome="transferir" />{carga.endereco ? 'Transferir' : 'Armazenar'}</button>
          <button type="button" onClick={() => onIr('avaria', carga.lpn)}><Traco nome="avaria" />Avaria</button>
        </div>
      </div>
      <dl className="cl-cartao cl-pares">{linhas.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Não informado'}</dd></div>)}</dl>
    </>
  );
}

export function VisaoBuscar({ token, bloqueado, onErro, onIr, inicial }) {
  const [achado, setAchado] = useState(null);
  const pedido = useRef(0);
  useEffect(() => () => { pedido.current += 1; }, []);
  useVoltar(Boolean(achado), () => { pedido.current += 1; setAchado(null); });

  async function buscar(lido) {
    const meu = pedido.current + 1;
    pedido.current = meu;
    try {
      const r = await buscarColetor(token, lido);
      const posicao = r.tipo === 'ENDERECO' && r.itens.length === 0 ? await consultarPosicao(token, lido) : null;
      if (pedido.current !== meu) return;
      if (posicao && !posicao.existe) { sinal(false); onErro(`Nada encontrado em ${lido}.`); return; }
      sinal(true);
      setAchado({ lido, ...r, lugar: r.itens[0]?.lugar });
      window.scrollTo(0, 0);
    } catch (error) { if (pedido.current === meu) { sinal(false); onErro(mensagemDe(error)); } }
  }
  const abriu = useRef(false);
  useEffect(() => { if (inicial && !abriu.current) { abriu.current = true; buscar(inicial); } }, [inicial]);

  const etiqueta = achado?.tipo === 'LPN' ? achado.itens[0] : null;
  return (
    <Tela nome="Buscar" duas={Boolean(achado)} rodape={<Leitura rotulo={achado ? 'Bipe outra' : 'Etiqueta ou posição'} bloqueado={bloqueado} aoLer={buscar} />}>
      {!achado && <p className="cl-m cl-guia">Bipe a etiqueta para ver onde a carga está, ou a posição para ver o que há nela.</p>}
      {etiqueta && <Carga carga={etiqueta} onIr={(tela, lpn) => onIr(tela, lpn)} />}
      {achado?.tipo === 'ENDERECO' && (
        <>
          <Endereco lugar={achado.lugar ?? achado.lido} codigo={achado.itens[0]?.endereco} />
          <Prateleira token={token} codigo={achado.lugar ?? achado.lido} />
          <section><h2 className="cl-s cl-acima">{achado.itens.length === 0 ? 'Posição vazia' : `${achado.itens.length} ${achado.itens.length === 1 ? 'etiqueta' : 'etiquetas'} nesta posição`}</h2>
            {achado.itens.length > 0 && <ul className="cl-cartao cl-lista">{achado.itens.map((c) => <li key={c.lpn}><button type="button" onClick={() => buscar(c.lpn)}><span><b>{c.lpn}</b><small>{[c.lote && `Lote ${c.lote}`, contarCarga(c)].filter(Boolean).join(', ')}</small></span><Traco nome="seta" /></button></li>)}</ul>}
          </section>
        </>
      )}
    </Tela>
  );
}
