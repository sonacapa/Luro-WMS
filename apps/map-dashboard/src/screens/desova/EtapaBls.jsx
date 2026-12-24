// Etapa 1: o que foi manifestado (lacres, BLs e lote de cada BL) e as etiquetas, geradas antes de abrir o contêiner.
import { useState } from 'react';
import { gerarEtiquetasDosLotes } from '../../api/desova.js';
import { Desconsolidar } from './NovaDesova.jsx';
import { NOME_PEDIDO } from './FichaMarcante.jsx';
import { Dados, faltaEtiquetar, kg } from './comum.jsx';

const MADEIRA = { true: 'Sim', false: 'Não' };

function CartaoBl({ lote, porEtiqueta, onPorEtiqueta, editavel, onImprimir, onDesconsolidar }) {
  const falta = faltaEtiquetar(lote);
  return (
    <article className="usr-card dsv-bl">
      <div className="dsv-item__linha">
        <span><small>Lote</small><strong className="dsv-codigo">{lote.lote}</strong></span>
        <span className="dsv-direita"><small>Manifestado</small><strong>{lote.declarado} {lote.especie.toLowerCase()}</strong></span>
      </div>
      <p className="dsv-bl__sub"><b>BL {lote.houseBl}</b> · {lote.regime}<br />{lote.consignatario}{lote.desconsolidadoDe && <><br />Desconsolidado do BL {lote.desconsolidadoDe}</>}</p>
      {lote.pendencias.length > 0 && <p className="usr-aviso usr-aviso--erro">Lote pendente: solicitado {lote.pendencias.map((p) => NOME_PEDIDO[p]).join(' e ')}</p>}
      <details>
        <summary>Dados do manifesto</summary>
        <Dados itens={[
          ['CE house', lote.ceHouse], ['CNPJ', lote.cnpj], ['Mercadoria', lote.mercadoria], ['Marcas', lote.marcas], ['Peso bruto', kg(lote.pesoBruto)],
          ['NCM', lote.ncm], ['DTA', lote.dta], ['Classe IMO', lote.imo], ['Embalagem de madeira', MADEIRA[lote.embalagemMadeira]],
        ]} />
      </details>
      {falta > 0 && editavel && (
        <label className="dsv-por-etiqueta">Volumes em cada etiqueta
          <input className="usr-input" type="number" min="1" max={falta} value={porEtiqueta} onChange={(e) => onPorEtiqueta(e.target.value)} />
        </label>
      )}
      {lote.etiquetas > 0 && (
        <div className="dsv-item__linha">
          <span>{lote.etiquetas} etiqueta(s) para {lote.etiquetado} volume(s)</span>
          <button type="button" className="usr-btn usr-btn--secundario" onClick={onImprimir}>Imprimir</button>
        </div>
      )}
      {onDesconsolidar && <button type="button" className="usr-btn usr-btn--secundario" onClick={onDesconsolidar}>Desconsolidar este BL</button>}
    </article>
  );
}

// Carga registrada antes da desconsolidação: a etiqueta antiga precisa ser trocada pela do BL house.
function TrocasPendentes({ etiquetas, fechada }) {
  return (
    <section className="usr-card">
      <h2 className="dsv-titulo">Falta trocar {etiquetas.length} etiqueta(s)</h2>
      <p className="dsv-nota">O BL foi desconsolidado. Vá até a carga e use Coletor, opção Trocar etiqueta.{fechada ? '' : ' Depois da troca, gere aqui as etiquetas do que faltar.'}</p>
      <ul className="dsv-lista">
        {etiquetas.map((e) => (
          <li key={e.etiqueta}><span><b className="dsv-codigo">{e.etiqueta}</b><small>{e.volumes} vol. · lote {e.lote} · BL {e.houseBl}</small></span><strong>{e.endereco ?? 'Sem posição'}</strong></li>
        ))}
      </ul>
    </section>
  );
}

