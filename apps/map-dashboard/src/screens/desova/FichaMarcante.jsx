// Ficha do marcante: depois de bipar, o conferente aponta a embalagem e a quantidade. A situação já vem em Normal
// (veio tudo); os campos extras só aparecem quando ele aponta falta, avaria, sobra ou divergência.
import { AvisoCentral, confirmar } from '../../components/Dialogo.jsx';
import { useState } from 'react';
import { Campo, EscolherFoto } from './comum.jsx';

export const EMBALAGENS = [
  ['CAIXA', 'Caixa'], ['PALETE', 'Palete'], ['CAIXA_MADEIRA', 'Caixa madeira'], ['PALETE_MADEIRA', 'Palete madeira'], ['TAMBOR', 'Tambor'], ['SACO', 'Saco'],
  ['FARDO', 'Fardo'], ['ENGRADADO', 'Engradado'], ['BOBINA', 'Bobina'], ['ROLO', 'Rolo'], ['OUTRA', 'Outra'],
];
export const NOME_EMBALAGEM = Object.fromEntries(EMBALAGENS);
const PLURAL = { CAIXA: 'caixas', PALETE: 'paletes', CAIXA_MADEIRA: 'caixas de madeira', PALETE_MADEIRA: 'paletes de madeira', TAMBOR: 'tambores', SACO: 'sacos', FARDO: 'fardos', ENGRADADO: 'engradados', BOBINA: 'bobinas', ROLO: 'rolos' };
export const contarEmbalagem = (n, especie) => `${n} ${n === 1 ? (NOME_EMBALAGEM[especie] ?? especie).toLowerCase() : PLURAL[especie] ?? 'volumes'}`;
export const AVARIAS = [['AMASSADA', 'Amassada'], ['MOLHADA', 'Molhada'], ['RASGADA', 'Rasgada ou rompida'], ['CONTAMINADA', 'Contaminada'], ['OUTRA', 'Outra']];
const SITUACOES = [['NORMAL', 'Normal'], ['FALTA', 'Falta'], ['AVARIA', 'Avaria'], ['SOBRA', 'Sobra'], ['DIVERGENCIA', 'Divergência']];
export const PEDIDOS = [['DESPACHANTE', 'Solicitar despachante'], ['PACKING_LIST_BL', 'Solicitar packing list ou BL']];
export const NOME_PEDIDO = { DESPACHANTE: 'Despachante', PACKING_LIST_BL: 'Packing list ou BL' };
export const AVARIA_VAZIA = { tipoAvaria: '', peso: '', comprimento: '', largura: '', altura: '' };

function Opcoes({ rotulo, opcoes, valor, onEscolher, classe = '' }) {
  return (
    <div className={`dsv-opcoes ${classe}`} role="group" aria-label={rotulo}>
      {opcoes.map(([v, r]) => <button key={v} type="button" aria-pressed={valor === v} onClick={() => onEscolher(v)}>{r}</button>)}
    </div>
  );
}

export function CamposMedida({ valor, onMudar, obrigatorio = false }) {
  const campo = (c) => ({ type: 'number', inputMode: 'decimal', step: 'any', min: '0', required: obrigatorio, value: valor[c], onChange: (e) => onMudar({ ...valor, [c]: e.target.value }) });
  return (
    <div className="dsv-medidas">
      <Campo rotulo="Peso (kg)" {...campo('peso')} />
      <Campo rotulo="Compr. (cm)" {...campo('comprimento')} />
      <Campo rotulo="Largura (cm)" {...campo('largura')} />
      <Campo rotulo="Altura (cm)" {...campo('altura')} />
    </div>
  );
}

export function CamposAvaria({ valor, onMudar, obrigatorio = false }) {
  return (
    <>
      <div className="usr-field">Tipo de avaria<Opcoes rotulo="Tipo de avaria" classe="dsv-opcoes--3" opcoes={AVARIAS} valor={valor.tipoAvaria} onEscolher={(v) => onMudar({ ...valor, tipoAvaria: v })} /></div>
      <CamposMedida valor={valor} onMudar={onMudar} obrigatorio={obrigatorio} />
      {!obrigatorio && <p className="dsv-nota">Sem balança agora? Complete depois no BL. A carga avariada só vai para a quadra com foto, motivo, peso e medidas.</p>}
    </>
  );
}

