// Etapa 2: o conferente informa o lacre que está no contêiner, sem ver o manifestado, e registra o rompimento. Divergente só segue com a coordenação e o fiscal.
import { useRef, useState } from 'react';
import { confirmar } from '../../components/Dialogo.jsx';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { Pares } from '../../components/Pecas.jsx';
import { useLeitor } from '../coletor/leitor.js';
import { conferirLacre, liberarLacre, romperLacre } from '../../api/desova.js';
import { Campo, FotoCampo, faltaEtiquetar, quando } from './comum.jsx';

const CONDICAO = { INTEGRO: 'Íntegro', DIVERGENTE: 'Divergente', ROMPIDO: 'Já estava rompido', AUSENTE: 'Ausente' };
const temFotoDoLacre = (d) => d.fotos.some((f) => f.tipo === 'LACRE');

function FotoDoLacre({ token, desova, onFoto, onErro }) {
  const tem = temFotoDoLacre(desova);
  return (
    <section className="usr-card dsv-linha">
      <span><b>Foto do lacre</b><br /><small>{tem ? 'Registrada' : 'Obrigatória antes de conferir'}</small></span>
      <FotoCampo token={token} desova={desova} tipo="LACRE" somenteLeitura={desova.status === 'FECHADA'} onFeito={onFoto} onErro={onErro} />
    </section>
  );
}

function Conferir({ token, desova, executar, onFoto, onErro }) {
  const [lacre, setLacre] = useState('');
  const [aduaneiro, setAduaneiro] = useState('');
  const [rompido, setRompido] = useState(false);
  const campo = useRef(null);
  useLeitor(campo);
  async function enviar(e) {
    e.preventDefault();
    if (!temFotoDoLacre(desova)) { onErro('Tire a foto do lacre antes de conferir.'); return; }
    const vazio = !lacre.trim() || (desova.temLacreAduaneiro && !aduaneiro.trim());
    if (vazio && !rompido && !(await confirmar('Há lacre sem número. Registrar como ausente? A desova será travada.'))) return;
    await executar(() => conferirLacre(token, desova.id, { lacre, lacreAduaneiro: aduaneiro, rompido }), { mostrarOk: true });
  }
  return (
    <>
      <div className="dsv-chamada"><h2>Informe o lacre que está no contêiner</h2><p>O sistema compara com o manifesto e avisa se bateu.</p></div>
      <form id="lacre" className="usr-card dsv-form dsv-lacre" onSubmit={enviar}>
        <Campo rotulo="Lacre de origem"><input ref={campo} className="usr-input dsv-bipe" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Bipe ou digite" value={lacre} onChange={(e) => setLacre(e.target.value)} /></Campo>
        {desova.temLacreAduaneiro && <Campo rotulo="Lacre aduaneiro" autoCapitalize="characters" placeholder="Bipe ou digite" value={aduaneiro} onChange={(e) => setAduaneiro(e.target.value)} />}
        <BotaoCamera campo={campo} />
      </form>
      <FotoDoLacre token={token} desova={desova} onFoto={onFoto} onErro={onErro} />
      <label className="dsv-marcar"><input type="checkbox" checked={rompido} onChange={(e) => setRompido(e.target.checked)} />O lacre já está rompido ou violado</label>
      <div className="dsv-rodape">
        <button type="submit" form="lacre" className="usr-btn usr-btn--primario">Conferir lacre</button>
        <p>Se não bater, a desova trava e a coordenação é avisada.</p>
      </div>
    </>
  );
}

// `onLiberar` recebe a ação pronta: na etapa ela atualiza o contêiner; na fila, a lista.
export function LiberarLacre({ token, desova, onLiberar }) {
  const [fiscal, setFiscal] = useState('');
  const [motivo, setMotivo] = useState('');
  return (
    <form className="dsv-grade" onSubmit={(e) => { e.preventDefault(); onLiberar(() => liberarLacre(token, desova.id, { fiscal, motivo })); }}>
      <Campo rotulo="Fiscal ciente" placeholder="Nome e matrícula" required value={fiscal} onChange={(e) => setFiscal(e.target.value)} />
      <Campo rotulo="Motivo da liberação" required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <button type="submit" className="usr-btn usr-btn--primario">Liberar desova</button>
    </form>
  );
}

