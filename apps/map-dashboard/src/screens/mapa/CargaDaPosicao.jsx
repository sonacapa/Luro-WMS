// Dentro da ficha da posição: situação na Receita, travas, avaria com fotos, dados da carga e onde está o resto do lote.
import { useEffect, useState } from 'react';
import { ApiError, request } from '../../api/client.js';
import { lerFotoAvaria } from '../../api/avarias.js';
import { SITUACOES, TOM_PRAZO, VALE, documentoDe, nomeDe, textoDoPrazo } from '../../utils/aduana.js';
import { totalDoLote } from '../../utils/carga.js';
import { SO_ADMIN, TIPOS_TRAVA } from '../../utils/travas.js';
import { Miniatura, kg, quando } from '../desova/comum.jsx';
import { AVARIAS } from '../desova/FichaMarcante.jsx';
import '../../styles/desova.css';

const MAX_PARTES = 12;
const vol = (n) => (n ? `${n.toLocaleString('pt-BR')} ${n === 1 ? 'volume' : 'volumes'}` : 'volumes não informados');
const ONDE = { NA_DESOVA: 'Ainda na desova', SEM_POSICAO: 'Sem posição', CARREGADA: 'No veículo', EXPEDIDA: 'Já saiu' };
const lerFoto = (token, caminho, _id, pequena) => lerFotoAvaria(token, caminho, pequena);

function Avaria({ token, a }) {
  const medidas = a.comprimento && a.largura && a.altura ? `${a.comprimento} × ${a.largura} × ${a.altura} cm` : null;
  return (
    <div className="mp__avaria">
      <p><b>{nomeDe(AVARIAS, a.tipo) ?? 'Avaria'}: {vol(a.quantidade)}</b><br />{[a.motivo, kg(a.peso), medidas].filter(Boolean).join(', ')}</p>
      <small>{a.origem === 'DESOVA' ? 'Na desova' : 'No armazém'}, por {a.registradaPor}, {quando(a.registradaEm)}</small>
      {a.fotos.length > 0 ? <div className="dsv-foto">{a.fotos.map((f) => <Miniatura key={f} token={token} desovaId={f} foto={{ id: f, tiradaPor: a.registradaPor, tiradaEm: a.registradaEm }} ler={lerFoto} />)}</div> : <small>Sem foto.</small>}
    </div>
  );
}

// Quanto o lote tem ao todo. O que já saiu entra na soma e aparece separado.
function Total({ l }) {
  const soma = (lista) => ({ volumes: lista.reduce((n, p) => n + (p.volumes ?? 0), 0), etiquetas: lista.reduce((n, p) => n + p.etiquetas, 0) });
  const saiu = soma(l.partes.filter((p) => p.onde === 'EXPEDIDA'));
  return <div className="mp__total"><small>Total do lote {l.lote}</small><b>{totalDoLote(soma(l.partes))}</b>{saiu.etiquetas > 0 && <small>Já saíram {totalDoLote(saiu)}</small>}</div>;
}

function Lote({ l, slots, lugar, onEscolher }) {
  const s = l.situacao;
  const outras = l.partes.filter((p) => !p.aqui);
  return (
    <div className="mp__bloco">
      {s && <div className="mp__aduana"><small>Situação do lote {l.lote}</small><p><span className={`selo selo--${VALE[s.vale][1]}`}>{VALE[s.vale][0]}{s.vale === 'BLOQUEADA' && s.travadas < s.etiquetas ? `: ${s.travadas} de ${s.etiquetas} etiquetas` : ''}</span>{s.prazo && <span className={`selo selo--${TOM_PRAZO[s.prazo.nivel] ?? 'neutro'}`}>{s.prazo.regime ? 'Entreposto' : 'Abandono'}: {textoDoPrazo(s.prazo).toLowerCase()}</span>}</p>
        {s.vale !== s.situacao && s.situacao && <small>Na Receita: {nomeDe(SITUACOES, s.situacao).toLowerCase()}</small>}{s.documento && <b>{documentoDe(s)}</b>}</div>}
      {outras.length === 0 ? <small>O lote {l.lote} está todo nesta posição.</small> : (
        <div className="mp__achados"><small>O lote {l.lote} também está em</small>
          {outras.slice(0, MAX_PARTES).map((p) => {
            const slot = slots.find((x) => x.endereco === p.endereco);
            const texto = <><b>{p.endereco ? lugar(slot ?? { endereco: p.endereco }) : ONDE[p.onde] ?? 'Sem posição'}</b>, {vol(p.volumes)}</>;
            const chave = `${p.endereco}-${p.onde}`;
            return slot ? <button key={chave} type="button" onClick={() => onEscolher(slot)}>{texto}</button> : <p key={chave}>{texto}</p>;
          })}
          {outras.length > MAX_PARTES && <small>E mais {outras.length - MAX_PARTES} lugares. No mapa, todos estão com contorno vermelho.</small>}
        </div>
      )}
    </div>
  );
}

export function CargaDaPosicao({ token, endereco, slots, lugar, onEscolher, onHistorico }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    request(`/warehouse/map/${encodeURIComponent(endereco)}`, { token }).then((d) => ativo && setDados(d))
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Não foi possível buscar os dados da carga. Toque na posição de novo.'));
    return () => { ativo = false; };
  }, [token, endereco]);
  if (erro) return <small role="alert">{erro}</small>;
  if (!dados) return <small role="status">Buscando a carga…</small>;
  if (dados.cargas.length === 0) return <small>A carga saiu desta posição agora há pouco.</small>;
  const varias = dados.cargas.length > 1;
  const nome = (c) => `${c.lpn}, ${c.lote ? `lote ${c.lote}` : 'sem lote'}, ${vol(c.volumes)}`;
  // Primeiro o que impede ou preocupa, depois onde está o resto do lote e, por fim, os dados da carga.
  return (
    <>
      {dados.lotes.map((l) => <Total key={l.lote} l={l} />)}
      {dados.cargas.filter((c) => c.avarias.length > 0 || c.travas.length > 0).map((c) => (
        <div key={c.lpn} className="mp__bloco">
          {varias && <b>{c.lpn}</b>}
          {c.avarias.map((a) => <Avaria key={`${a.origem}-${a.registradaEm}`} token={token} a={a} />)}
          {c.avarias.length === 0 && c.travas.some((t) => t.tipo === 'BLOQ_AVARIA') && <div className="mp__avaria"><p><b>Avaria sem registro</b><br />Faltam foto, peso e medidas.</p></div>}
          {c.travas.filter((t) => t.tipo !== 'BLOQ_AVARIA').map((t) => <p key={`${t.tipo}-${t.motivo}`} className="mp__trava"><b>Trava: {nomeDe(TIPOS_TRAVA, t.tipo) ?? t.tipo}</b><br />{t.motivo}{SO_ADMIN.includes(t.tipo) ? '. Só o administrador tira.' : ''}</p>)}
        </div>
      ))}
      {dados.lotes.map((l) => <Lote key={l.lote} l={l} slots={slots} lugar={lugar} onEscolher={onEscolher} />)}
      {dados.cargas.map((c) => {
        const itens = [['Cliente', c.consignatario], ['Mercadoria', c.mercadoria], ['Marcas', c.marcas], ['BL', c.houseBl], ['Contêiner', c.conteiner]].filter(([, v]) => v);
        return (
          <div key={c.lpn} className="mp__bloco">
            {varias && <b>{nome(c)}</b>}
            {itens.length > 0 && <dl>{itens.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onHistorico(c.lpn)}>Ver histórico{varias ? ` de ${c.lpn}` : ''}</button>
          </div>
        );
      })}
    </>
  );
}
