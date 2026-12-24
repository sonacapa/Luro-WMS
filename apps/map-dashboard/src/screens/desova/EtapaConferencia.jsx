// Etapa 3: bipar a etiqueta colada, conferir BL e lote na tela e registrar quantos volumes ficam amarrados nela (padrão 1).
// Só depois de registrada a etiqueta pode ser armazenada, na opção Endereçar do coletor.
import { useEffect, useRef, useState } from 'react';
import { cancelarDivergencia, cancelarEtiqueta, conferirEtiqueta, gerarEtiqueta, registrarDivergencia } from '../../api/desova.js';
import { Campo, FotoCampo } from './comum.jsx';

const AVARIAS = [['AMASSADA', 'Amassada'], ['MOLHADA', 'Molhada'], ['RASGADA', 'Rasgada ou rompida'], ['CONTAMINADA', 'Contaminada'], ['OUTRA', 'Outra']];
const NOMES = { FALTA: 'Falta', SOBRA: 'Sobra', AVARIA: 'Avaria' };

function Ocorrencia({ token, desova, lote, executar, recarregar, onErro, onImprimir }) {
  const [tipo, setTipo] = useState('FALTA');
  const pendente = lote.diferenca - (lote.sobras - lote.faltas);
  const sugestao = tipo === 'FALTA' ? Math.max(-pendente, 1) : tipo === 'SOBRA' ? Math.max(pendente, 1) : 1;
  const [quantidade, setQuantidade] = useState(null);
  const [observacao, setObservacao] = useState('');
  const [etiqueta, setEtiqueta] = useState('');
  const [tipoAvaria, setTipoAvaria] = useState('');
  const qtd = quantidade ?? String(sugestao);

  async function registrar(e) {
    e.preventDefault();
    const r = await executar(() => registrarDivergencia(token, desova.id, {
      loteId: lote.id, tipo, quantidade: Number(qtd), observacao, ...(tipo === 'AVARIA' ? { tipoAvaria, etiqueta } : {}),
    }));
    if (r?.resultado === 'ALLOW') { setQuantidade(null); setObservacao(''); setEtiqueta(''); setTipoAvaria(''); }
  }
  async function etiquetaExtra() {
    const r = await executar(() => gerarEtiqueta(token, desova.id, { loteId: lote.id, volumes: Number(qtd) }));
    if (r?.resultado === 'ALLOW') onImprimir((e) => e.etiqueta === r.etiqueta);
  }
  return (
    <form className="dsv-form" onSubmit={registrar}>
      <div className="dsv-alternar" role="group" aria-label="Tipo de ocorrência">
        {Object.entries(NOMES).map(([v, r]) => <button key={v} type="button" aria-pressed={tipo === v} onClick={() => { setTipo(v); setQuantidade(null); }}>{r}</button>)}
      </div>
      {tipo === 'AVARIA' && (
        <>
          <Campo rotulo="Tipo de avaria"><select className="usr-input" required value={tipoAvaria} onChange={(e) => setTipoAvaria(e.target.value)}><option value="">Escolha</option>{AVARIAS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></Campo>
          <Campo rotulo="Etiqueta do volume avariado" required autoCapitalize="characters" placeholder="Bipe a etiqueta" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} />
        </>
      )}
      <Campo rotulo="Volumes" type="number" min="1" required value={qtd} onChange={(e) => setQuantidade(e.target.value)} />
      <Campo rotulo={tipo === 'AVARIA' ? 'Descrição da avaria' : 'Observação (opcional)'} required={tipo === 'AVARIA'} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
      {tipo === 'AVARIA' && <FotoCampo token={token} desova={desova} tipo="AVARIA" loteId={lote.id} rotulo="avaria" onFeito={recarregar} onErro={onErro} />}
      {tipo === 'SOBRA' && <button type="button" className="usr-btn usr-btn--secundario" onClick={etiquetaExtra}>Gerar etiqueta extra</button>}
      {tipo === 'SOBRA' && <p className="dsv-nota">Use uma etiqueta que sobrou ou gere uma extra. Ao bipar, confirme como sobra: o registro é feito na hora.</p>}
      <button type="submit" className="usr-btn usr-btn--primario">Registrar {NOMES[tipo].toLowerCase()}</button>
    </form>
  );
}

