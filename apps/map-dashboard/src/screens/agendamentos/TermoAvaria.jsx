// Termo de avaria do carregamento: o documento que o terminal entrega ao motorista, para o cliente saber que a avaria veio do contêiner.
import { useEffect, useState } from 'react';
import { ApiError, request } from '../../api/client.js';
import { lerFotoAvaria } from '../../api/avarias.js';
import { contarVolumes } from '../../utils/carga.js';
import { formatarCnpj } from '../../utils/terminal.js';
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
  return (
    <section className="termo__carga">
      <p>Etiqueta <b>{i.etiqueta}</b>{i.volumes ? `, com ${contarVolumes(i.volumes)}` : ''}</p>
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

// Quem emite é o terminal. Sem os dados dele, fica o espaço para o carimbo.
export function TopoDoTermo({ titulo, terminal }) {
  const { nome, cnpj, endereco, logo } = terminal ?? {};
  return (
    <header>
      <div><h1>{titulo}</h1><p>Emitido em {dataHora(new Date())}</p></div>
      {nome || cnpj || endereco || logo ? (
        <div className="termo__terminal">
          {logo && <img src={logo} alt="Logo do terminal" />}
          {nome && <b>{nome}</b>}
          {cnpj && <p>CNPJ {formatarCnpj(cnpj)}</p>}
          {endereco && <p>{endereco}</p>}
        </div>
      ) : <span>Identificação ou carimbo do terminal</span>}
    </header>
  );
}

// Uma folha por lote: o cliente recebe só o que é dele. Quem emite é o terminal, não o sistema.
function Folha({ token, t, l }) {
  const com = (origem) => l.itens.filter((i) => i.avarias.some((a) => (a.origem === 'DESOVA') === origem));
  const [daOrigem, doArmazem] = [com(true), com(false)];
  const total = l.itens.reduce((n, i) => n + Math.min(i.volumes ?? Infinity, i.avarias.reduce((q, a) => q + (a.quantidade ?? 0), 0)), 0);
  const { houseBl, conteiner, consignatario, mercadoria } = l.itens[0];
  const dados = [['Lote', l.lote], ['BL', houseBl], ['Contêiner', conteiner], ['Cliente', consignatario], ['Mercadoria', mercadoria], ['Volumes avariados', String(total)], ['Placa', t.placa], ['Veículo', t.veiculo], ['Transportadora', t.transportadora]].filter(([, v]) => v);
  return (
    <article className="termo__folha" aria-label={`Termo de avaria do lote ${l.lote}`}>
      <TopoDoTermo titulo={doArmazem.length === 0 ? 'Termo de avaria de origem' : 'Termo de avaria'} terminal={t.terminal} />
      <dl>{dados.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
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
      <p>O motorista recebe este termo junto com a carga e o entrega ao cliente.</p>
      <div className="termo__assinaturas">
        <div><p>Motorista:</p><p>Documento:</p><span>Assinatura do motorista</span></div>
        <div><p>Responsável pelo terminal:</p><p>Data e hora:</p><span>Assinatura do responsável</span></div>
      </div>
    </article>
  );
}

// `lote` nulo mostra todos os lotes avariados do carregamento.
export function TermoAvaria({ token, codigo, lote = null, onVoltar, onErro }) {
  const [t, setT] = useState(null);
  useVoltar(true, onVoltar, 3);
  const caminho = `/appointments/${encodeURIComponent(codigo)}/termo-avaria`;
  useEffect(() => {
    request(`${caminho}${lote ? `?lote=${encodeURIComponent(lote)}` : ''}`, { token }).then(setT).catch((e) => { onErro(mensagem(e)); onVoltar(); });
  }, [codigo, lote]);
  if (!t) return <p className="usr-aviso">Carregando o termo…</p>;
  if (t.lotes.length === 0) return <p className="usr-aviso">Não há mais carga avariada neste carregamento.</p>;
  function imprimir() {
    // O título da página vira o nome do arquivo em PDF.
    const antes = document.title;
    document.title = `Termo de avaria ${t.lotes.map((l) => l.lote).join(' ')}`;
    window.addEventListener('afterprint', () => { document.title = antes; }, { once: true });
    window.print();
    request(`${caminho}/impressao`, { method: 'POST', token, body: { lote } }).catch(() => {}); // Só histórico: se falhar, a impressão já saiu.
  }
  return (
    <div className="termo">
      <div className="termo__acoes"><button type="button" className="usr-btn usr-btn--primario" onClick={imprimir}>Imprimir ou baixar em PDF</button></div>
      {t.lotes.map((l) => <Folha key={l.lote} token={token} t={t} l={l} />)}
    </div>
  );
}

// Alerta de cada lote avariado, na separação e no carregamento. Só avisa: não impede nada.
export function AvisoAvaria({ lotes, onVer }) {
  return lotes.map((l) => (
    <div key={l.lote} className="termo__aviso" role="status">
      <p><b>Lote {l.lote} com avaria</b><br />{l.etiquetas === 1 ? '1 etiqueta avariada.' : `${l.etiquetas} etiquetas avariadas.`} Entregue o termo ao motorista.</p>
      <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onVer(l.lote)}>Ver e imprimir termo</button>
    </div>
  ));
}
export function lotesComAvaria(etiquetas) {
  const n = new Map();
  for (const e of etiquetas) if (e.avariada) n.set(e.lote, (n.get(e.lote) ?? 0) + 1);
  return [...n].map(([lote, quantas]) => ({ lote, etiquetas: quantas }));
}
