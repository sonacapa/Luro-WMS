// Etapa 4: vistoria de 7 pontos do contêiner vazio, com foto de cada ponto, e fechamento pela coordenação.
import { useState } from 'react';
import { confirmar } from '../../components/Dialogo.jsx';
import { fecharDesova, registrarPonto } from '../../api/desova.js';
import { Progresso } from '../../components/Pecas.jsx';
import { Campo, FotoCampo, Miniatura, mensagem, quando } from './comum.jsx';
import { FotosDesova, fotoQueFalta, temFotoVazio } from './FotosDesova.jsx';

const PONTOS = ['Parede frontal', 'Lado esquerdo', 'Lado direito', 'Piso', 'Teto', 'Portas internas e externas', 'Parte inferior e vedação'];

function Ponto({ token, desova, numero, nome, onMudar, onFoto, onErro }) {
  const salvo = desova.pontos.find((p) => p.ponto === numero);
  const [problema, setProblema] = useState(false);
  const [mudando, setMudando] = useState(false);
  const [observacao, setObservacao] = useState('');
  const fechada = desova.status === 'FECHADA';
  async function salvar(ok) {
    const novo = { ponto: numero, ok, observacao: ok ? null : observacao };
    // A resposta aparece na hora; se o servidor recusar ou a rede cair, volta ao que estava.
    const trocar = (p) => onMudar((d) => ({ ...d, pontos: [...d.pontos.filter((x) => x.ponto !== numero), ...(p ? [p] : [])] }));
    trocar(novo);
    setProblema(false);
    setMudando(false);
    try { await registrarPonto(token, desova.id, novo); setObservacao(''); } catch (error) {
      trocar(salvo);
      setProblema(!ok);
      onErro(`${numero}. ${nome}: ${mensagem(error)}`);
    }
  }
  const comFoto = desova.fotos.some((f) => f.tipo === `PONTO_${numero}`);
  const responder = salvo && !mudando ? null : 'perguntar';
  // Tocar em "Em ordem" grava a resposta e já abre a câmera. O campo da foto continua na tela enquanto a câmera está aberta: se ele saísse, a foto se perderia.
  const respondendo = Boolean(responder) && !problema;
  const mostraCamera = !fechada && !comFoto && (respondendo || !responder);
  return (
    <li>
      <b>{numero}. {nome}{salvo?.ok === false && <small>{salvo.observacao}</small>}</b>
      <span className="usr-acoes">
        {fechada && !salvo && <span className="selo selo--neutro">Sem registro</span>}
        {salvo && !responder && <span className={`selo selo--${salvo.ok ? 'ok' : 'erro'}`}>{salvo.ok ? 'Em ordem' : 'Com problema'}{comFoto ? ', com foto' : ', falta foto'}</span>}
        {mostraCamera && <FotoCampo token={token} desova={desova} tipo={`PONTO_${numero}`} rotulo={nome} texto={respondendo ? 'Em ordem' : 'Tirar foto'} onTocar={respondendo ? () => salvar(true) : undefined} semLista onFeito={onFoto} onErro={onErro} />}
        {salvo && !responder && !fechada && <button type="button" className="usr-btn usr-btn--linha" aria-label={`Mudar resposta de ${nome}`} onClick={() => setMudando(true)}>Mudar</button>}
        {!fechada && respondendo && comFoto && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => salvar(true)}>Em ordem</button>}
        {!fechada && respondendo && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setProblema(true)}>Problema</button>}
      </span>
      {problema && (
        <form className="dsv-form" onSubmit={(e) => { e.preventDefault(); salvar(false); }}>
          <Campo rotulo="Descreva o problema" required autoFocus value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          <span className="usr-acoes"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setProblema(false)}>Cancelar</button><button type="submit" className="usr-btn usr-btn--primario">Salvar problema</button></span>
        </form>
      )}
    </li>
  );
}

// Fotos dos pontos já respondidos, na ordem da vistoria.
function Galeria({ token, desova }) {
  const fotos = PONTOS.flatMap((nome, i) => desova.fotos.filter((f) => f.tipo === `PONTO_${i + 1}`).map((f) => [nome, f]));
  if (fotos.length === 0) return null;
  return <ul className="dsv-galeria">{fotos.map(([nome, f]) => <li key={f.id}><Miniatura token={token} desovaId={desova.id} foto={f} /><small>{nome}</small></li>)}</ul>;
}

export function EtapaVistoria({ token, desova, coordenacao, executar, onMudar, onFoto, onErro }) {
  const [justificativa, setJustificativa] = useState('');
  const feitos = PONTOS.filter((_, i) => desova.pontos.some((p) => p.ponto === i + 1) && desova.fotos.some((f) => f.tipo === `PONTO_${i + 1}`)).length;
  const exigeJustificativa = desova.condicaoLacre !== 'INTEGRO' || desova.divergencias.length > 0 || desova.lotes.some((l) => l.pendencias.length > 0) || desova.pontos.some((p) => !p.ok);
  const fechada = desova.status === 'FECHADA';
  const pronta = feitos === PONTOS.length && temFotoVazio(desova);
  async function fechar(e) {
    e.preventDefault();
    if (await confirmar(`Fechar a desova do contêiner ${desova.conteiner}? Depois de fechada ela não aceita mais registros.`, 'Fechar desova?')) executar(() => fecharDesova(token, desova.id, { justificativa }), { mostrarOk: true });
  }
  const falta = fotoQueFalta(desova);
  const sequencia = <FotosDesova token={token} desova={desova} onFoto={onFoto} onErro={onErro} />;
  return (
    <>
      {falta && sequencia}
      <Progresso feito={feitos} total={PONTOS.length} texto={`${feitos} de ${PONTOS.length} pontos vistoriados`} />
      {fechada && <p className="dsv-faixa dsv-faixa--ok">Fechada por {desova.fechadaPor}, {quando(desova.fechadaEm)}.{desova.justificativa ? ` Justificativa: ${desova.justificativa}` : ''}</p>}
      <ul className="pc-lista dsv-pontos">
        {PONTOS.map((nome, i) => <Ponto key={nome} token={token} desova={desova} numero={i + 1} nome={nome} onMudar={onMudar} onFoto={onFoto} onErro={onErro} />)}
      </ul>
      {!fechada && feitos < PONTOS.length && <p className="dsv-nota">Ao tocar em Em ordem, a câmera abre para a foto daquele ponto.</p>}
      <Galeria token={token} desova={desova} />
      {!falta && sequencia}
      {!fechada && pronta && (coordenacao ? (
        <form className="usr-card dsv-form" onSubmit={fechar}>
          <h2>Fechar desova</h2>
          <Campo rotulo={exigeJustificativa ? 'Justificativa (há ocorrência, lote pendente, problema ou lacre não íntegro)' : 'Observação (opcional)'} required={exigeJustificativa} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
          <button type="submit" className="usr-btn usr-btn--primario">Fechar desova</button>
        </form>
      ) : <p className="dsv-faixa dsv-faixa--ok">Vistoria completa. Falta a coordenação fechar a desova.</p>)}
    </>
  );
}
