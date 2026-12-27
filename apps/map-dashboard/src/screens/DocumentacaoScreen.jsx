// Agendamento de desova: a documentação de importação confere, marca a data e libera. Só depois o contêiner aparece na lista do conferente.
import { useDocasDeDesova } from '../api/docas.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { useVoltar } from '../utils/voltar.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { confirmarDocumento, detalheDesova, listarDesovas, retirarLiberacao } from '../api/desova.js';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { Filtro, Pares, useTelaLarga } from '../components/Pecas.jsx';
import { NOME_REGIME } from '../utils/mapa.js';
import { previsao } from './desova/ListaDesovas.jsx';
import { Campo, Dados, mensagem, quando } from './desova/comum.jsx';
import { NovaDesova } from './desova/NovaDesova.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';

const QUEM_LIBERA = ['DOCUMENTACAO', 'ADMIN'];
const MS_POR_MINUTO = 60000;
// Valor do campo de data e hora, no horário de quem está usando.
const paraCampo = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * MS_POR_MINUTO).toISOString().slice(0, 16) : '');

const Resumo = ({ desova }) => (
  <Pares itens={[['BL master', desova.masterBl], ['Volumes', String(desova.lotes.reduce((a, l) => a + l.declarado, 0))], ['BLs house', String(desova.lotes.length)],
    ['Regime', [...new Set(desova.lotes.map((l) => NOME_REGIME[l.regime] ?? l.regime))].join(', ')]]} />
);

function Liberar({ token, desova, onFeito, onErro }) {
  const soMaster = desova.lotes.length === 1 && desova.lotes[0].houseBl === desova.masterBl;
  const [documentoOk, setDocumentoOk] = useState(false);
  const [semBloqueio, setSemBloqueio] = useState(false);
  const [referencia, setReferencia] = useState('');
  const [previsto, setPrevisto] = useState(paraCampo(desova.previsto));
  const [doca, setDoca] = useState(desova.doca ?? '');
  const docas = useDocasDeDesova(token);
  const opcoes = [...new Set([desova.doca, ...docas].filter(Boolean))];
  const [enviando, setEnviando] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    if (!(await confirmar(`Liberar o contêiner ${desova.conteiner} para desova em ${quando(new Date(previsto))}? Ele vai aparecer na lista do conferente.`, 'Liberar para desova?'))) return;
    setEnviando(true);
    try {
      onFeito((await confirmarDocumento(token, desova.id, { tipo: soMaster ? 'DIRETO' : 'CONSOLIDADO', semBloqueio, referencia, previsto: new Date(previsto).toISOString(), doca })).mensagem);
    } catch (error) { onErro(error); setEnviando(false); }
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar}>
      <h2>Liberar {desova.conteiner}</h2>
      <Resumo desova={desova} />
      <label className="dsv-marcar"><input type="checkbox" required checked={documentoOk} onChange={(e) => setDocumentoOk(e.target.checked)} />{soMaster ? 'Carga direta: o BL não tem BLs house' : 'BLs house conferidos e desconsolidação concluída na Receita, se for carga consolidada'}</label>
      <label className="dsv-marcar"><input type="checkbox" required checked={semBloqueio} onChange={(e) => setSemBloqueio(e.target.checked)} />Não há bloqueio registrado para a carga</label>
      <div className="dsv-grade">
        <Campo rotulo="Documento conferido" placeholder="Número ou consulta" required value={referencia} onChange={(e) => setReferencia(e.target.value)} />
        <Campo rotulo="Data e hora da desova" type="datetime-local" required value={previsto} onChange={(e) => setPrevisto(e.target.value)} />
        {opcoes.length > 0 && <Campo rotulo="Doca"><select className="usr-input" value={doca} onChange={(e) => setDoca(e.target.value)}>{!desova.doca && <option value="">Definir depois</option>}{opcoes.map((x) => <option key={x}>{x}</option>)}</select></Campo>}
      </div>
      <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>Liberar para desova</button>
    </form>
  );
}

function Retirar({ token, desova, onFeito, onErro }) {
  const [motivo, setMotivo] = useState('');
  async function enviar(e) {
    e.preventDefault();
    if (!(await confirmar(`Retirar a liberação do contêiner ${desova.conteiner}? Ele sai da lista do conferente.`, 'Retirar liberação?'))) return;
    try { onFeito((await retirarLiberacao(token, desova.id, motivo)).mensagem); } catch (error) { onErro(error); }
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar}>
      <h2>Retirar liberação ou mudar a data</h2>
      <p className="dsv-nota">Só é possível antes de abrir o contêiner. Para mudar a data, retire e libere de novo.</p>
      <Campo rotulo="Motivo" required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <button type="submit" className="usr-btn usr-btn--perigo">Retirar liberação</button>
    </form>
  );
}

