// Troca de etiqueta de BL desconsolidado: bipa a antiga, escolhe o BL house, imprime e cola a nova.
import { confirmar } from '../components/Dialogo.jsx';
import { useEffect, useRef, useState } from 'react';
import { consultarTroca, trocarEtiqueta } from '../api/coletor.js';
import { FolhaEtiquetas } from '../components/CodigoBarras.jsx';
import { useLeitor } from './coletor/leitor.js';
import { BotaoCamera } from '../components/BotaoCamera.jsx';
import { useVoltar } from '../utils/voltar.js';
import { mensagemDe } from './ColetorCarregamento.jsx';

const descricao = (l) => [l.consignatario, l.mercadoria, l.marcas].filter(Boolean).join(' · ');

function EscolherBl({ troca, onTrocar, onCancelar }) {
  const [loteId, setLoteId] = useState(troca.lotes.length === 1 ? troca.lotes[0].id : null);
  const [volumes, setVolumes] = useState(String(troca.volumes));
  const [enviando, setEnviando] = useState(false);
  const lote = troca.lotes.find((l) => l.id === loteId);
  const n = Number(volumes);
  const valido = volumes.trim() !== '' && (n === troca.volumes || (Number.isInteger(n) && n >= 1 && n < troca.volumes));

  async function enviar(e) {
    e.preventDefault();
    const excesso = lote.contado + n - lote.declarado;
    if (excesso > 0 && !(await confirmar(`O BL ${lote.houseBl} passa do manifestado em ${excesso} volume(s). Registrar como sobra?`))) return;
    setEnviando(true);
    await onTrocar({ etiqueta: troca.etiqueta, loteId, volumes: n, volumesNaEtiqueta: troca.volumes, sobra: excesso > 0 });
    setEnviando(false);
  }
  return (
    <form className="col-troca" onSubmit={enviar}>
      <p className="col-ajuda">
        <strong>{troca.etiqueta}</strong> · {troca.volumes} volume(s) · {troca.endereco ?? 'sem posição'}<br />
        Lote antigo {troca.lote}, BL {troca.houseBl}{troca.travas > 0 && <><br /><span className="col-alerta">Etiqueta travada: a nova também sai travada.</span></>}
      </p>
      <div className="col-troca__bls" role="group" aria-label="BL da carga">
        {troca.lotes.map((l) => (
          <button key={l.id} type="button" className="col-opcao" aria-pressed={l.id === loteId} onClick={() => setLoteId(l.id)}>
            <strong>BL {l.houseBl}</strong>
            <small>Lote {l.lote} · recebidos {l.contado} de {l.declarado}</small>
            <small>{descricao(l)}</small>
          </button>
        ))}
      </div>
      <label className="col-campo"><span>Volumes deste BL na etiqueta</span>
        <input className="col-input" inputMode="numeric" autoComplete="off" value={volumes} onFocus={(e) => e.target.select()} onChange={(e) => setVolumes(e.target.value)} />
      </label>
      {valido && n < troca.volumes && <p className="col-ajuda">Os outros {troca.volumes - n} continuam na etiqueta antiga. Bipe de novo para trocar o resto.</p>}
      <div className="col-acoes">
        <button type="submit" className="col-botao" disabled={!lote || !valido || enviando}>{lote ? 'Trocar etiqueta' : 'Escolha o BL da carga'}</button>
        <button type="button" className="col-botao col-botao--secundario" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}

function NovaEtiqueta({ feita, onProxima }) {
  const [folha, setFolha] = useState([feita.nova]);
  return (
    <>
      <p className="col-ajuda" role="status">{feita.mensagem}</p>
      <div className="col-troca__nova"><strong>{feita.nova.etiqueta}</strong><span>Lote {feita.nova.lote} · BL {feita.nova.houseBl} · {feita.nova.volumes} volume(s)</span></div>
      <p className="col-ajuda">{feita.pendentes > 0 ? `Falta trocar ${feita.pendentes} etiqueta(s) deste BL.` : 'Todas as etiquetas deste BL foram trocadas.'}</p>
      <div className="col-acoes">
        <button type="button" className="col-botao" onClick={onProxima}>Próxima etiqueta</button>
        <button type="button" className="col-botao col-botao--secundario" onClick={() => setFolha([feita.nova])}>Imprimir de novo</button>
      </div>
      <FolhaEtiquetas etiquetas={folha} conteiner={feita.conteiner} />
    </>
  );
}

export function VisaoTrocar({ token, bloqueado, onResultado }) {
  const [codigo, setCodigo] = useState('');
  const [troca, setTroca] = useState(null);
  const [feita, setFeita] = useState(null);
  const campo = useRef(null);
  useLeitor(campo);
  useEffect(() => { if (!troca && !feita && !bloqueado) campo.current?.focus(); }, [troca, feita, bloqueado]);
  useVoltar(Boolean(troca || feita), () => { setTroca(null); setFeita(null); });

  async function bipar(e) {
    e.preventDefault();
    const lido = codigo.trim().toUpperCase();
    if (!lido) return;
    setCodigo('');
    try { setTroca(await consultarTroca(token, lido)); } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  async function trocar(dados) {
    try {
      const r = await trocarEtiqueta(token, dados);
      if (r.resultado !== 'ALLOW') { onResultado({ ok: false, texto: r.mensagem }); if (r.motivo === 'ETIQUETA_MUDOU') setTroca(null); return; }
      setTroca(null);
      setFeita(r);
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }

  return (
    <section className="col-conteudo" aria-label="Troca de etiqueta">
      {feita && <NovaEtiqueta feita={feita} onProxima={() => setFeita(null)} />}
      {troca && <EscolherBl troca={troca} onTrocar={trocar} onCancelar={() => setTroca(null)} />}
      {!troca && !feita && (
        <form className="col-passo" onSubmit={bipar}>
          <label className="col-campo"><span>Bipe a etiqueta antiga</span>
            <input ref={campo} className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Bipe ou digite" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
          </label>
          <BotaoCamera campo={campo} />
          <p className="col-ajuda">Para carga de BL desconsolidado.</p>
          <button type="submit" className="col-botao" disabled={!codigo.trim()}>Continuar</button>
        </form>
      )}
    </section>
  );
}
