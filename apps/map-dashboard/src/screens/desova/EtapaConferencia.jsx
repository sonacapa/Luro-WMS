// Etapa 3: foto da desova, bipar o marcante colado e preencher a ficha (embalagem, quantidade e situação).
// Só depois de registrada a etiqueta pode ser armazenada, na opção Endereçar do coletor.
import { useEffect, useRef, useState } from 'react';
import { cancelarDivergencia, cancelarEtiqueta, conferirEtiqueta, enviarFoto, gerarEtiqueta, medirAvaria, registrarDivergencia } from '../../api/desova.js';
import { confirmar } from '../../components/Dialogo.jsx';
import { Progresso } from '../../components/Pecas.jsx';
import { Campo, FotoCampo, mensagem } from './comum.jsx';
import { FotosDesova, fotoQueFalta, temFotoVazio } from './FotosDesova.jsx';
import { ListaBls, SeloBl, blTerminado } from './ListaBls.jsx';
import { useLeitor } from '../coletor/leitor.js';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { AVARIA_VAZIA, CamposAvaria, CamposMedida, FichaMarcante, NOME_EMBALAGEM, NOME_PEDIDO } from './FichaMarcante.jsx';

const NOMES = { FALTA: 'Falta', SOBRA: 'Sobra', AVARIA: 'Avaria' };
const NOME_OCORRENCIA = { ...NOMES, DIVERGENCIA: 'Divergência' };

function Ocorrencia({ token, desova, lote, executar, onImprimir, onErro }) {
  const [tipo, setTipo] = useState('FALTA');
  const pendente = lote.diferenca - (lote.sobras - lote.faltas);
  const sugestao = tipo === 'FALTA' ? Math.max(-pendente, 1) : tipo === 'SOBRA' ? Math.max(pendente, 1) : 1;
  const [quantidade, setQuantidade] = useState(null);
  const [observacao, setObservacao] = useState('');
  const [etiqueta, setEtiqueta] = useState('');
  const [avaria, setAvaria] = useState(AVARIA_VAZIA);
  const qtd = quantidade ?? String(sugestao);

  async function registrar(e) {
    e.preventDefault();
    if (tipo === 'AVARIA' && !avaria.tipoAvaria) { onErro('Escolha o tipo de avaria.'); return; }
    const r = await executar(() => registrarDivergencia(token, desova.id, {
      loteId: lote.id, tipo, quantidade: Number(qtd), observacao, ...(tipo === 'AVARIA' ? { ...avaria, etiqueta } : {}),
    }));
    if (r?.resultado === 'ALLOW') { setQuantidade(null); setObservacao(''); setEtiqueta(''); setAvaria(AVARIA_VAZIA); }
    if (r?.etiquetaNova) onImprimir((x) => x.etiqueta === r.etiquetaAvariada);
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
          <Campo rotulo="Etiqueta do volume avariado" required autoCapitalize="characters" placeholder="Bipe a etiqueta" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} />
          <CamposAvaria valor={avaria} onMudar={setAvaria} />
        </>
      )}
      <Campo rotulo="Volumes" type="number" min="1" required value={qtd} onChange={(e) => setQuantidade(e.target.value)} />
      <Campo rotulo={tipo === 'AVARIA' ? 'Motivo da avaria' : 'Observação (opcional)'} required={tipo === 'AVARIA'} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
      {tipo === 'AVARIA' && <p className="dsv-nota">Depois de registrar, tire a foto na lista de ocorrências do BL.</p>}
      {tipo === 'SOBRA' && <button type="button" className="usr-btn usr-btn--secundario" onClick={etiquetaExtra}>Gerar etiqueta extra</button>}
      {tipo === 'SOBRA' && <p className="dsv-nota">Use uma etiqueta que sobrou ou gere uma extra. Ao bipar, confirme como sobra: o registro é feito na hora.</p>}
      <button type="submit" className="usr-btn usr-btn--primario">Registrar {NOMES[tipo].toLowerCase()}</button>
    </form>
  );
}