function Quantidade({ rotulo, valor, minimo = 1, foco, onMudar }) {
  const n = Number(valor);
  const passo = (v) => onMudar(String(Math.max(v, minimo)));
  return (
    <label className="usr-field">{rotulo}
      <span className="dsv-quantidade">
        <button type="button" className="usr-btn usr-btn--secundario" aria-label="Diminuir" onClick={() => passo(n - 1)}>−</button>
        <input className="usr-input" inputMode="numeric" autoComplete="off" autoFocus={foco} onFocus={(e) => e.target.select()} value={valor} onChange={(e) => onMudar(e.target.value)} />
        <button type="button" className="usr-btn usr-btn--secundario" aria-label="Aumentar" onClick={() => passo(n + 1)}>+</button>
      </span>
    </label>
  );
}

const inteiro = (t, minimo) => /^[0-9]{1,4}$/.test(t) && Number(t) >= minimo;

export function FichaMarcante({ etiqueta, lote, onRegistrar, onCancelar }) {
  const [embalagem, setEmbalagem] = useState('');
  const [quantidade, setQuantidade] = useState(String(etiqueta.volumes));
  const [situacao, setSituacao] = useState('NORMAL');
  const [faltam, setFaltam] = useState('1');
  const [avariados, setAvariados] = useState(null);
  const [avaria, setAvaria] = useState(AVARIA_VAZIA);
  const [observacao, setObservacao] = useState('');
  const [naoIdentificada, setNaoIdentificada] = useState(false);
  const [pedido, setPedido] = useState('');
  const [foto, setFoto] = useState(null);
  const [erro, setErro] = useState('');

  const falta = situacao === 'FALTA';
  const vieram = falta ? Math.max(etiqueta.volumes - Number(faltam), 0) : Number(quantidade);
  const nadaVeio = falta && inteiro(faltam, 1) && vieram === 0;
  const comAvaria = situacao === 'AVARIA';
  const pedeAjuda = naoIdentificada && !nadaVeio;
  const pedeFoto = comAvaria || pedeAjuda;
  const descricaoObrigatoria = situacao === 'DIVERGENCIA' || pedeAjuda || comAvaria;

  function problema() {
    // Leitor que bipa outra etiqueta com a ficha aberta escreve o código no campo de quantidade.
    if (!falta && !inteiro(quantidade, 1)) { setQuantidade(String(etiqueta.volumes)); return `Registre a etiqueta ${etiqueta.etiqueta} antes de bipar outra.`; }
    if (falta && !inteiro(faltam, 1)) { setFaltam('1'); return 'Informe quantos volumes faltaram.'; }
    if (falta && Number(faltam) > etiqueta.volumes) return `Esta etiqueta é de ${etiqueta.volumes} volume(s). Se faltaram mais, registre a falta no BL.`;
    if (!nadaVeio && !embalagem) return 'Aponte o tipo de embalagem.';
    if (comAvaria && avariados !== null && (!inteiro(avariados, 1) || Number(avariados) > vieram)) return `Informe de 1 a ${vieram} volume(s) avariado(s).`;
    if (comAvaria && !avaria.tipoAvaria) return 'Escolha o tipo de avaria.';
    if (pedeAjuda && !pedido) return 'Escolha o que solicitar.';
    if (pedeFoto && !foto) return 'Tire a foto da carga antes de registrar.';
    return null;
  }
  async function enviar(e) {
    e.preventDefault();
    const motivo = problema();
    if (motivo) { setErro(motivo); return; }
    const excesso = lote.contado + vieram - lote.declarado;
    if (excesso > 0 && situacao !== 'SOBRA' && !(await confirmar(`O BL ${lote.houseBl} passa do manifestado em ${excesso} volume(s). Registrar como sobra?`))) return;
    onRegistrar({
      etiqueta: etiqueta.etiqueta, embalagem: nadaVeio ? undefined : embalagem, situacao, volumes: vieram, sobra: excesso > 0, observacao,
      ...(falta ? { faltam: Number(faltam) } : {}), ...(comAvaria ? { ...avaria, avariados: Number(avariados ?? vieram) } : {}), ...(pedeAjuda ? { solicitacao: pedido } : {}),
    }, { AVARIA: comAvaria ? foto : null, IDENTIFICACAO: pedeAjuda ? foto : null });
  }

  return (
    <form className="usr-card dsv-form dsv-registrar" onSubmit={enviar} onChange={() => setErro('')}>
      <div><strong className="dsv-codigo dsv-marcante">{etiqueta.etiqueta}</strong><p className="dsv-nota">{[`Lote ${lote.lote}`, `BL ${lote.houseBl}`, lote.consignatario, lote.mercadoria, lote.marcas].filter(Boolean).join(', ')}</p></div>
      {lote.imo && <p className="usr-aviso usr-aviso--erro">Carga perigosa: classe IMO {lote.imo}</p>}
      {!nadaVeio && <div className="usr-field">Embalagem<Opcoes rotulo="Embalagem" classe="dsv-opcoes--4" opcoes={EMBALAGENS} valor={embalagem} onEscolher={(v) => { setEmbalagem(v); setErro(''); }} /></div>}
      {!falta && <Quantidade rotulo={`Volumes nesta etiqueta (faltam ${Math.max(lote.declarado - lote.contado, 0)} no BL)`} valor={quantidade} onMudar={(v) => { setQuantidade(v); setErro(''); }} />}
      <div className="usr-field">Situação<Opcoes rotulo="Situação da carga" classe="dsv-opcoes--5" opcoes={SITUACOES} valor={situacao} onEscolher={(v) => { setSituacao(v); setErro(''); }} /></div>
      {falta && <Quantidade rotulo={`Quantos faltaram (a etiqueta é de ${etiqueta.volumes})`} valor={faltam} onMudar={(v) => { setFaltam(v); setErro(''); }} />}
      {falta && <p className="dsv-nota">{nadaVeio ? 'Nenhum volume desta etiqueta veio: ela será cancelada.' : `Vieram ${vieram} volume(s).`}</p>}
      {comAvaria && vieram > 1 && <Quantidade rotulo="Volumes avariados" valor={avariados ?? String(vieram)} onMudar={(v) => { setAvariados(v); setErro(''); }} />}
      {comAvaria && Number(avariados ?? vieram) < vieram && <p className="dsv-nota">Os avariados recebem outra etiqueta, travada. O restante segue normal.</p>}
      {comAvaria && <CamposAvaria valor={avaria} onMudar={setAvaria} />}
      {!nadaVeio && (
        <div className="dsv-opcoes"><button type="button" aria-pressed={naoIdentificada} onClick={() => setNaoIdentificada(!naoIdentificada)}>Não consegui identificar a carga</button></div>
      )}
      {pedeAjuda && <Opcoes rotulo="O que solicitar" opcoes={PEDIDOS} valor={pedido} onEscolher={(v) => { setPedido(v); setErro(''); }} />}
      {pedeAjuda && <p className="dsv-nota">O lote {lote.lote} fica pendente até regularizar. A carga pode ser armazenada, mas não sai.</p>}
      {(descricaoObrigatoria || situacao !== 'NORMAL') && (
        <Campo rotulo={situacao === 'DIVERGENCIA' ? 'O que está diferente do manifesto' : comAvaria ? 'Motivo da avaria' : descricaoObrigatoria ? 'Descreva o que encontrou' : 'Observação (opcional)'}
          required={descricaoObrigatoria} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
      )}
      {pedeFoto && <EscolherFoto rotulo={comAvaria ? 'Tirar foto da avaria' : 'Tirar foto da carga'} foto={foto} onFoto={(f) => { setFoto(f); setErro(''); }} onErro={setErro} />}
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
      <div className="dsv-rodape dsv-rodape--ficha">
        <button type="submit" className="usr-btn usr-btn--primario">Confirmar etiqueta</button>
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}
