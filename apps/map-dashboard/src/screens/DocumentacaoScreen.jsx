// Agendamento de desova: a documentação de importação confere, marca a data e libera. Só depois o contêiner aparece na lista do conferente.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { useVoltar } from '../utils/voltar.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { confirmarDocumento, detalheDesova, listarDesovas, retirarLiberacao } from '../api/desova.js';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { Campo, Dados, mensagem, quando } from './desova/comum.jsx';
import { NovaDesova } from './desova/NovaDesova.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';

const QUEM_LIBERA = ['DOCUMENTACAO', 'ADMIN'];
const MS_POR_MINUTO = 60000;
// Valor do campo de data e hora, no horário de quem está usando.
const paraCampo = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * MS_POR_MINUTO).toISOString().slice(0, 16) : '');

function Liberar({ token, desova, onFeito, onErro }) {
  const soMaster = desova.lotes.length === 1 && desova.lotes[0].houseBl === desova.masterBl;
  const [documentoOk, setDocumentoOk] = useState(false);
  const [semBloqueio, setSemBloqueio] = useState(false);
  const [referencia, setReferencia] = useState('');
  const [previsto, setPrevisto] = useState(paraCampo(desova.previsto));
  const [doca, setDoca] = useState(desova.doca ?? '');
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
      <h2>Liberar para desova</h2>
      <label className="dsv-marcar"><input type="checkbox" required checked={documentoOk} onChange={(e) => setDocumentoOk(e.target.checked)} />{soMaster ? 'Carga direta: o BL não tem BLs house' : 'BLs house conferidos e, se for carga consolidada, desconsolidação concluída na Receita'}</label>
      <label className="dsv-marcar"><input type="checkbox" required checked={semBloqueio} onChange={(e) => setSemBloqueio(e.target.checked)} />Não há bloqueio registrado para a carga</label>
      <Campo rotulo="Consulta ou documento conferido" required value={referencia} onChange={(e) => setReferencia(e.target.value)} />
      <div className="dsv-grade">
        <Campo rotulo="Data e hora da desova" type="datetime-local" required value={previsto} onChange={(e) => setPrevisto(e.target.value)} />
        <Campo rotulo="Doca" placeholder="DOCA-01" value={doca} onChange={(e) => setDoca(e.target.value)} />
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
      <section className="usr-card">
        <Dados itens={[['BL master', desova.masterBl], ['CE master', desova.ceMaster], ['Lacre de origem', desova.lacreOrigem], ['Lacre aduaneiro', desova.lacreAduaneiro],
          ['Navio e viagem', [desova.navio, desova.viagem].filter(Boolean).join(' ')], ['Armador', desova.armador]]} />
      </section>
      {desova.lotes.map((l) => (
        <section key={l.id} className="usr-card">
          <Dados itens={[['BL', l.houseBl], ['CE', l.ceHouse], ['Lote', l.lote], ['Consignatário', l.consignatario], ['Regime', l.regime], ['Volumes', l.declarado]]} />
        </section>
      ))}
      {desova.documentoEm && <p className="usr-aviso dsv-aviso--ok">Liberado por {desova.documentoPor}, {quando(desova.documentoEm)}: {desova.documentoReferencia}</p>}
      {!podeLiberar && desova.documentoPendente && <p className="usr-aviso">Aguardando a documentação de importação liberar.</p>}
      {podeLiberar && desova.documentoPendente && <Liberar {...acao} />}
      {podeLiberar && desova.documentoEm && !desova.lacreRompidoEm && desova.status !== 'FECHADA' && <Retirar {...acao} />}
    </>
  );
}

export function DocumentacaoScreen({ session, onBack, onSessionExpired, abas }) {
  const { token, user } = session;
  const [filtro, setFiltro] = useState('documentacao');
  const [lista, setLista] = useState(null);
  const [desova, setDesova] = useState(null);
  const [criando, setCriando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const pedido = useRef(0);

  const falhou = useCallback((error) => {
    if (error instanceof ApiError && error.status === 401) onSessionExpired();
    else setAviso({ texto: mensagem(error), tom: 'erro' });
  }, [onSessionExpired]);
  useEffect(() => {
    if (desova || criando) return undefined;
    let ativo = true;
    setLista(null);
    listarDesovas(token, filtro).then((l) => ativo && setLista(l)).catch((e) => { if (ativo) { setLista([]); falhou(e); } });
    return () => { ativo = false; };
  }, [token, filtro, desova, criando, falhou]);
  useEffect(() => { window.scrollTo(0, 0); }, [desova?.id, criando]);

  async function abrir(id) {
    pedido.current += 1;
    const meu = pedido.current;
    setCriando(false);
    try {
      const d = await detalheDesova(token, id);
      if (pedido.current === meu) setDesova(d);
    } catch (error) { falhou(error); }
  }
  useVoltar(Boolean(desova) || criando, () => { setDesova(null); setCriando(false); }, 0);

  return (
    <>
      <Cabecalho titulo={desova ? desova.conteiner : criando ? 'Novo contêiner' : 'Agendamentos'} onSair={onBack}
        acoes={!desova && !criando && <button type="button" className="cab__novo" aria-label="Novo contêiner" onClick={() => { pedido.current += 1; setCriando(true); }}>Novo</button>}>
        {!desova && !criando && abas}
      </Cabecalho>
      <main className="usr-page dsv">
      {criando && <NovaDesova token={token} onCriada={abrir} onCancelar={() => setCriando(false)} onErro={(texto) => setAviso({ texto, tom: 'erro' })} />}
      {desova && <Conteiner key={desova.id} token={token} desova={desova} podeLiberar={QUEM_LIBERA.includes(user.role)} onErro={falhou}
        onFeito={(texto) => { setAviso({ texto, tom: 'ok' }); setDesova(null); }} />}
      {!desova && !criando && (
        <>
          <div className="dsv-alternar" role="group" aria-label="Situação">
            {[['documentacao', 'Aguardando documentação'], ['liberadas', 'Liberados']].map(([v, r]) => <button key={v} type="button" aria-pressed={filtro === v} onClick={() => setFiltro(v)}>{r}</button>)}
          </div>
          {lista === null && <p className="usr-aviso">Carregando…</p>}
          {lista?.length === 0 && <p className="usr-aviso">{filtro === 'documentacao' ? 'Nenhum contêiner aguardando documentação.' : 'Nenhum contêiner liberado aguardando abertura.'}</p>}
          <div className="dsv-fila">
            {lista?.map((s) => (
              <button key={s.id} type="button" className="dsv-item" onClick={() => abrir(s.id)}>
                <span className="dsv-item__linha"><strong className="dsv-codigo">{s.conteiner}</strong><span>{s.previsto ? quando(s.previsto) : 'Sem data'}</span></span>
                <span className="dsv-item__linha"><span>{s.masterBl} · {s.lotes} {s.lotes === 1 ? 'BL' : 'BLs'}</span><span>{s.declarado} vol.</span></span>
              </button>
            ))}
          </div>
        </>
      )}
      <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}