// O manifestado só aparece depois da conferência e nunca para o conferente quando não confere (o servidor nem envia).
const lacresLidos = (d) => [
  ['Origem encontrado', d.lacreEncontrado ?? 'Nenhum'], !d.lacreOculto && ['Origem no manifesto', d.lacreOrigem ?? 'Não há'],
  d.temLacreAduaneiro && ['Aduaneiro encontrado', d.lacreAduaneiroEncontrado ?? 'Nenhum'], d.temLacreAduaneiro && !d.lacreOculto && ['Aduaneiro no manifesto', d.lacreAduaneiro ?? 'Não há'],
];

export function EtapaLacre({ token, desova, coordenacao, executar, onFoto, onErro, onIr }) {
  if (desova.status === 'AGUARDANDO_LACRE') return <Conferir token={token} desova={desova} executar={executar} onFoto={onFoto} onErro={onErro} />;
  const semEtiqueta = desova.lotes.some((l) => faltaEtiquetar(l) > 0);
  const podeRomper = desova.status === 'EM_ANDAMENTO' && !desova.lacreRompidoEm;
  const integro = desova.condicaoLacre === 'INTEGRO';
  async function romper() {
    if (!(await confirmar(`Romper o lacre do contêiner ${desova.conteiner} e iniciar a desova?`, 'Romper lacre?'))) return;
    const r = await executar(() => romperLacre(token, desova.id));
    if (r?.resultado === 'ALLOW') onIr('conferencia');
  }
  if (desova.status === 'LACRE_DIVERGENTE') {
    return (
      <>
        <section className="pc-destaque dsv-pare"><span>Lacre divergente</span><h2>Não abra o contêiner</h2><p>{coordenacao ? 'Para seguir, registre o fiscal ciente e o motivo.' : 'A coordenação já foi avisada e precisa liberar com ciência do fiscal.'}</p></section>
        <section className="usr-card dsv-form"><Pares itens={lacresLidos(desova)} />{coordenacao && <LiberarLacre token={token} desova={desova} onLiberar={executar} />}</section>
        <FotoDoLacre token={token} desova={desova} onFoto={onFoto} onErro={onErro} />
      </>
    );
  }
  return (
    <>
      {podeRomper && <p className="dsv-faixa dsv-faixa--ok">{integro ? 'Lacre conferido: bate com o manifesto. Pode abrir.' : 'Liberado pela coordenação. Pode abrir.'}</p>}
      <section className="usr-card dsv-form">
        <div className="dsv-linha"><span><b>{desova.temLacreAduaneiro ? 'Lacre de origem e aduaneiro' : 'Lacre de origem'}</b><br /><small>{desova.lacreRompidoEm ? `Rompido por ${desova.lacreRompidoPor}, ${quando(desova.lacreRompidoEm)}` : 'Conferido no contêiner'}</small></span><span className={`selo selo--${integro ? 'ok' : 'erro'}`}>{CONDICAO[desova.condicaoLacre] ?? 'Sem registro'}</span></div>
        <Pares itens={lacresLidos(desova)} />
        {desova.fiscal && <p className="dsv-nota">Liberado com ciência de {desova.fiscal}: {desova.motivoLiberacao}</p>}
      </section>
      {podeRomper && (
        <>
          <h2 className="pc-titulo">Antes de romper</h2>
          <ul className="pc-lista">
            {[['Etiquetas geradas para todos os BLs', !semEtiqueta], ['Documentação liberada', true], ['Foto do lacre', temFotoDoLacre(desova)]].map(([t, ok]) => <li key={t}><span>{t}</span><span className={`selo selo--${ok ? 'ok' : 'aviso'}`}>{ok ? 'Feito' : 'Falta'}</span></li>)}
          </ul>
        </>
      )}
      <FotoDoLacre token={token} desova={desova} onFoto={onFoto} onErro={onErro} />
      {podeRomper && (
        <div className="dsv-rodape">
          {semEtiqueta
            ? <button type="button" className="usr-btn usr-btn--primario" onClick={() => onIr('bls')}>Gerar as etiquetas que faltam</button>
            : <button type="button" className="usr-btn usr-btn--primario" onClick={romper}>Romper lacre e começar</button>}
          <p>O rompimento fica gravado com seu nome e o horário.</p>
        </div>
      )}
    </>
  );
}