function Conteiner({ token, desova, podeLiberar, onFeito, onErro }) {
  const acao = { token, desova, onFeito, onErro };
  return (
    <>
      {podeLiberar && desova.documentoPendente && <Liberar {...acao} />}
      {!podeLiberar && desova.documentoPendente && <section className="usr-card dsv-form"><h2>{desova.conteiner}</h2><Resumo desova={desova} /><p className="dsv-nota">Aguardando a documentação de importação liberar.</p></section>}
      {desova.documentoEm && <section className="usr-card dsv-form"><h2>{desova.conteiner}</h2><Resumo desova={desova} /><p className="dsv-faixa dsv-faixa--ok">Liberado por {desova.documentoPor}, {quando(desova.documentoEm)}: {desova.documentoReferencia}</p></section>}
      {podeLiberar && desova.documentoEm && !desova.lacreRompidoEm && desova.status !== 'FECHADA' && <Retirar {...acao} />}
      <section className="usr-card">
        <details>
          <summary>Dados do contêiner e dos BLs</summary>
          <Dados itens={[['CE master', desova.ceMaster], ['Lacre de origem', desova.lacreOrigem], ['Lacre aduaneiro', desova.lacreAduaneiro],
            ['Navio e viagem', [desova.navio, desova.viagem].filter(Boolean).join(' ')], ['Armador', desova.armador]]} />
          <ul className="dsv-lista">
            {desova.lotes.map((l) => <li key={l.id}><span><b className="dsv-codigo">{l.houseBl}</b><small>{[`Lote ${l.lote}`, l.ceHouse && `CE ${l.ceHouse}`, l.consignatario, NOME_REGIME[l.regime] ?? l.regime].filter(Boolean).join(', ')}</small></span><b>{l.declarado} volumes</b></li>)}
          </ul>
        </details>
      </section>
    </>
  );
}

export function DocumentacaoScreen({ session, onSessionExpired }) {
  const { token, user } = session;
  const [filtro, setFiltro] = useState('documentacao');
  const [lista, setLista] = useState(null);
  const [desova, setDesova] = useState(null);
  const [criando, setCriando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [versao, setVersao] = useState(0);
  const pedido = useRef(0);

  const falhou = useCallback((error) => {
    if (error instanceof ApiError && error.status === 401) onSessionExpired();
    else setAviso({ texto: mensagem(error), tom: 'erro' });
  }, [onSessionExpired]);
  // No computador a lista fica ao lado do contêiner; no tablet e no celular ele abre por cima.
  const larga = useTelaLarga();
  const aberta = desova && !larga;
  useEffect(() => {
    if (criando) return undefined;
    let ativo = true;
    setLista(null);
    listarDesovas(token, filtro).then((l) => {
      if (!ativo) return;
      setLista(l);
      if (larga && l.length > 0) abrir(l[0].id); // Já mostra o próximo a liberar.
    }).catch((e) => { if (ativo) { setLista([]); falhou(e); } });
    return () => { ativo = false; };
  }, [token, filtro, versao, criando, larga, falhou]);
  useEffect(() => { window.scrollTo(0, 0); }, [aberta, criando]);

  async function abrir(id) {
    pedido.current += 1;
    const meu = pedido.current;
    setCriando(false);
    try {
      const d = await detalheDesova(token, id);
      if (pedido.current === meu) setDesova(d);
    } catch (error) { falhou(error); }
  }
  useVoltar(Boolean(aberta) || criando, () => { setDesova(null); setCriando(false); }, 0);

  const conteiner = desova && <Conteiner key={desova.id} token={token} desova={desova} podeLiberar={QUEM_LIBERA.includes(user.role)} onErro={falhou}
    onFeito={(texto) => { setAviso({ texto, tom: 'ok' }); setDesova(null); setVersao((v) => v + 1); }} />;
  return (
    <>
      <Cabecalho titulo={aberta ? desova.conteiner : criando ? 'Novo contêiner' : 'Documentação de importação'}
        subtitulo={criando ? 'Dados do manifesto. O sistema cria um lote para cada BL.' : aberta ? undefined : 'O contêiner só aparece para o conferente depois de liberado aqui'}
        acoes={!aberta && !criando && <button type="button" className="cab__novo" onClick={() => { pedido.current += 1; setDesova(null); setCriando(true); }}>Novo contêiner</button>} />
      <main className={`usr-page dsv dsv--fila${criando ? ' dsv--manifesto' : ''}`}>
        {criando && <NovaDesova token={token} onCriada={abrir} onCancelar={() => setCriando(false)} onErro={(texto) => setAviso({ texto, tom: 'erro' })} />}
        {aberta && conteiner}
        {!aberta && !criando && (
          <>
            <Filtro rotulo="Situação" valor={filtro} onEscolher={(v) => { setDesova(null); setFiltro(v); }} opcoes={[['documentacao', filtro === 'documentacao' && lista ? `Aguardando (${lista.length})` : 'Aguardando'], ['liberadas', filtro === 'liberadas' && lista ? `Liberados (${lista.length})` : 'Liberados']]} />
            {lista === null && <p className="usr-aviso">Carregando…</p>}
            {lista?.length === 0 && <p className="usr-aviso">{filtro === 'documentacao' ? 'Nenhum contêiner aguardando documentação.' : 'Nenhum contêiner liberado aguardando abertura.'}</p>}
            <div className="doc-quadro">
              {lista?.length > 0 && (
                <ul className="pc-lista doc-lista">
                  {lista.map((s) => (
                    <li key={s.id}><button type="button" aria-pressed={larga && desova?.id === s.id} onClick={() => abrir(s.id)}><span><b className="dsv-codigo">{s.conteiner}</b><small>{s.lotes} {s.lotes === 1 ? 'BL' : 'BLs'}, {s.declarado} volumes</small></span><span>{s.previsto ? previsao(s.previsto) : 'Sem data'}</span></button></li>
                  ))}
                </ul>
              )}
              {desova && <div>{conteiner}</div>}
            </div>
          </>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}
