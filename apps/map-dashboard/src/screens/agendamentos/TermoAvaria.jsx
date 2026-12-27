// Termo de avaria do carregamento: o documento que o motorista recebe e assina. Sem a entrega registrada, o carregamento não fecha.
import { useEffect, useState } from 'react';
import { ApiError, request } from '../../api/client.js';
import { lerFotoAvaria } from '../../api/avarias.js';
import { contarVolumes } from '../../utils/carga.js';
import { useVoltar } from '../../utils/voltar.js';
import { kg } from '../desova/comum.jsx';
import { AVARIAS } from '../desova/FichaMarcante.jsx';
import '../../styles/termo.css';

const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const nomeAvaria = (tipo) => AVARIAS.find(([v]) => v === tipo)?.[1] ?? 'Avaria';

function Foto({ token, caminho }) {
  const [url, setUrl] = useState(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let ativo = true;
    let criada;
    lerFotoAvaria(token, caminho).then((b) => { if (ativo) { criada = URL.createObjectURL(b); setUrl(criada); } }).catch(() => ativo && setFalhou(true));
    return () => { ativo = false; if (criada) URL.revokeObjectURL(criada); };
  }, [token, caminho]);
  return url ? <img src={url} alt="Foto da avaria" /> : <span>{falhou ? 'Foto não carregou' : 'Carregando a foto…'}</span>;
}

function Carga({ token, i, origem }) {
  const dados = [['Lote', i.lote], ['Etiqueta', i.etiqueta], ['BL', i.houseBl], ['Contêiner', i.conteiner], ['Consignatário', i.consignatario], ['Mercadoria', i.mercadoria], ['Volumes na etiqueta', i.volumes && String(i.volumes)]].filter(([, v]) => v);
  return (
    <section className="termo__carga">
      <dl>{dados.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {i.avarias.filter((a) => (a.origem === 'DESOVA') === origem).map((a) => (
        <div key={`${a.origem}-${a.registradaEm}`} className="termo__avaria">
          <p><b>{nomeAvaria(a.tipo)}, {contarVolumes(a.quantidade)}.</b> {a.motivo}</p>
          <p>{[a.peso && `Peso ${kg(a.peso)}`, a.comprimento && a.largura && a.altura && `medidas ${a.comprimento} × ${a.largura} × ${a.altura} cm`].filter(Boolean).join(', ')}</p>
          <p>{origem ? `Identificada na desova${i.conteiner ? ` do contêiner ${i.conteiner}` : ''}` : 'Identificada no armazém'} em {dataHora(a.registradaEm)}, por {a.registradaPor}.</p>
          {a.fotos.length > 0 && <div className="termo__fotos">{a.fotos.map((f) => <Foto key={f} token={token} caminho={f} />)}</div>}
        </div>
      ))}
    </section>
  );
}

export function TermoAvaria({ token, codigo, podeEntregar, onVoltar, onFeito, onErro }) {
  const [t, setT] = useState(null);
  const [motorista, setMotorista] = useState('');
  const [enviando, setEnviando] = useState(false);
  useVoltar(true, onVoltar, 3);
  const carregar = () => request(`/appointments/${encodeURIComponent(codigo)}/termo-avaria`, { token }).then(setT).catch((e) => { onErro(mensagem(e)); onVoltar(); });
  useEffect(() => { carregar(); }, [codigo]);
  if (!t) return <p className="usr-aviso">Carregando o termo…</p>;
  const falta = t.itens.some((i) => i.semTermo);
  const ultima = t.entregas.at(-1);
  const com = (origem) => t.itens.filter((i) => i.avarias.some((a) => (a.origem === 'DESOVA') === origem));
  const [daOrigem, doArmazem] = [com(true), com(false)];
  const total = t.itens.reduce((n, i) => n + Math.min(i.volumes ?? Infinity, i.avarias.reduce((q, a) => q + (a.quantidade ?? 0), 0)), 0);
  async function entregar(e) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try {
      const r = await request(`/appointments/${encodeURIComponent(codigo)}/termo-avaria`, { method: 'POST', token, body: { motorista, etiquetas: t.itens.map((i) => i.etiqueta) } });
      onFeito(r.mensagem);
    } catch (error) { onErro(mensagem(error)); await carregar(); setEnviando(false); }
  }
  return (
    <div className="termo">
      <div className="termo__acoes">
        <button type="button" className="usr-btn usr-btn--primario" disabled={t.itens.length === 0} onClick={() => window.print()}>Imprimir ou baixar em PDF</button>
      </div>
      {!falta && ultima && <p className="termo__ok">Termo entregue a {ultima.motorista} em {dataHora(ultima.entregueEm)}, por {ultima.entreguePor}.</p>}
      {falta && podeEntregar && (
        <form className="usr-card termo__entrega" onSubmit={entregar}>
          <h2>Entrega ao motorista</h2>
          <p className="dsv-nota">Digite o nome, imprima duas vias e entregue uma ao motorista, para ele levar ao cliente. A outra, assinada, fica no terminal. {ultima && 'Apareceu avaria depois do último termo: é preciso entregar um novo.'}</p>
          <label className="usr-field">Nome do motorista<input className="usr-input" required minLength={3} maxLength={80} autoComplete="off" value={motorista} onChange={(e) => setMotorista(e.target.value)} /></label>
          <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Registrar entrega</button>
        </form>
      )}
      <article className="termo__folha" aria-label="Termo de avaria">
        <header><img src="/brand/luro-logo.png" alt="LuRo WMS" /><div><h1>{doArmazem.length === 0 ? 'Termo de avaria de origem' : 'Termo de avaria'}</h1><p>Carregamento {t.agendamento}, emitido em {dataHora(new Date())}</p></div></header>
        <dl>{[['Placa', t.placa], ['Veículo', t.veiculo], ['Transportadora', t.transportadora], ['Doca', t.doca], ['Carga avariada', `${contarVolumes(total)} em ${t.itens.length} ${t.itens.length === 1 ? 'etiqueta' : 'etiquetas'}`]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {t.itens.length === 0 && <p>Este carregamento não tem carga avariada.</p>}
        {daOrigem.length > 0 && (
          <>
            <div className="termo__declaracao"><h2>Avaria de origem</h2><p>O terminal declara que as avarias abaixo já estavam na carga quando o contêiner foi aberto e foram identificadas na desova. Elas não ocorreram na armazenagem neste terminal nem no transporte até o cliente.</p></div>
            {daOrigem.map((i) => <Carga key={i.etiqueta} token={token} i={i} origem />)}
          </>
        )}
        {doArmazem.length > 0 && (
          <>
            <div className="termo__declaracao"><h2>Avaria identificada no armazém</h2><p>As avarias abaixo foram identificadas depois da desova, durante a armazenagem neste terminal. Não são avarias de origem.</p></div>
            {doArmazem.map((i) => <Carga key={i.etiqueta} token={token} i={i} origem={false} />)}
          </>
        )}
        {t.itens.length > 0 && <p>O motorista recebe este termo junto com a carga e o entrega ao cliente.</p>}
        {t.itens.length > 0 && (
          <div className="termo__assinaturas">
            <div><p>Motorista: {motorista || (!falta && ultima?.motorista) || ''}</p><p>Documento:</p><span>Assinatura do motorista</span></div>
            <div><p>Responsável pelo terminal:</p><p>Data e hora:</p><span>Assinatura do responsável</span></div>
          </div>
        )}
      </article>
    </div>
  );
}
