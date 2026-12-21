// Desova no coletor, na ordem do fluxo: 1. Fila, 2. Lacre, 3. Coleta (com avaria e divergência), 4. Inspeção de 7 pontos.
import { useCallback, useEffect, useState } from 'react';
import {
  cancelarEtiqueta, conferirLacre, desovasAbertas, detalheDesova, gerarEtiqueta, registrarDivergencia,
} from '../api/desova.js';
import { EtiquetaVolume } from '../components/CodigoBarras.jsx';
import { mensagemDe } from './ColetorCarregamento.jsx';

const ETAPAS = [['fila', '1. Fila'], ['lacre', '2. Lacre'], ['coleta', '3. Coleta'], ['sete', '4. 7 Pontos']];
const AVARIAS = ['Amassada', 'Molhada', 'Rasgada / rompida', 'Contaminada'];
const PONTOS = ['Parede frontal', 'Lado esquerdo', 'Lado direito', 'Piso', 'Teto', 'Portas internas e externas', 'Parte inferior e vedação'];

// Etapa conforme o status da desova: lacre antes da contagem, contagem até a inspeção.
const etapaDoStatus = (status) => (status === 'AGUARDANDO_LACRE' || status === 'LACRE_DIVERGENTE' ? 'lacre' : 'coleta');

function Abas({ atual, habilitadas, onIr }) {
  return (
    <div className="col-chips" role="tablist" aria-label="Etapas da desova">
      {ETAPAS.map(([id, rotulo]) => (
        <button key={id} type="button" role="tab" aria-selected={atual === id}
          className={`col-chip${atual === id ? ' col-chip--ativa' : ''}`} disabled={!habilitadas.includes(id)} onClick={() => onIr(id)}>
          {rotulo}
        </button>
      ))}
    </div>
  );
}

