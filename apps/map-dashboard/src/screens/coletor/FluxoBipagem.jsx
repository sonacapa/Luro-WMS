// Operação guiada: um bipe por passo. Só avança quando o servidor aceita a leitura; o último passo grava.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client.js';
import { sinal } from '../../utils/sinal.js';
import { mensagemDe } from '../ColetorCarregamento.jsx';
import { useLeitor } from './leitor.js';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { confirmar } from '../../components/Dialogo.jsx';
import { useVoltar } from '../../utils/voltar.js';

const INICIO = { indice: 0, valores: {}, dados: {} };

// passos: [{ chave, rotulo, ajuda, conferir?(valor, dados) => { motivo } ou { dados }, Extra? }]
// `bloqueado`: há um cartão de aviso aberto; ao fechar, o cursor volta para o campo.
export function FluxoBipagem({ passos, enviar, Cartao, bloqueado, onErro, onFeito, antes, depois }) {
  const [fluxo, setFluxo] = useState(INICIO);
  const [texto, setTexto] = useState('');
  const [feito, setFeito] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef(null);
  const lendo = useRef(false);
  const vivo = useRef(true);
  const chave = useRef(null);
  const passo = passos[fluxo.indice];
  useLeitor(campo);
  const ultimo = fluxo.indice === passos.length - 1;

  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  useEffect(() => { if (!bloqueado) campo.current?.focus(); }, [fluxo.indice, bloqueado]);

  function irPara(indice) {
    setTexto('');
    setFluxo((f) => ({ ...f, indice, valores: Object.fromEntries(passos.slice(0, indice).map((p) => [p.chave, f.valores[p.chave]])) }));
  }
  useVoltar(fluxo.indice > 0, () => { if (!lendo.current) irPara(fluxo.indice - 1); });

  function negar(motivo) { sinal(false); onErro(motivo); }

  // Se a rede cair, repetir a mesma leitura usa a mesma chave: o servidor não grava duas vezes.
  async function gravar(valores, confirmado) {
    const assinatura = JSON.stringify([valores, confirmado]);
    if (chave.current?.assinatura !== assinatura) chave.current = { assinatura, id: globalThis.crypto.randomUUID() };
    try {
      const r = await enviar(valores, chave.current.id, fluxo.dados, confirmado);
      chave.current = null;
      if (!vivo.current) return;
      if (r.resultado === 'ALLOW') { sinal(true); setFeito(r.mensagem); setFluxo(INICIO); onFeito?.(); return; }
      // A posição já tem carga: nada foi gravado. A pessoa vê o lote e a quantidade e decide. Se cancelar, bipa outra posição.
      if (r.resultado === 'CONFIRMAR') {
        sinal(false);
        const sim = await confirmar(r.mensagem, r.outroLote ? 'Posição com carga de outro lote' : 'Esta posição já tem carga', 'Guardar aqui');
        if (sim && vivo.current) await gravar(valores, r.etiquetas);
        return;
      }
      // Problema na carga (e não na posição): volta para bipar a etiqueta e ver a situação atual.
      if (r.campo !== passo.chave) irPara(0);
      negar(r.mensagem);
    } catch (error) {
      if (error instanceof ApiError) chave.current = null;
      throw error;
    }
  }

  async function ler(lido) {
    const valor = lido.trim().toUpperCase();
    if (!valor || lendo.current) return;
    lendo.current = true;
    setOcupado(true); setTexto(''); setFeito('');
    try {
      const r = passo.conferir ? await passo.conferir(valor, fluxo.dados) : {};
      if (!vivo.current) return;
      if (r.motivo) { negar(r.motivo); return; }
      const valores = { ...fluxo.valores, [passo.chave]: valor };
      if (ultimo) { await gravar(valores); return; }
      sinal(true);
      setFluxo({ indice: fluxo.indice + 1, valores, dados: { ...fluxo.dados, ...r.dados } });
    } catch (error) { if (vivo.current) negar(mensagemDe(error)); } finally {
      lendo.current = false;
      if (vivo.current) setOcupado(false);
    }
  }
  // Sugestão tocada só preenche o campo, já selecionado: um bipe por cima substitui, e Confirmar grava.
  function sugerir(codigo) {
    setTexto(codigo);
    requestAnimationFrame(() => { campo.current?.focus(); campo.current?.select(); });
  }

  return (
    <section className="col-conteudo">
      <ol className="col-passos" aria-label={`Passo ${fluxo.indice + 1} de ${passos.length}`}>
        {passos.map((p, i) => (
          <li key={p.chave} aria-current={i === fluxo.indice ? 'step' : undefined} className={i < fluxo.indice ? 'col-passos__feito' : ''}>
            {i + 1}. {p.curto}{i < fluxo.indice && <small> (feito)</small>}
          </li>
        ))}
      </ol>
      {feito && <p className="col-feito" role="status">{feito}</p>}
      {antes?.(fluxo.indice, sugerir)}
      {fluxo.indice > 0 && (passo.Destaque ? <passo.Destaque dados={fluxo.dados} onEscolher={sugerir} /> : <div role="status"><Cartao dados={fluxo.dados} /></div>)}
      <form className="col-passo" onSubmit={(e) => { e.preventDefault(); ler(campo.current.value); }}>
        <label className="col-campo"><span>{passo.rotulo}</span>
          <input ref={campo} className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} readOnly={ocupado}
            placeholder="Bipe ou digite" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        <BotaoCamera campo={campo} />
        <p className="col-ajuda">{typeof passo.ajuda === 'function' ? passo.ajuda(fluxo.dados) : passo.ajuda}</p>
        {(texto.trim() || ocupado) && <button type="submit" className="col-botao" disabled={ocupado}>{ocupado ? 'Conferindo…' : ultimo ? 'Confirmar' : 'Continuar'}</button>}
      </form>
      {passo.Extra && <div onClick={() => campo.current?.focus({ preventScroll: true })}><passo.Extra dados={fluxo.dados} onEscolher={sugerir} /></div>}
      {depois?.(fluxo.indice, sugerir)}
    </section>
  );
}