function EtiquetasDoBl({ token, desova, lote, coordenacao, executar, onImprimir }) {
  const etiquetas = desova.etiquetas.filter((e) => e.loteId === lote.id && e.status !== 'CANCELADA');
  function cancelar(e) {
    if (window.confirm(`Cancelar a etiqueta ${e.etiqueta}? Ela não poderá mais ser usada.`)) executar(() => cancelarEtiqueta(token, desova.id, e.etiqueta));
  }
  return (
    <details>
      <summary>Etiquetas ({lote.conferidas} de {lote.etiquetas} bipadas)</summary>
      <ul className="dsv-lista">
        {etiquetas.map((e) => (
          <li key={e.etiqueta}>
            <span><b className="dsv-codigo">{e.etiqueta}</b><small>{e.volumes} vol. · {e.aguardaConferencia ? 'Falta bipar' : 'Conferida'}{e.travas > 0 ? ' · Travada' : ''}</small></span>
            <span className="usr-acoes">
              <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onImprimir((x) => x.etiqueta === e.etiqueta)}>Imprimir</button>
              {(coordenacao || (e.aguardaConferencia && e.travas === 0)) && <button type="button" className="usr-btn usr-btn--perigo" onClick={() => cancelar(e)}>Cancelar</button>}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function BlEmConferencia(props) {
  const { token, desova, lote, aberto, onAlternar, executar } = props;
  const registros = desova.divergencias.filter((d) => d.houseBl === lote.houseBl);
  return (
    <article className="usr-card dsv-bl">
      <button type="button" className="dsv-bl__topo" aria-expanded={aberto} onClick={onAlternar}>
        <span className="dsv-item__linha"><strong className="dsv-codigo">{lote.lote}</strong><strong>{lote.contado}/{lote.declarado}</strong></span>
        <span className="dsv-item__linha"><span>BL {lote.houseBl}</span><span className={`usr-badge ${lote.conferido ? 'usr-badge--ativo' : 'usr-badge--pendente'}`}>{lote.conferido ? 'Conferido' : lote.diferenca > 0 ? `Passou ${lote.diferenca}` : `Faltam ${-lote.diferenca}`}</span></span>
        <progress max={lote.declarado} value={Math.min(lote.contado, lote.declarado)}>{lote.contado}</progress>
      </button>
      {registros.map((d) => (
        <div key={d.id} className="dsv-item__linha dsv-registro">
          <span><b>{NOMES[d.tipo]}: {d.quantidade}</b>{d.etiqueta ? ` · ${d.etiqueta}` : ''}{d.observacao ? ` · ${d.observacao}` : ''}</span>
          <button type="button" className="usr-btn usr-btn--secundario" onClick={() => executar(() => cancelarDivergencia(token, desova.id, d.id))}>Desfazer</button>
        </div>
      ))}
      {aberto && <><EtiquetasDoBl {...props} /><Ocorrencia {...props} /></>}
    </article>
  );
}

// Etiqueta bipada: mostra de qual BL e lote ela é e pede a quantidade. Enter confirma.
function RegistrarVolume({ etiqueta, lote, onRegistrar, onCancelar }) {
  const [quantidade, setQuantidade] = useState(String(etiqueta.volumes));
  const [erro, setErro] = useState('');
  const n = Number(quantidade);
  const mudar = (valor) => { setQuantidade(String(Math.max(valor, 1))); setErro(''); };
  function enviar(e) {
    e.preventDefault();
    if (!/^[0-9]{1,4}$/.test(quantidade) || n < 1) {
      setQuantidade(String(etiqueta.volumes));
      setErro(`Registre a etiqueta ${etiqueta.etiqueta} antes de bipar outra.`);
      return;
    }
    const excesso = lote.contado + n - lote.declarado;
    if (excesso > 0 && !window.confirm(`O BL ${lote.houseBl} passa do manifestado em ${excesso} volume(s). Registrar como sobra?`)) return;
    onRegistrar(n, excesso > 0);
  }
  return (
    <form className="usr-card dsv-form dsv-registrar" onSubmit={enviar}>
      <strong className="dsv-codigo">{etiqueta.etiqueta}</strong>
      <div className="dsv-lacres">
        <div><small>Lote</small><strong className="dsv-codigo">{lote.lote}</strong></div>
        <div><small>BL</small><strong className="dsv-codigo">{lote.houseBl}</strong></div>
      </div>
      <p className="dsv-bl__sub">{[lote.consignatario, lote.mercadoria, lote.marcas].filter(Boolean).join(' · ')}</p>
      <label className="usr-field">Volumes amarrados nesta etiqueta (faltam {Math.max(lote.declarado - lote.contado, 0)})
        <span className="dsv-quantidade">
          <button type="button" className="usr-btn usr-btn--secundario" aria-label="Diminuir" onClick={() => mudar(n - 1)}>−</button>
          <input className="usr-input" inputMode="numeric" autoComplete="off" autoFocus onFocus={(e) => e.target.select()} value={quantidade}
            onChange={(e) => { setQuantidade(e.target.value); setErro(''); }} />
          <button type="button" className="usr-btn usr-btn--secundario" aria-label="Aumentar" onClick={() => mudar(n + 1)}>+</button>
        </span>
      </label>
      {erro && <p className="usr-aviso usr-aviso--erro" role="alert">{erro}</p>}
      <div className="usr-acoes dsv-botoes">
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button>
        <button type="submit" className="usr-btn usr-btn--primario">Registrar volume</button>
      </div>
    </form>
  );
}

export function EtapaConferencia({ token, desova, coordenacao, executar, recarregar, onErro, onImprimir, onAvancar, pausado }) {
  const [codigo, setCodigo] = useState('');
  const [bipada, setBipada] = useState(null);
  const [ultima, setUltima] = useState('');
  const [aberto, setAberto] = useState(null);
  const campo = useRef(null);
  const enviando = useRef(false);
  const contado = desova.lotes.reduce((a, l) => a + l.contado, 0);
  const declarado = desova.lotes.reduce((a, l) => a + l.declarado, 0);
  // Depois de cada registro (e ao fechar o aviso de negado) o cursor volta para o campo de bipagem.
  useEffect(() => { if (!pausado && !bipada) campo.current?.focus(); }, [pausado, bipada]);

  async function registrar(etiqueta, volumes, sobra = false) {
    if (enviando.current) return;
    enviando.current = true;
    const r = await executar(() => conferirEtiqueta(token, desova.id, { etiqueta, volumes, sobra }));
    enviando.current = false;
    setBipada(null);
    if (r?.resultado === 'ALLOW') setUltima(r.mensagem);
  }
  function bipar(e) {
    e.preventDefault();
    const lido = codigo.trim().toUpperCase();
    if (!lido) return;
    setCodigo('');
    setUltima('');
    const etiqueta = desova.etiquetas.find((x) => x.etiqueta === lido && x.status !== 'CANCELADA' && x.aguardaConferencia);
    if (etiqueta) setBipada(etiqueta);
    else registrar(lido, null); // Não serve para esta desova: o servidor responde com o motivo.
  }

  return (
    <>
      {bipada
        ? <RegistrarVolume key={bipada.etiqueta} etiqueta={bipada} lote={desova.lotes.find((l) => l.id === bipada.loteId)} onRegistrar={(n, sobra) => registrar(bipada.etiqueta, n, sobra)} onCancelar={() => setBipada(null)} />
        : (
          <form className="dsv-bipar" onSubmit={bipar}>
            <input ref={campo} className="usr-input dsv-bipe" aria-label="Etiqueta do volume" placeholder="Bipe a etiqueta do volume" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              value={codigo} onChange={(e) => setCodigo(e.target.value)} />
            <strong>{contado} de {declarado} volumes</strong>
            <p className="dsv-ultima" role="status">{ultima}</p>
          </form>
        )}
      <p className="dsv-nota">Toque no BL para registrar falta, sobra ou avaria.</p>
      {desova.lotes.map((l) => (
        <BlEmConferencia key={l.id} token={token} desova={desova} lote={l} aberto={aberto === l.id} onAlternar={() => setAberto(aberto === l.id ? null : l.id)}
          coordenacao={coordenacao} executar={executar} recarregar={recarregar} onErro={onErro} onImprimir={onImprimir} />
      ))}
      <section className="usr-card"><FotoCampo token={token} desova={desova} tipo="CARGA" rotulo="carga" onFeito={recarregar} onErro={onErro} /></section>
      {desova.lotes.every((l) => l.conferido) && (
        <div className="dsv-rodape"><button type="button" className="usr-btn usr-btn--primario" onClick={onAvancar}>Ir para a vistoria do contêiner</button></div>
      )}
    </>
  );
}