export function EtapaBls({ token, desova, coordenacao, executar, onImprimir, onAvancar }) {
  const [porEtiqueta, setPorEtiqueta] = useState({});
  const [desconsolidar, setDesconsolidar] = useState(null);
  const fechada = desova.status === 'FECHADA';
  const faltantes = desova.lotes.filter((l) => faltaEtiquetar(l) > 0);
  const valor = (id) => porEtiqueta[id] ?? '1';
  const invalido = faltantes.some((l) => !(Number.isInteger(Number(valor(l.id))) && Number(valor(l.id)) >= 1));
  const total = invalido ? 0 : faltantes.reduce((a, l) => a + Math.ceil(faltaEtiquetar(l) / Number(valor(l.id))), 0);
  const ativas = desova.etiquetas.filter((e) => e.status !== 'CANCELADA' && !e.trocaPendente);
  const trocas = desova.etiquetas.filter((e) => e.trocaPendente);
  const emTroca = new Set(trocas.map((e) => e.loteId));

  async function gerar() {
    const r = await executar(() => gerarEtiquetasDosLotes(token, desova.id, faltantes.map((l) => ({ loteId: l.id, volumesPorEtiqueta: Number(valor(l.id)) }))));
    if (r?.resultado === 'ALLOW') onImprimir((e) => r.etiquetas.includes(e.etiqueta));
  }

  const emDesconsolidacao = desova.lotes.find((l) => l.id === desconsolidar);
  if (emDesconsolidacao) return <Desconsolidar token={token} desova={desova} lote={emDesconsolidacao} executar={executar} onFim={() => setDesconsolidar(null)} />;

  return (
    <>
      <section className="usr-card">
        <div className="dsv-lacres">
          <div><small>Lacre de origem manifestado</small><strong className="dsv-codigo">{desova.lacreOrigem}</strong></div>
          <div><small>Lacre aduaneiro manifestado</small><strong className="dsv-codigo">{desova.lacreAduaneiro ?? 'Não há'}</strong></div>
        </div>
        <details>
          <summary>Dados do contêiner</summary>
          <Dados itens={[
            ['BL master', desova.masterBl], ['CE master', desova.ceMaster], ['Tipo', desova.tipoConteiner], ['Armador', desova.armador],
            ['Navio', desova.navio], ['Viagem', desova.viagem], ['Porto de origem', desova.portoOrigem], ['Peso bruto', kg(desova.pesoBruto)], ['Tara', kg(desova.tara)],
          ]} />
        </details>
      </section>
      {trocas.length > 0 && <TrocasPendentes etiquetas={trocas} fechada={fechada} />}
      <h2 className="dsv-titulo">{desova.lotes.length} BL(s) neste contêiner</h2>
      {desova.lotes.map((l) => (
        <CartaoBl key={l.id} lote={l} porEtiqueta={valor(l.id)} editavel={!fechada && trocas.length === 0} onPorEtiqueta={(v) => setPorEtiqueta({ ...porEtiqueta, [l.id]: v })}
          onDesconsolidar={coordenacao && !emTroca.has(l.origemId) ? () => setDesconsolidar(l.id) : null}
          onImprimir={() => onImprimir((e) => e.loteId === l.id)} />
      ))}
      {!fechada && trocas.length === 0 && (
        <div className="dsv-rodape">
          {faltantes.length > 0
            ? <button type="button" className="usr-btn usr-btn--primario" disabled={invalido} onClick={gerar}>{invalido ? 'Informe os volumes por etiqueta' : `Gerar ${total} etiqueta(s)`}</button>
            : (
              <>
                <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onImprimir((e) => !e.trocaPendente)}>Imprimir {ativas.length}</button>
                <button type="button" className="usr-btn usr-btn--primario" onClick={onAvancar}>{desova.lacreRompidoEm ? 'Ir para a conferência' : 'Ir para o lacre'}</button>
              </>
            )}
        </div>
      )}
    </>
  );
}
