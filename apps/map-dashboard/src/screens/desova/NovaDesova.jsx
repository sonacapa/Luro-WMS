// Registro do manifesto do contêiner (coordenação): lacres, transporte e a lista de BLs house, cada um com o seu lote.
import { useState } from 'react';
import { criarDesova, desconsolidarBl } from '../../api/desova.js';
import { ajudaConteiner } from '../../utils/conteiner.js';
import { Campo, mensagem } from './comum.jsx';

const REGIMES = ['DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO', 'NACIONAL'];
const LOTE_VAZIO = {
  houseBl: '', ceHouse: '', consignatario: '', cnpj: '', regime: 'DTA', quantidade: '', especie: 'CAIXA', pesoBruto: '',
  mercadoria: '', marcas: '', ncm: '', dta: '', imo: '', embalagemMadeira: '',
};
const VAZIO = {
  conteiner: '', tipoConteiner: '', masterBl: '', ceMaster: '', lacreOrigem: '', lacreAduaneiro: '', doca: '', previsto: '',
  armador: '', navio: '', viagem: '', portoOrigem: '', pesoBruto: '', tara: '',
};
const MADEIRA = { sim: true, nao: false };

// Dados prontos para a API: números e sim/não no tipo certo.
const paraApi = (l) => ({ ...l, quantidade: Number(l.quantidade), embalagemMadeira: MADEIRA[l.embalagemMadeira] ?? null });

function LoteForm({ indice, lote, onMudar, onRemover, master = false }) {
  const campo = (c) => ({ value: lote[c], onChange: (e) => onMudar({ ...lote, [c]: e.target.value }) });
  return (
    <fieldset className="dsv-bl-form">
      <legend>{master ? 'Carga do BL master' : `BL ${indice + 1}`}</legend>
      <div className="dsv-grade">
        {!master && <Campo rotulo="BL house" required {...campo('houseBl')} />}
        {!master && <Campo rotulo="CE house" required {...campo('ceHouse')} />}
        <Campo rotulo="Consignatário" required {...campo('consignatario')} />
        <Campo rotulo="CNPJ" inputMode="numeric" {...campo('cnpj')} />
        <Campo rotulo="Regime"><select className="usr-input" {...campo('regime')}>{REGIMES.map((r) => <option key={r}>{r}</option>)}</select></Campo>
        <Campo rotulo="Volumes manifestados" type="number" min="1" required {...campo('quantidade')} />
        <Campo rotulo="Espécie" {...campo('especie')} />
        <Campo rotulo="Peso bruto (kg)" type="number" min="0.001" step="0.001" {...campo('pesoBruto')} />
        <Campo rotulo="Mercadoria" {...campo('mercadoria')} />
        <Campo rotulo="Marcas e números" {...campo('marcas')} />
        <Campo rotulo="NCM" {...campo('ncm')} />
        <Campo rotulo="Número da DTA" {...campo('dta')} />
        <Campo rotulo="Classe IMO (se perigosa)" {...campo('imo')} />
        <Campo rotulo="Embalagem de madeira"><select className="usr-input" {...campo('embalagemMadeira')}><option value="">Não informado</option><option value="sim">Sim</option><option value="nao">Não</option></select></Campo>
      </div>
      {onRemover && <button type="button" className="usr-btn usr-btn--perigo" onClick={onRemover}>Remover BL {indice + 1}</button>}
    </fieldset>
  );
}

function ListaBls({ lotes, onMudar }) {
  return (
    <>
      {lotes.map((l, i) => (
        <LoteForm key={i} indice={i} lote={l} onMudar={(novo) => onMudar(lotes.map((x, j) => (j === i ? novo : x)))}
          onRemover={lotes.length > 1 ? () => onMudar(lotes.filter((_, j) => j !== i)) : null} />
      ))}
      <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onMudar([...lotes, LOTE_VAZIO])}>Adicionar BL</button>
    </>
  );
}

