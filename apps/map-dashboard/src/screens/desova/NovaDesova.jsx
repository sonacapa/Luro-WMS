// Registro do manifesto do contêiner (documentação ou coordenação): lacres, transporte e a lista de BLs house, cada um com o seu lote.
import { useState } from 'react';
import { criarDesova } from '../../api/desova.js';
import { useDocasDeDesova } from '../../api/docas.js';
import { Filtro } from '../../components/Pecas.jsx';
import { ajudaConteiner } from '../../utils/conteiner.js';
import { NOME_REGIME } from '../../utils/mapa.js';
import { EMBALAGENS } from './FichaMarcante.jsx';
import { Campo, mensagem } from './comum.jsx';

const REGIMES = Object.entries(NOME_REGIME);
const TIPOS = ['40HC', '40DC', '20DC', '40RF', '20RF', '40OT', '20OT', '40FR', '20FR', '20TK'];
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
        <Campo rotulo="Regime"><select className="usr-input" {...campo('regime')}>{REGIMES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
        <Campo rotulo="Volumes" type="number" min="1" required {...campo('quantidade')} />
        <Campo rotulo="Espécie"><select className="usr-input" {...campo('especie')}>{EMBALAGENS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
        <Campo rotulo="Peso bruto (kg)" type="number" min="0.001" step="0.001" {...campo('pesoBruto')} />
      </div>
      <details><summary>Mercadoria, NCM, DTA e classe IMO</summary><div className="dsv-grade">
        <Campo rotulo="Mercadoria" {...campo('mercadoria')} />
        <Campo rotulo="Marcas e números" {...campo('marcas')} />
        <Campo rotulo="NCM" {...campo('ncm')} />
        <Campo rotulo="Número da DTA" {...campo('dta')} />
        <Campo rotulo="Classe IMO (se perigosa)" {...campo('imo')} />
        <Campo rotulo="Embalagem de madeira"><select className="usr-input" {...campo('embalagemMadeira')}><option value="">Não informado</option><option value="sim">Sim</option><option value="nao">Não</option></select></Campo>
      </div></details>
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

export function NovaDesova({ token, onCriada, onCancelar, onErro }) {
  const [d, setD] = useState(VAZIO);
  const [lotes, setLotes] = useState([LOTE_VAZIO]);
  const [desconsolidada, setDesconsolidada] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const campo = (c) => ({ value: d[c], onChange: (e) => setD({ ...d, [c]: e.target.value }) });
  const docas = useDocasDeDesova(token);
  const ajuda = d.conteiner ? ajudaConteiner(d.conteiner) : null;

  async function enviar(e) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await criarDesova(token, {
        ...d, previsto: d.previsto ? new Date(d.previsto).toISOString() : null,
        desconsolidada, lotes: (desconsolidada ? lotes : lotes.slice(0, 1)).map(paraApi),
      });
      await onCriada(r.id);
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
          <Campo rotulo="Tipo"><select className="usr-input" {...campo('tipoConteiner')}><option value="">Não informado</option>{TIPOS.map((t) => <option key={t}>{t}</option>)}</select></Campo>
          <Campo rotulo="Lacre de origem" required {...campo('lacreOrigem')} />
          <Campo rotulo="Lacre aduaneiro, se houver" {...campo('lacreAduaneiro')} />
          <Campo rotulo="BL master" required {...campo('masterBl')} />
          <Campo rotulo="CE-Mercante master" required {...campo('ceMaster')} />
          {docas.length > 0 && <Campo rotulo="Doca"><select className="usr-input" {...campo('doca')}><option value="">Definir depois</option>{docas.map((x) => <option key={x}>{x}</option>)}</select></Campo>}
          <Campo rotulo="Previsto para" type="datetime-local" {...campo('previsto')} />
        </div>
        <details><summary>Navio, viagem, porto e peso</summary><div className="dsv-grade">
          <Campo rotulo="Armador" {...campo('armador')} />
          <Campo rotulo="Navio" {...campo('navio')} />
          <Campo rotulo="Viagem" {...campo('viagem')} />
          <Campo rotulo="Porto de origem" {...campo('portoOrigem')} />
          <Campo rotulo="Peso bruto (kg)" type="number" min="0.001" step="0.001" {...campo('pesoBruto')} />
          <Campo rotulo="Tara (kg)" type="number" min="0.001" step="0.001" {...campo('tara')} />
        </div></details>
      </section>
      <section className="usr-card">
        <h2>Carga</h2>
        <Filtro rotulo="Tipo de carga" valor={desconsolidada} onEscolher={setDesconsolidada} opcoes={[[true, 'Com BLs house'], [false, 'Só BL master']]} />
        <p className="dsv-nota">{desconsolidada ? 'Um lote para cada BL.' : 'Use só para carga direta, sem BLs house.'}</p>
        {desconsolidada
          ? <ListaBls lotes={lotes} onMudar={setLotes} />
          : <LoteForm indice={0} master lote={lotes[0]} onMudar={(novo) => setLotes([novo, ...lotes.slice(1)])} />}
      </section>
      <div className="dsv-fim">
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button>
        <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Registrar contêiner</button>
      </div>
    </form>
  );
}
