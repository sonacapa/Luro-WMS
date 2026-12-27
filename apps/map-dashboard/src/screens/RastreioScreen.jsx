// Rastreio de etiqueta: trilha completa (quem, quando e o quê) para fiscalização e apuração de divergências.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { Pares } from '../components/Pecas.jsx';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { trilhaDaEtiqueta } from '../api/rastreio.js';
import { podeAbrir } from '../navegacao.js';
import { ACOES, MOTIVOS_REIMPRESSAO } from '../utils/acoes.js';
import { STATUS_CARGA, totalDoLote } from '../utils/carga.js';
import { NOME_REGIME, lugarEmLinha } from '../utils/mapa.js';
import { quandoCurto } from '../utils/quando.js';
import { TIPOS_TRAVA } from '../utils/travas.js';
import '../styles/usuarios.css';

const situacao = (s) => STATUS_CARGA[s] ?? s;
const CARREGAMENTO = { AGENDADO: 'agendado', NO_PATIO: 'no terminal', EM_DOCA: 'liberado', CARREGANDO: 'carregando', CONFERIDO: 'conferido', RETIDO_BLOQUEIO: 'retido', FINALIZADO: 'finalizado', NO_SHOW: 'não compareceu' };

const NOME_TRAVA = Object.fromEntries(TIPOS_TRAVA);

function detalhe(e) {
  const d = e.detalhes ?? {};
  if (e.acao === 'STATUS_CHANGED') return `De ${situacao(d.from).toLowerCase()} para ${situacao(d.to).toLowerCase()}`;
  // Na saída a posição de destino repete a de origem: a carga só deixou o lugar.
  if (e.acao.startsWith('MOVIMENTO_') && d.de && d.de === d.para) return `Saiu de ${lugarEmLinha(d.de)}`;
  if (e.acao.startsWith('MOVIMENTO_')) return d.de ? `De ${lugarEmLinha(d.de)} para ${lugarEmLinha(d.para)}` : lugarEmLinha(d.para);
  if (e.acao === 'INSERT' || e.acao === 'UPDATE') return NOME_TRAVA[d.lock_type] ?? d.lock_type ?? '';
  if (e.acao === 'AVARIA_NO_ARMAZEM') return `${d.volumes} volume(s), ${d.peso} kg: ${d.motivo}`;
  if (e.acao === 'ETIQUETA_REIMPRESSA') return [`${d.via}ª via`, MOTIVOS_REIMPRESSAO[d.motivo], d.observacao].filter(Boolean).join(', ');
  if (d.destino) return `Destino ${d.destino}`;
  if (d.agendamento) return `Agendamento ${d.agendamento} (${d.coletado}/${d.total})`;
  return '';
}

const TOM = { DISPONIVEL: 'ok', RESERVADA_CARGA: 'andamento', CARREGADA: 'andamento', AVARIADA: 'erro' };
const EM_ABERTO = (c) => !['FINALIZADO', 'NO_SHOW', 'CANCELADO'].includes(c.status);

export function RastreioScreen({ session, alvo, onAbrir, onSessionExpired }) {
  const [lpn, setLpn] = useState(alvo ?? '');
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const pedido = useRef(0);
  const campo = useRef(null);

  async function buscar(termo) {
    const codigo = termo.trim().toUpperCase();
    if (!codigo) return;
    pedido.current += 1;
    const meu = pedido.current;
    try {
      const r = await trilhaDaEtiqueta(session.token, codigo);
      if (pedido.current !== meu) return;
      setDados(r);
      campo.current?.select(); // O próximo bipe substitui o código que ficou no campo.
    } catch (error) {
      if (pedido.current !== meu) return;
      if (error instanceof ApiError && error.status === 401) { onSessionExpired(); return; }
      setDados(null);
      setErro(error instanceof ApiError ? error.message : 'Não foi possível buscar a etiqueta.');
    }
  }
  useEffect(() => { if (alvo) buscar(alvo); }, [alvo]);

  const saida = dados?.carregamentos.find(EM_ABERTO) ?? dados?.carregamentos.at(-1);
  return (
    <>
      <Cabecalho titulo="Rastreio" subtitulo="Tudo o que aconteceu com a etiqueta, do contêiner ao caminhão"
        acoes={dados && [podeAbrir(session.user.role, 'reimpressao') && !['EXPEDIDA', 'CANCELADA'].includes(dados.status) && dados.lote && <button key="r" type="button" onClick={() => onAbrir('reimpressao', dados.lpn)}>Reimprimir etiqueta</button>,
          <button key="p" type="button" className="ras-imprimir" onClick={() => window.print()}>Baixar em PDF</button>]} />
      <main className="usr-page">
        <form className="usr-filtros ras-busca" onSubmit={(e) => { e.preventDefault(); buscar(lpn); }}>
          <label className="usr-field usr-field--busca">Etiqueta<input ref={campo} className="usr-input" type="search" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Bipe ou digite a etiqueta" value={lpn} onChange={(e) => setLpn(e.target.value)} required /></label>
          <button type="submit" className="usr-btn usr-btn--primario">Buscar</button>
        </form>
        <AvisoCentral texto={erro} onFechar={() => setErro('')} />
        {dados && (
          <>
            <section className="usr-card">
              <h2 className="ras-titulo">{dados.lpn} <span className={`selo selo--${dados.travas > 0 ? 'erro' : TOM[dados.status] ?? 'neutro'}`}>{dados.travas > 0 ? `Com ${dados.travas === 1 ? '1 trava' : `${dados.travas} travas`}` : situacao(dados.status)}</span></h2>
              <Pares itens={[
                dados.origem && ['Contêiner', dados.origem.conteiner], dados.origem && ['BL house', dados.origem.houseBl], ['Lote', dados.lote],
                ['Volumes nesta etiqueta', dados.volumes && String(dados.volumes)], dados.lote && ['Total do lote', totalDoLote(dados.totalDoLote)],
                ['Posição', lugarEmLinha(dados.endereco)], ['Regime', NOME_REGIME[dados.regime] ?? dados.regime], dados.origem && ['Consignatário', dados.origem.consignatario],
                ['Carregamento', saida ? `${saida.placa}, ${CARREGAMENTO[saida.status] ?? saida.status}` : 'Sem agendamento'],
              ]} />
            </section>
            <section className="usr-card">
              <h2>Histórico</h2>
              {dados.eventos.length === 0 && <p className="usr-aviso">Sem eventos registrados.</p>}
              <ol className="ras-linha">
                {dados.eventos.map((e, i) => <li key={`${e.quando}-${i}`}><time dateTime={e.quando}>{quandoCurto(e.quando)}</time><span><b>{ACOES[e.acao] ?? e.acao}</b><small>{detalhe(e)}</small></span><span>{e.quem ?? 'sistema'}</span></li>)}
              </ol>
            </section>
          </>
        )}
      </main>
    </>
  );
}
