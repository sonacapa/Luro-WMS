// Partes comuns das telas de desova: textos de status, campo de formulário e foto gravada no servidor.
import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client.js';
import { enviarFoto, lerFoto } from '../../api/desova.js';

export const STATUS = {
  AGUARDANDO_LACRE: 'Aguardando lacre', LACRE_DIVERGENTE: 'Lacre divergente', EM_ANDAMENTO: 'Em andamento', FECHADA: 'Fechada',
};
export const COORDENACAO = ['COORDENADOR', 'ADMIN'];
const LADO_MAXIMO_FOTO = 1280;
const QUALIDADE_JPEG = 0.7;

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

// Reduz a foto da câmera antes de enviar (rede do galpão) e converte para JPEG.
export async function reduzirFoto(arquivo) {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, LADO_MAXIMO_FOTO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Foto inválida'))), 'image/jpeg', QUALIDADE_JPEG);
  });
}

// `ler` busca a imagem; sem ele, é uma foto da desova.
export function Miniatura({ token, desovaId, foto, ler = lerFoto }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let endereco = null; let ativo = true;
    ler(token, desovaId, foto.id).then((blob) => {
      if (!ativo) return;
      endereco = URL.createObjectURL(blob);
      setUrl(endereco);
    }).catch(() => {});
    return () => { ativo = false; if (endereco) URL.revokeObjectURL(endereco); };
  }, [token, desovaId, foto.id, ler]);
  const legenda = `Foto de ${foto.tiradaPor}, ${quando(foto.tiradaEm)}`;
  return url
    ? <a href={url} target="_blank" rel="noreferrer" title={legenda}><img className="dsv-miniatura" src={url} alt={legenda} /></a>
    : <span className="dsv-miniatura" aria-label={legenda} />;
}

// Foto escolhida antes de gravar a ficha: fica na tela e só é enviada depois do registro.
export function EscolherFoto({ rotulo, foto, onFoto, onErro }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!foto) { setUrl(null); return undefined; }
    const endereco = URL.createObjectURL(foto);
    setUrl(endereco);
    return () => URL.revokeObjectURL(endereco);
  }, [foto]);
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
      onFeito(await enviarFoto(token, desova.id, { tipo, loteId, etiqueta, nota }, await reduzirFoto(arquivo)));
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