function EtiquetasDoBl({ token, desova, lote, coordenacao, executar, onImprimir }) {
  const etiquetas = desova.etiquetas.filter((e) => e.loteId === lote.id && e.status !== 'CANCELADA');
  async function cancelar(e) {
    if (await confirmar(`Cancelar a etiqueta ${e.etiqueta}? Ela não poderá mais ser usada.`)) executar(() => cancelarEtiqueta(token, desova.id, e.etiqueta));
  }
  return (
    <details>
      <summary>Etiquetas ({lote.conferidas} de {lote.etiquetas} bipadas)</summary>
      <ul className="dsv-lista">
        {etiquetas.map((e) => (
          <li key={e.etiqueta}>
            <span><b className="dsv-codigo">{e.etiqueta}</b><small>{e.volumes} vol.{e.embalagem ? ` · ${NOME_EMBALAGEM[e.embalagem] ?? e.embalagem}` : ''} · {e.aguardaConferencia ? 'Falta bipar' : 'Conferida'}{e.travas > 0 ? ' · Travada' : ''}</small></span>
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

// Avaria: mostra o que já foi medido e deixa completar peso, medidas e foto antes do fechamento.
function AvariaRegistrada({ token, desova, registro, executar, onFoto, onErro }) {
  const [medidas, setMedidas] = useState({ peso: registro.peso ?? '', comprimento: registro.comprimento ?? '', largura: registro.largura ?? '', altura: registro.altura ?? '' });
  const semFoto = !desova.fotos.some((f) => f.tipo === 'AVARIA' && f.etiqueta === registro.etiqueta);
  const semMedida = [registro.peso, registro.comprimento, registro.largura, registro.altura].some((v) => v === null);
  return (
    <>
      {semMedida ? (
        <form className="dsv-form" onSubmit={(e) => { e.preventDefault(); executar(() => medirAvaria(token, desova.id, registro.id, medidas)); }}>
          <CamposMedida valor={medidas} onMudar={setMedidas} obrigatorio />
          <button type="submit" className="usr-btn usr-btn--secundario">Salvar peso e medidas</button>
        </form>
      ) : <p className="dsv-bl__sub">{registro.peso} kg · {registro.comprimento} × {registro.largura} × {registro.altura} cm</p>}
      {semFoto && <p className="dsv-nota dsv-erro">Falta a foto da avaria.</p>}
      <FotoCampo token={token} desova={desova} tipo="AVARIA" etiqueta={registro.etiqueta} rotulo="avaria" onFeito={onFoto} onErro={onErro} />
    </>
  );
}

// Detalhes de um BL: situação, ocorrências, foto da carga, etiquetas e registro de falta, sobra ou avaria.
function DetalheBl(props) {
  const { token, desova, lote, executar, coordenacao, onFoto, onErro } = props;
  const semFoto = lote.conferidas > 0 && !desova.fotos.some((f) => f.tipo === 'CARGA' && f.loteId === lote.id);
  const registros = desova.divergencias.filter((d) => d.houseBl === lote.houseBl);
  return (
    <article className="usr-card dsv-bl">
      <div className="dsv-bl__topo">
        <span className="dsv-item__linha"><strong className="dsv-codigo">{lote.houseBl}</strong><strong>{lote.contado}/{lote.declarado}</strong></span>
        <span className="dsv-item__linha"><span>Lote {lote.lote}</span><SeloBl desova={desova} lote={lote} /></span>
        <progress max={lote.declarado} value={Math.min(lote.contado, lote.declarado)}>{lote.contado}</progress>
      </div>
      <p className="dsv-bl__sub">{[lote.consignatario, lote.regime, lote.mercadoria, NOME_EMBALAGEM[lote.especie] ?? lote.especie].filter(Boolean).join(' · ')}</p>
      {lote.pendencias.length > 0 && <p className="usr-aviso usr-aviso--erro">Lote pendente: solicitado {lote.pendencias.map((p) => NOME_PEDIDO[p]).join(' e ')}</p>}
      {lote.pendencias.length > 0 && <FotoCampo token={token} desova={desova} tipo="IDENTIFICACAO" loteId={lote.id} rotulo="não identificada" onFeito={onFoto} onErro={onErro} />}
      {semFoto && <p className="dsv-nota dsv-erro">Falta a foto da carga deste BL.</p>}
      {registros.map((d) => (
        <div key={d.id} className="dsv-registro">
        <div className="dsv-item__linha">
          <span><b>{NOME_OCORRENCIA[d.tipo]}: {d.quantidade}</b>{d.etiqueta ? ` · ${d.etiqueta}` : ''}{d.observacao ? ` · ${d.observacao}` : ''}</span>
          {(coordenacao || d.tipo !== 'AVARIA') && <button type="button" className="usr-btn usr-btn--secundario" onClick={async () => { if (await confirmar(`Desfazer o registro de ${NOME_OCORRENCIA[d.tipo].toLowerCase()} de ${d.quantidade} volume(s)?`)) executar(() => cancelarDivergencia(token, desova.id, d.id)); }}>Desfazer</button>}
        </div>
        {d.tipo === 'AVARIA' && d.etiqueta && <AvariaRegistrada {...props} registro={d} />}
        </div>
      ))}
      <FotoCampo token={token} desova={desova} tipo="CARGA" loteId={lote.id} rotulo="carga" onFeito={onFoto} onErro={onErro} />
      <EtiquetasDoBl {...props} />
      <details><summary>Registrar falta, sobra ou avaria</summary><Ocorrencia {...props} /></details>
    </article>
  );
}

export function EtapaConferencia({ token, desova, coordenacao, executar, recarregar, onFoto, onErro, onImprimir, onAvancar, pausado }) {
  const [codigo, setCodigo] = useState('');
  const [bipada, setBipada] = useState(null);
  const [ultima, setUltima] = useState('');
  const [aberto, setAberto] = useState(null);
  const [aba, setAba] = useState('conferir');
  const campo = useRef(null);
  const enviando = useRef(false);
  const contado = desova.lotes.reduce((a, l) => a + l.contado, 0);
  const declarado = desova.lotes.reduce((a, l) => a + l.declarado, 0);
  // Depois de cada registro (e ao fechar o aviso de negado) o cursor volta para o campo de bipagem.
  const comFoto = desova.fotos.some((f) => f.tipo === 'DESOVA');
  useEffect(() => { if (!pausado && !bipada) campo.current?.focus(); }, [pausado, bipada, comFoto]);
  useLeitor(campo);

  // BL que acabou de terminar vai para "Conferidos" e a tela volta para a lista. Aberto já terminado, fica aberto.
  const blAberto = desova.lotes.find((l) => l.id === aberto) ?? null;
  const terminado = blAberto ? blTerminado(desova, blAberto) : null;
  const antes = useRef({ id: null, terminado: null });
  useEffect(() => {
    if (aberto && antes.current.id === aberto && antes.current.terminado === false && terminado) {
      setAberto(null);
      setUltima(`BL ${blAberto.houseBl} conferido.`);
    }
    antes.current = { id: aberto, terminado };
  }, [aberto, terminado, blAberto?.houseBl]);

  // Negado ou sem rede: a ficha continua na tela, preenchida. As fotos vão depois do registro, ligadas à etiqueta certa.
  async function registrar(ficha, fotos = {}) {
    if (enviando.current) return;
    enviando.current = true;
    const r = await executar(() => conferirEtiqueta(token, desova.id, ficha));
    if (r?.resultado === 'ALLOW') {
      setBipada(null);
      setUltima(r.mensagem);
      try {
        if (fotos.AVARIA) await enviarFoto(token, desova.id, { tipo: 'AVARIA', etiqueta: r.etiquetaAvariada }, fotos.AVARIA);
        if (fotos.IDENTIFICACAO) await enviarFoto(token, desova.id, { tipo: 'IDENTIFICACAO', loteId: r.loteId, etiqueta: r.etiqueta }, fotos.IDENTIFICACAO);
        if (fotos.AVARIA || fotos.IDENTIFICACAO) await recarregar();
      } catch (e) { onErro(`O registro foi feito, mas a foto não foi enviada. Tire de novo no BL. ${mensagem(e)}`); }
      if (r.etiquetaNova) onImprimir((x) => x.etiqueta === r.etiquetaAvariada);
    }
    enviando.current = false;
  }
  function bipar(e) {
    e.preventDefault();
    const lido = codigo.trim().toUpperCase();
    if (!lido) return;
    setCodigo('');
    setUltima('');
    const etiqueta = desova.etiquetas.find((x) => x.etiqueta === lido && x.status !== 'CANCELADA' && x.aguardaConferencia);
    if (etiqueta) setBipada(etiqueta);
    else registrar({ etiqueta: lido }); // Não serve para esta desova: o servidor responde com o motivo.
  }

  const conferidos = desova.lotes.filter((l) => blTerminado(desova, l));
  const aConferir = desova.lotes.filter((l) => !blTerminado(desova, l));
  const falta = fotoQueFalta(desova);
  const abas = [['conferir', `A conferir (${aConferir.length})`], ['conferidos', `Conferidos (${conferidos.length})`], ['fotos', `Fotos${falta ? ' !' : ''}`]];

  if (!comFoto) {
    return (
      <section className="usr-card">
        <h2 className="dsv-titulo">Foto da desova</h2>
        <p className="dsv-nota">Fotografe o contêiner cheio antes de coletar o primeiro marcante. Depois, uma foto a cada retirada, até ficar vazio.</p>
        <FotoCampo token={token} desova={desova} tipo="DESOVA" rotulo="desova" onFeito={onFoto} onErro={onErro} />
      </section>
    );
  }
  return (
    <>
      <Progresso feito={contado} total={declarado} texto={`${contado} de ${declarado} volumes conferidos`} />
      {bipada
        ? <FichaMarcante key={bipada.etiqueta} etiqueta={bipada} lote={desova.lotes.find((l) => l.id === bipada.loteId)} onRegistrar={registrar} onCancelar={() => setBipada(null)} />
        : (
          <form className="dsv-bipar" onSubmit={bipar}>
            <input ref={campo} className="usr-input dsv-bipe" aria-label="Etiqueta do volume" placeholder="Bipe o marcante" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              value={codigo} onChange={(e) => setCodigo(e.target.value)} />
            <BotaoCamera campo={campo} />
            <p className="dsv-ultima" role="status">{ultima}</p>
          </form>
        )}
      {!bipada && blAberto && (
        <DetalheBl key={blAberto.id} token={token} desova={desova} lote={blAberto}
          coordenacao={coordenacao} executar={executar} onFoto={onFoto} onErro={onErro} onImprimir={onImprimir} />
      )}
      {!bipada && !blAberto && (
        <>
          <div className="dsv-alternar" role="group" aria-label="BLs e fotos">
            {abas.map(([v, r]) => <button key={v} type="button" aria-pressed={aba === v} onClick={() => setAba(v)}>{r}</button>)}
          </div>
          {falta && aba !== 'fotos' && <button type="button" className="dsv-lembrete" onClick={() => setAba('fotos')}>{falta}</button>}
          {aba === 'conferir' && <ListaBls desova={desova} lotes={aConferir} vazio="Todos os BLs foram conferidos." onAbrir={setAberto} />}
          {aba === 'conferidos' && <ListaBls desova={desova} lotes={conferidos} vazio="Nenhum BL conferido ainda." onAbrir={setAberto} />}
          {aba === 'fotos' && <FotosDesova token={token} desova={desova} onFoto={onFoto} onErro={onErro} />}
        </>
      )}
      {!bipada && desova.lotes.every((l) => l.conferido) && temFotoVazio(desova) && (
        <div className="dsv-rodape"><button type="button" className="usr-btn usr-btn--primario" onClick={onAvancar}>Ir para a vistoria do contêiner</button></div>
      )}
    </>
  );
}