// Desconsolidação: troca um BL do contêiner pelos BLs house. Cada um recebe um lote novo, gerado pelo sistema.
export function Desconsolidar({ token, desova, lote, executar, onFim }) {
  const novo = { ...LOTE_VAZIO, regime: lote.regime, especie: lote.especie };
  const [lotes, setLotes] = useState([novo, novo]);
  const soma = lotes.reduce((a, l) => a + (Number(l.quantidade) || 0), 0);
  async function enviar(e) {
    e.preventDefault();
    const semVolume = lote.etiquetas - lote.conferidas;
    const avisos = [
      semVolume > 0 && `${semVolume} etiqueta(s) sem volume registrado serão canceladas. Descarte as que já foram impressas.`,
      lote.conferidas > 0 && `${lote.conferidas} etiqueta(s) com carga registrada precisarão ser trocadas no coletor.`,
      lote.conferidas > 0 && lote.regime === 'ENTREPOSTO' && 'Carga de entreposto: confirme que ela ainda não foi admitida no regime.',
    ].filter(Boolean);
    if (avisos.length > 0 && !window.confirm(`${avisos.join('\n\n')}\n\nDesconsolidar o BL ${lote.houseBl}?`)) return;
    if (await executar(() => desconsolidarBl(token, desova.id, lote.id, lotes.map(paraApi)), { mostrarOk: true })) onFim();
  }
  return (
    <form onSubmit={enviar}>
      <section className="usr-card">
        <h2>Desconsolidar BL {lote.houseBl}</h2>
        <p className="dsv-nota">Cada BL house recebe um lote novo. Volumes informados: {soma} de {lote.declarado}.</p>
        <ListaBls lotes={lotes} onMudar={setLotes} />
      </section>
      <div className="dsv-rodape">
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onFim}>Cancelar</button>
        <button type="submit" className="usr-btn usr-btn--primario" disabled={soma !== lote.declarado}>Desconsolidar</button>
      </div>
    </form>
  );
}

export function NovaDesova({ token, onCriada, onCancelar, onErro }) {
  const [d, setD] = useState(VAZIO);
  const [lotes, setLotes] = useState([LOTE_VAZIO]);
  const [desconsolidada, setDesconsolidada] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const campo = (c) => ({ value: d[c], onChange: (e) => setD({ ...d, [c]: e.target.value }) });
  const ajuda = d.conteiner ? ajudaConteiner(d.conteiner) : null;

  async function enviar(e) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await criarDesova(token, {
        ...d, previsto: d.previsto ? new Date(d.previsto).toISOString() : null,
        desconsolidada, lotes: (desconsolidada ? lotes : lotes.slice(0, 1)).map(paraApi),
      });
      onCriada(r.id);
    } catch (error) { onErro(mensagem(error)); setEnviando(false); }
  }

  return (
    <form onSubmit={enviar}>
      <section className="usr-card">
        <h2>Contêiner</h2>
        <div className="dsv-grade">
          <label className="usr-field">Número do contêiner
            <input className="usr-input" required autoComplete="off" placeholder="MSCU1234565" {...campo('conteiner')} />
            {ajuda && <small className={ajuda.ok ? 'dsv-ok' : 'dsv-erro'}>{ajuda.texto}</small>}
          </label>
          <Campo rotulo="Tipo" placeholder="40HC" {...campo('tipoConteiner')} />
          <Campo rotulo="Lacre de origem manifestado" required {...campo('lacreOrigem')} />
          <Campo rotulo="Lacre aduaneiro manifestado (se houver)" {...campo('lacreAduaneiro')} />
          <Campo rotulo="BL master" required {...campo('masterBl')} />
          <Campo rotulo="CE-Mercante master" required {...campo('ceMaster')} />
          <Campo rotulo="Doca" placeholder="DOCA-01" {...campo('doca')} />
          <Campo rotulo="Previsto para" type="datetime-local" {...campo('previsto')} />
          <Campo rotulo="Armador" {...campo('armador')} />
          <Campo rotulo="Navio" {...campo('navio')} />
          <Campo rotulo="Viagem" {...campo('viagem')} />
          <Campo rotulo="Porto de origem" {...campo('portoOrigem')} />
          <Campo rotulo="Peso bruto (kg)" type="number" min="0.001" step="0.001" {...campo('pesoBruto')} />
          <Campo rotulo="Tara (kg)" type="number" min="0.001" step="0.001" {...campo('tara')} />
        </div>
      </section>
      <section className="usr-card">
        <h2>Carga</h2>
        <div className="dsv-alternar" role="group" aria-label="Tipo de carga">
          <button type="button" aria-pressed={desconsolidada} onClick={() => setDesconsolidada(true)}>Com BLs house</button>
          <button type="button" aria-pressed={!desconsolidada} onClick={() => setDesconsolidada(false)}>Só BL master</button>
        </div>
        <p className="dsv-nota">O sistema gera um lote para cada BL.{desconsolidada ? '' : ' Se a carga for desconsolidada depois, registre os BLs house na etapa BLs.'}</p>
        {desconsolidada
          ? <ListaBls lotes={lotes} onMudar={setLotes} />
          : <LoteForm indice={0} master lote={lotes[0]} onMudar={(novo) => setLotes([novo, ...lotes.slice(1)])} />}
      </section>
      <div className="dsv-rodape">
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button>
        <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Registrar contêiner</button>
      </div>
    </form>
  );
}
