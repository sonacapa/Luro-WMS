// Partes comuns das telas de desova: textos de status, campo de formulário e foto gravada no servidor.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client.js';
import { enviarFoto, lerFoto } from '../../api/desova.js';
import { reduzirFoto, tamanhoDoTipo } from '../../utils/foto.js';
import '../../styles/dialogo.css';

export const STATUS = {
  AGUARDANDO_LACRE: 'Aguardando lacre', LACRE_DIVERGENTE: 'Lacre divergente', EM_ANDAMENTO: 'Em andamento', FECHADA: 'Fechada',
};
export const COORDENACAO = ['COORDENADOR', 'ADMIN'];

export const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
export const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export const kg = (n) => (n ? `${n.toLocaleString('pt-BR')} kg` : null);
export const faltaEtiquetar = (l) => Math.max(l.declarado - l.faltas - l.etiquetado, 0);

export function SeloStatus({ status }) {
  const classe = { LACRE_DIVERGENTE: 'usr-badge--pendente', FECHADA: 'usr-badge--inativo' }[status] ?? 'usr-badge--ativo';
  return <span className={`usr-badge ${classe}`}>{STATUS[status] ?? status}</span>;
}

export function Campo({ rotulo, className = '', children, ...props }) {
  return (
    <label className={`usr-field ${className}`}>{rotulo}
      {children ?? <input className="usr-input" autoComplete="off" {...props} />}
    </label>
  );
}

// Lista de dados do manifesto. Campo não informado aparece com traço, para o conferente saber que falta.
export function Dados({ itens }) {
  return (
    <dl className="dsv-dados">
      {itens.map(([rotulo, valor]) => <div key={rotulo}><dt>{rotulo}</dt><dd>{valor || '—'}</dd></div>)}
    </dl>
  );
}

// Miniaturas já baixadas nesta sessão: trocar de etapa não busca tudo de novo.
const MAX_MINIATURAS = 300;
const miniaturas = new Map();
async function miniaturaDe(foto, buscar) {
  if (foto.miniatura) return foto.miniatura;
  if (!miniaturas.has(foto.id)) {
    const blob = await buscar();
    if (miniaturas.size >= MAX_MINIATURAS) miniaturas.delete(miniaturas.keys().next().value);
    miniaturas.set(foto.id, blob);
  }
  return miniaturas.get(foto.id);
}

function useUrl(blob) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return undefined; }
    const endereco = URL.createObjectURL(blob);
    setUrl(endereco);
    return () => URL.revokeObjectURL(endereco);
  }, [blob]);
  return url;
}

function FotoAmpliada({ blob, legenda, onFechar }) {
  const url = useUrl(blob);
  const dialogo = useRef(null);
  useEffect(() => { const el = dialogo.current; el.showModal(); return () => el.close(); }, []);
  return (
    <dialog ref={dialogo} className="dlg dsv-ampliada" aria-label={legenda} onCancel={(e) => { e.preventDefault(); onFechar(); }}>
      {url && <img src={url} alt={legenda} />}
      <p>{legenda}</p>
      <div className="dlg__botoes"><button type="button" className="dlg__confirmar" onClick={onFechar}>Fechar</button></div>
    </dialog>
  );
}

// A lista mostra só a miniatura; a foto inteira é baixada ao tocar. `ler` busca a imagem; sem ele, é uma foto da desova.
export function Miniatura({ token, desovaId, foto, ler = lerFoto }) {
  const [blob, setBlob] = useState(null);
  const [inteira, setInteira] = useState(null);
  const [falhou, setFalhou] = useState(false);
  const url = useUrl(blob);
  useEffect(() => {
    let ativo = true;
    miniaturaDe(foto, () => ler(token, desovaId, foto.id, true)).then((b) => ativo && setBlob(b)).catch(() => ativo && setFalhou(true));
    return () => { ativo = false; };
  }, [token, desovaId, foto, ler]);
  const legenda = `Foto de ${foto.tiradaPor}, ${quando(foto.tiradaEm)}`;
  async function ampliar() {
    try { setInteira(await ler(token, desovaId, foto.id, false)); setFalhou(false); } catch { setFalhou(true); }
  }
  return (
    <>
      <button type="button" className="dsv-miniatura" title={legenda} aria-label={`Ampliar: ${legenda}`} onClick={ampliar}>{url ? <img src={url} alt="" /> : falhou ? '!' : ''}</button>
      {inteira && <FotoAmpliada blob={inteira} legenda={legenda} onFechar={() => setInteira(null)} />}
    </>
  );
}

// Foto escolhida antes de gravar a ficha: fica na tela e só é enviada depois do registro.
export function EscolherFoto({ rotulo, foto, onFoto, onErro }) {
  const url = useUrl(foto);
  async function escolher(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    try { onFoto(await reduzirFoto(arquivo)); } catch { onErro('Não foi possível ler a foto. Tire outra.'); }
  }
  return (
    <div className="dsv-foto">
      <label className="usr-btn usr-btn--secundario dsv-foto__botao">{foto ? 'Trocar foto' : rotulo}
        <input type="file" accept="image/*" capture="environment" onChange={escolher} />
      </label>
      {url && <img className="dsv-miniatura" src={url} alt="Foto escolhida" />}
    </div>
  );
}

export function FotoCampo({ token, desova, tipo, loteId, etiqueta, nota, rotulo, somenteLeitura, semLista = false, onFeito, onErro }) {
  const [enviando, setEnviando] = useState(false);
  const fotos = desova.fotos.filter((f) => f.tipo === tipo && (!loteId || f.loteId === loteId) && (!etiqueta || f.etiqueta === etiqueta));
  async function escolher(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    setEnviando(true);
    try {
      onFeito(await enviarFoto(token, desova.id, { tipo, loteId, etiqueta, nota }, await reduzirFoto(arquivo, tamanhoDoTipo(tipo))));
    } catch (error) {
      onErro(error instanceof ApiError ? error.message : 'Não foi possível ler a foto. Tire outra.');
    } finally { setEnviando(false); }
  }
  return (
    <div className="dsv-foto">
      {!somenteLeitura && (
        <label className="usr-btn usr-btn--secundario dsv-foto__botao">
          {enviando ? 'Enviando…' : `${fotos.length ? 'Outra foto' : 'Tirar foto'}${rotulo ? `: ${rotulo}` : ''}`}
          <input type="file" accept="image/*" capture="environment" disabled={enviando} onChange={escolher} />
        </label>
      )}
      {!semLista && fotos.map((f) => <Miniatura key={f.id} token={token} desovaId={desova.id} foto={f} />)}
    </div>
  );
}
