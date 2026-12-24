// Etapa 4: vistoria de 7 pontos do contêiner vazio, com foto de cada ponto, e fechamento pela coordenação.
import { useState } from 'react';
import { confirmar } from '../../components/Dialogo.jsx';
import { fecharDesova, registrarPonto } from '../../api/desova.js';
import { Campo, FotoCampo, mensagem, quando } from './comum.jsx';
import { FotosDesova, temFotoVazio } from './FotosDesova.jsx';

const PONTOS = ['Parede frontal', 'Lado esquerdo', 'Lado direito', 'Piso', 'Teto', 'Portas internas e externas', 'Parte inferior e vedação'];

function Ponto({ token, desova, numero, nome, onMudar, onFoto, onErro }) {
  const salvo = desova.pontos.find((p) => p.ponto === numero);
  const [problema, setProblema] = useState(false);
  const [observacao, setObservacao] = useState('');
  const fechada = desova.status === 'FECHADA';
  async function salvar(ok) {
    const novo = { ponto: numero, ok, observacao: ok ? null : observacao };
    // A resposta aparece na hora; se o servidor recusar ou a rede cair, volta ao que estava.
    const trocar = (p) => onMudar((d) => ({ ...d, pontos: [...d.pontos.filter((x) => x.ponto !== numero), ...(p ? [p] : [])] }));
    trocar(novo);
    setProblema(false);
    try { await registrarPonto(token, desova.id, novo); setObservacao(''); } catch (error) {
      trocar(salvo);
      setProblema(!ok);
      onErro(`${numero}. ${nome}: ${mensagem(error)}`);
    }
  }
  return (
    <section className="usr-card dsv-ponto">
      <h2>{numero}. {nome}</h2>
      {fechada
        ? <p className="dsv-nota">{salvo ? (salvo.ok ? 'Em ordem' : `Problema: ${salvo.observacao}`) : 'Sem registro'}</p>
        : (
          <div className="dsv-alternar" role="group" aria-label={nome}>
            <button type="button" aria-pressed={!problema && salvo?.ok === true} onClick={() => { setProblema(false); salvar(true); }}>Em ordem</button>
            <button type="button" aria-pressed={problema || salvo?.ok === false} onClick={() => setProblema(true)}>Com problema</button>
          </div>
        )}
      {!fechada && !problema && salvo?.ok === false && <p className="dsv-nota">Problema: {salvo.observacao}</p>}
      {problema && (
        <form className="dsv-form" onSubmit={(e) => { e.preventDefault(); salvar(false); }}>
          <Campo rotulo="Descreva o problema" required autoFocus value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          <button type="submit" className="usr-btn usr-btn--primario">Salvar problema</button>
        </form>
      )}
      <FotoCampo token={token} desova={desova} tipo={`PONTO_${numero}`} somenteLeitura={fechada} onFeito={onFoto} onErro={onErro} />
    </section>
  );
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
  return (
    <>
      <FotosDesova token={token} desova={desova} onFoto={onFoto} onErro={onErro} />
      <h2 className="dsv-titulo">Contêiner vazio: {feitos} de {PONTOS.length} pontos com resposta e foto</h2>
      {fechada && <p className="usr-aviso">Fechada por {desova.fechadaPor}, {quando(desova.fechadaEm)}.{desova.justificativa ? ` Justificativa: ${desova.justificativa}` : ''}</p>}
      {PONTOS.map((nome, i) => <Ponto key={nome} token={token} desova={desova} numero={i + 1} nome={nome} onMudar={onMudar} onFoto={onFoto} onErro={onErro} />)}
      {!fechada && pronta && (coordenacao ? (
        <form className="usr-card dsv-form" onSubmit={fechar}>
          <h2>Fechar desova</h2>
          <Campo rotulo={exigeJustificativa ? 'Justificativa (há ocorrência, lote pendente, problema ou lacre não íntegro)' : 'Observação (opcional)'} required={exigeJustificativa} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
          <button type="submit" className="usr-btn usr-btn--primario">Fechar desova</button>
        </form>
      ) : <p className="usr-aviso">Vistoria completa. Falta a coordenação fechar a desova.</p>)}
    </>
  );
}