function Lacre({ token, desova, onResultado, onFeito }) {
  const [lacre, setLacre] = useState('');
  const [rompido, setRompido] = useState(false);
  async function conferir() {
    try {
      const r = await conferirLacre(token, desova.id, { lacre, rompido });
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      onFeito();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  return (
    <div className="col-acoes">
      <p className="col-ajuda">Confira o número do lacre na porta do contêiner antes de abrir.</p>
      <label className="col-campo"><span>Conferir número do lacre</span>
        <input className="col-input" value={lacre} onChange={(e) => setLacre(e.target.value.toUpperCase())} placeholder="Lacre encontrado" autoFocus />
      </label>
      <label className="col-ajuda"><input type="checkbox" checked={rompido} onChange={(e) => setRompido(e.target.checked)} /> Lacre rompido ou violado</label>
      <button type="button" className="col-botao" onClick={conferir}>Confirmar lacre e iniciar coleta</button>
    </div>
  );
}

function Coleta({ token, desova, detalhe, onResultado, onFeito }) {
  const [loteId, setLoteId] = useState(detalhe.lotes[0]?.id ?? null);
  const [volumes, setVolumes] = useState('1');
  const [ultima, setUltima] = useState(null);
  const [temAvaria, setTemAvaria] = useState(false);
  const [avaria, setAvaria] = useState({ tipo: '', quantidade: '1', observacao: '', etiqueta: '' });
  const [falta, setFalta] = useState({ tipo: 'FALTA', quantidade: '1', observacao: '' });
  const lote = detalhe.lotes.find((l) => l.id === loteId);
  const restam = lote ? Math.max(lote.declarado - lote.contado, 0) : 0;

  async function gerar() {
    try {
      const r = await gerarEtiqueta(token, desova.id, { loteId, volumes: Number(volumes) });
      if (r.resultado === 'ALLOW') {
        setUltima({ ...r, volumes: Number(volumes), conteiner: desova.conteiner });
        setVolumes('1');
        onFeito();
      } else onResultado({ ok: false, texto: r.mensagem });
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  async function cancelarUltima() {
    try {
      await cancelarEtiqueta(token, desova.id, ultima.etiqueta);
      setUltima(null);
      onResultado({ ok: true, texto: 'Etiqueta cancelada.' });
      onFeito();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  async function registrarAvaria() {
    if (!avaria.tipo) { onResultado({ ok: false, texto: 'Escolha o tipo de avaria.' }); return; }
    // A API ainda não tem campo de tipo de avaria: o tipo vai no início da observação.
    const observacao = `Tipo: ${avaria.tipo}. ${avaria.observacao}`.trim();
    try {
      const r = await registrarDivergencia(token, desova.id, {
        loteId, tipo: 'AVARIA', quantidade: Number(avaria.quantidade), observacao, etiqueta: avaria.etiqueta,
      });
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      if (r.resultado === 'ALLOW') { setAvaria({ tipo: '', quantidade: '1', observacao: '', etiqueta: '' }); setTemAvaria(false); onFeito(); }
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  async function registrarFalta() {
    try {
      const r = await registrarDivergencia(token, desova.id, { loteId, tipo: falta.tipo, quantidade: Number(falta.quantidade), observacao: falta.observacao });
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      if (r.resultado === 'ALLOW') { setFalta({ tipo: 'FALTA', quantidade: '1', observacao: '' }); onFeito(); }
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }

  return (
    <>
      <div className="col-campo">
        <span>Lote (BL house)</span>
        <div className="col-chips">
          {detalhe.lotes.map((l) => (
            <button key={l.id} type="button" className={`col-chip${l.id === loteId ? ' col-chip--ativa' : ''}`} onClick={() => setLoteId(l.id)}>
              {l.houseBl} <small>{l.contado}/{l.declarado} · {l.regime}</small>
            </button>
          ))}
        </div>
      </div>

      {lote && (
        <div className="col-card-desova">
          <div className="col-cabeca-lote">
            <div><small>Lote {lote.houseBl} · {lote.regime}</small><strong>{lote.consignatario}</strong></div>
            <span className="col-restam">Restam {restam}/{lote.declarado}</span>
          </div>
          <div className="col-barra"><i style={{ width: `${lote.declarado ? (lote.contado / lote.declarado) * 100 : 0}%` }} /></div>

          <label className="col-campo"><span>Volumes nesta etiqueta</span>
            <input className="col-input" type="number" min="1" value={volumes} onChange={(e) => setVolumes(e.target.value)} />
          </label>
          <button type="button" className="col-botao" onClick={gerar}>Registrar etiqueta e subtrair lote</button>
        </div>
      )}

      {ultima && (
        <div className="col-acoes">
          <EtiquetaVolume etiqueta={ultima} />
          <div className="col-acoes-linha">
            <button type="button" className="col-botao" onClick={() => window.print()}>Imprimir</button>
            <button type="button" className="col-botao col-botao--secundario" onClick={cancelarUltima}>Cancelar esta etiqueta</button>
          </div>
        </div>
      )}

      <div className="col-card-desova">
        <span className="col-etiqueta-tom">Possui avaria?</span>
        <div className="col-seg">
          <button type="button" className={!temAvaria ? 'on' : ''} onClick={() => setTemAvaria(false)}>Não</button>
          <button type="button" className={temAvaria ? 'on-alerta' : ''} onClick={() => setTemAvaria(true)}>Sim (Avaria)</button>
        </div>

        {temAvaria && (
          <div className="col-acoes">
            <span className="col-etiqueta-tom">Tipo de avaria (obrigatório)</span>
            <div className="col-chips">
              {AVARIAS.map((t) => (
                <button key={t} type="button" className={`col-chip${avaria.tipo === t ? ' col-chip--ativa' : ''}`} onClick={() => setAvaria((a) => ({ ...a, tipo: t }))}>{t}</button>
              ))}
            </div>
            <label className="col-campo"><span>Volumes avariados</span>
              <input className="col-input" type="number" min="1" value={avaria.quantidade} onChange={(e) => setAvaria((a) => ({ ...a, quantidade: e.target.value }))} />
            </label>
            <label className="col-campo"><span>Observação (obrigatória)</span>
              <input className="col-input" value={avaria.observacao} onChange={(e) => setAvaria((a) => ({ ...a, observacao: e.target.value }))} placeholder="Descreva a avaria" />
            </label>
            <label className="col-campo"><span>Etiqueta do volume avariado</span>
              <input className="col-input" value={avaria.etiqueta} onChange={(e) => setAvaria((a) => ({ ...a, etiqueta: e.target.value.toUpperCase() }))} placeholder="Bipe a etiqueta" />
            </label>
            <button type="button" className="col-botao col-botao--perigo" onClick={registrarAvaria}>Registrar avaria</button>
          </div>
        )}

        <span className="col-etiqueta-tom">Divergência de quantidade</span>
        <div className="col-seg">
          <button type="button" className={falta.tipo === 'FALTA' ? 'on-alerta' : ''} onClick={() => setFalta((f) => ({ ...f, tipo: 'FALTA' }))}>Falta</button>
          <button type="button" className={falta.tipo === 'SOBRA' ? 'on' : ''} onClick={() => setFalta((f) => ({ ...f, tipo: 'SOBRA' }))}>Sobra</button>
        </div>
        <label className="col-campo"><span>Quantidade de volumes</span>
          <input className="col-input" type="number" min="1" value={falta.quantidade} onChange={(e) => setFalta((f) => ({ ...f, quantidade: e.target.value }))} />
        </label>
        <label className="col-campo"><span>Observação</span>
          <input className="col-input" value={falta.observacao} onChange={(e) => setFalta((f) => ({ ...f, observacao: e.target.value }))} placeholder="Observação (opcional)" />
        </label>
        <button type="button" className="col-botao col-botao--secundario" onClick={registrarFalta}>Registrar divergência</button>
        <p className="col-ajuda">Sobra, acréscimo ou peso fora de ±5% bloqueia o lote automaticamente.</p>
      </div>
    </>
  );
}

function SetePontos({ detalhe }) {
  const [marcados, setMarcados] = useState({});
  const todosLotes = detalhe.lotes.every((l) => l.contado >= l.declarado);
  return (
    <div className="col-acoes">
      <div className="col-cabeca-lote"><strong>Inspeção de 7 pontos</strong><span className="col-restam">{PONTOS.filter((_, i) => marcados[i]).length}/7</span></div>
      {!todosLotes && <p className="col-alerta">Conte todos os lotes antes da inspeção.</p>}
      {PONTOS.map((ponto, i) => (
        <button key={ponto} type="button" className="col-check" disabled={!todosLotes} aria-pressed={!!marcados[i]}
          onClick={() => setMarcados((m) => ({ ...m, [i]: !m[i] }))}>
          {i + 1}. {ponto} <span className={`col-ck${marcados[i] ? ' col-ck--on' : ''}`}>{marcados[i] ? '✓' : ''}</span>
        </button>
      ))}
      <p className="col-ajuda">A inspeção ainda não é gravada no sistema. Ela só confere a checagem na tela.</p>
      <button type="button" className="col-botao" disabled title="Ainda não há endpoint para finalizar a desova pelo coletor">Finalizar desova</button>
    </div>
  );
}

export function VisaoDesova({ token, onResultado, onErro }) {
  const [lista, setLista] = useState(null);
  const [desova, setDesova] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [etapa, setEtapa] = useState('fila');

  const carregarLista = useCallback(() => desovasAbertas(token).then(setLista).catch((e) => onErro(mensagemDe(e))), [token, onErro]);
  const carregarDetalhe = useCallback(() => desova && detalheDesova(token, desova.id).then((d) => {
    setDetalhe(d);
    setEtapa((atual) => (atual === 'fila' ? etapaDoStatus(d.status) : atual));
  }).catch((e) => onErro(mensagemDe(e))), [token, desova, onErro]);
  useEffect(() => { carregarLista(); }, [carregarLista]);
  useEffect(() => { carregarDetalhe(); }, [carregarDetalhe]);

  if (!desova) {
    return (
      <section className="col-conteudo" aria-label="Fila de desova">
        <h1 className="col-titulo">Desova</h1>
        <div className="col-chips">
          <button type="button" className="col-chip col-chip--ativa" disabled>1. Fila</button>
        </div>
        {lista === null && <p className="col-ajuda">Carregando…</p>}
        {lista && lista.length === 0 && <p className="col-ajuda">Nenhuma desova aberta.</p>}
        <ul className="col-lista">
          {(lista ?? []).map((s) => (
            <li key={s.id}>
              <strong>{s.conteiner}</strong>
              <span>BL master {s.masterBl} · {s.lotes} lote(s) · {s.contado}/{s.declarado} volumes{s.doca ? ` · ${s.doca}` : ''}</span>
              <button type="button" className="col-botao" onClick={() => { setDesova(s); setEtapa('fila'); }}>Abrir</button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const habilitadas = ['fila'];
  if (detalhe) {
    habilitadas.push('lacre');
    if (detalhe.status === 'EM_ANDAMENTO') habilitadas.push('coleta', 'sete');
  }

  return (
    <section className="col-conteudo" aria-label="Desova do contêiner">
      <button type="button" className="col-botao col-botao--secundario" onClick={() => { setDesova(null); setDetalhe(null); setEtapa('fila'); carregarLista(); }}>Voltar à fila</button>
      <h1 className="col-titulo">{desova.conteiner}</h1>
      <Abas atual={etapa} habilitadas={habilitadas} onIr={setEtapa} />
      {!detalhe && <p className="col-ajuda">Carregando…</p>}

      {detalhe && etapa === 'lacre' && (
        detalhe.status === 'LACRE_DIVERGENTE'
          ? <p className="col-alerta">Lacre divergente. Desova travada até o coordenador liberar com o fiscal no painel.</p>
          : <Lacre token={token} desova={desova} onResultado={onResultado} onFeito={carregarDetalhe} />
      )}
      {detalhe && etapa === 'coleta' && <Coleta token={token} desova={desova} detalhe={detalhe} onResultado={onResultado} onFeito={carregarDetalhe} />}
      {detalhe && etapa === 'sete' && <SetePontos detalhe={detalhe} />}
      {detalhe?.status === 'FECHADA' && <p className="col-ajuda">Desova fechada. As etiquetas seguem para o endereçamento.</p>}
    </section>
  );
}
