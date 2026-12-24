// Etapa 2: a coordenação confirma a documentação; o conferente compara o lacre do contêiner com o manifestado e registra o rompimento. Divergente só segue com a coordenação e o fiscal.
import { useState } from 'react';
import { confirmarDocumento, conferirLacre, liberarLacre, romperLacre } from '../../api/desova.js';
import { Campo, FotoCampo, faltaEtiquetar, quando } from './comum.jsx';

const CONDICAO = { INTEGRO: 'Confere', DIVERGENTE: 'Divergente', ROMPIDO: 'Já estava rompido', AUSENTE: 'Ausente' };

function Conferir({ token, desova, executar }) {
  const [lacre, setLacre] = useState('');
  const [aduaneiro, setAduaneiro] = useState('');
  const [rompido, setRompido] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    const vazio = !lacre.trim() || (desova.lacreAduaneiro && !aduaneiro.trim());
    if (vazio && !rompido && !window.confirm('Há lacre sem número. Registrar como ausente? A desova será travada.')) return;
    await executar(() => conferirLacre(token, desova.id, { lacre, lacreAduaneiro: aduaneiro, rompido }), { mostrarOk: true });
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar}>
      <h2>Lacre encontrado no contêiner</h2>
      <Campo rotulo="Lacre de origem" autoFocus autoCapitalize="characters" placeholder="Bipe ou digite" value={lacre} onChange={(e) => setLacre(e.target.value)} />
      {desova.lacreAduaneiro && <Campo rotulo="Lacre aduaneiro" autoCapitalize="characters" placeholder="Bipe ou digite" value={aduaneiro} onChange={(e) => setAduaneiro(e.target.value)} />}
      <label className="dsv-marcar"><input type="checkbox" checked={rompido} onChange={(e) => setRompido(e.target.checked)} />O lacre já está rompido ou violado</label>
      <button type="submit" className="usr-btn usr-btn--primario">Conferir lacre</button>
    </form>
  );
}

function Liberar({ token, desova, executar }) {
  const [fiscal, setFiscal] = useState('');
  const [motivo, setMotivo] = useState('');
  return (
    <form className="usr-card dsv-form" onSubmit={(e) => { e.preventDefault(); executar(() => liberarLacre(token, desova.id, { fiscal, motivo })); }}>
      <h2>Liberar com ciência do fiscal</h2>
      <Campo rotulo="Fiscal ciente (nome e matrícula)" required value={fiscal} onChange={(e) => setFiscal(e.target.value)} />
      <Campo rotulo="Motivo da liberação" required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <button type="submit" className="usr-btn usr-btn--primario">Liberar desova</button>
    </form>
  );
}

// IN RFB 800/2007, art. 36: sem bloqueio registrado e, na carga consolidada, com a desconsolidação concluída.
function ConfirmarDocumento({ token, desova, executar }) {
  const soMaster = desova.lotes.length === 1 && desova.lotes[0].houseBl === desova.masterBl;
  const [certo, setCerto] = useState(false);
  const [semBloqueio, setSemBloqueio] = useState(false);
  const [referencia, setReferencia] = useState('');
  function enviar(e) {
    e.preventDefault();
    executar(() => confirmarDocumento(token, desova.id, { tipo: soMaster ? 'DIRETO' : 'CONSOLIDADO', semBloqueio, referencia }));
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar}>
      <h2>Confirmar documentação</h2>
      <p className="dsv-nota">O lacre só pode ser rompido depois desta confirmação.{soMaster ? ' Se a carga for consolidada, não confirme: avise o setor que faz a desconsolidação.' : ''}</p>
      <label className="dsv-marcar"><input type="checkbox" required checked={certo} onChange={(e) => setCerto(e.target.checked)} />{soMaster ? 'Carga direta: o BL não tem BLs house' : 'Desconsolidação concluída no sistema da Receita'}</label>
      <label className="dsv-marcar"><input type="checkbox" required checked={semBloqueio} onChange={(e) => setSemBloqueio(e.target.checked)} />Não há bloqueio registrado para a carga</label>
      <Campo rotulo="Consulta ou documento conferido" required value={referencia} onChange={(e) => setReferencia(e.target.value)} />
      <button type="submit" className="usr-btn usr-btn--primario">Confirmar documentação</button>
    </form>
  );
}

export function EtapaLacre({ token, desova, coordenacao, executar, recarregar, onErro, onIr }) {
  const semEtiqueta = desova.lotes.some((l) => faltaEtiquetar(l) > 0);
  const podeRomper = desova.status === 'EM_ANDAMENTO' && !desova.lacreRompidoEm;
  async function romper() {
    const r = await executar(() => romperLacre(token, desova.id));
    if (r?.resultado === 'ALLOW') onIr('conferencia');
  }
  return (
    <>
      <section className="usr-card">
        <div className="dsv-lacres">
          <div><small>Origem manifestado</small><strong className="dsv-codigo">{desova.lacreOrigem}</strong>
            {desova.condicaoLacre && <small>Encontrado: <b>{desova.lacreEncontrado ?? 'nenhum'}</b></small>}</div>
          <div><small>Aduaneiro manifestado</small><strong className="dsv-codigo">{desova.lacreAduaneiro ?? 'Não há'}</strong>
            {desova.condicaoLacre && desova.lacreAduaneiro && <small>Encontrado: <b>{desova.lacreAduaneiroEncontrado ?? 'nenhum'}</b></small>}</div>
        </div>
        {desova.condicaoLacre && (
          <p className={`usr-aviso ${desova.condicaoLacre === 'INTEGRO' ? 'dsv-aviso--ok' : 'usr-aviso--erro'}`}>
            {CONDICAO[desova.condicaoLacre]}{desova.fiscal ? `. Liberado com ciência de ${desova.fiscal}: ${desova.motivoLiberacao}` : ''}
            {desova.lacreRompidoEm ? `. Rompido por ${desova.lacreRompidoPor}, ${quando(desova.lacreRompidoEm)}` : ''}
          </p>
        )}
        <FotoCampo token={token} desova={desova} tipo="LACRE" rotulo="lacre" somenteLeitura={desova.status === 'FECHADA'} onFeito={recarregar} onErro={onErro} />
      </section>
      {desova.documentoEm && <p className="usr-aviso dsv-aviso--ok">Documentação confirmada por {desova.documentoPor}, {quando(desova.documentoEm)}: {desova.documentoReferencia}</p>}
      {desova.documentoPendente && (coordenacao
        ? <ConfirmarDocumento token={token} desova={desova} executar={executar} />
        : <p className="usr-aviso usr-aviso--erro">Não abra o contêiner. A coordenação ainda precisa confirmar a documentação.</p>)}
      {desova.status === 'AGUARDANDO_LACRE' && <Conferir token={token} desova={desova} executar={executar} />}
      {desova.status === 'LACRE_DIVERGENTE' && (coordenacao
        ? <Liberar token={token} desova={desova} executar={executar} />
        : <p className="usr-aviso usr-aviso--erro">Não abra o contêiner. A coordenação precisa liberar com ciência do fiscal.</p>)}
      {podeRomper && (semEtiqueta || !desova.documentoPendente) && (
        <div className="dsv-rodape">
          {semEtiqueta
            ? <button type="button" className="usr-btn usr-btn--primario" onClick={() => onIr('bls')}>Gerar as etiquetas que faltam</button>
            : <button type="button" className="usr-btn usr-btn--primario" onClick={romper}>Romper lacre e iniciar desova</button>}
        </div>
      )}
    </>
  );
}
