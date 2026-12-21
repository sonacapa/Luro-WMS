// Desova no coletor, no desenho aprovado: 1. Fila, 2. Lacre, 3. Coleta (com avaria e divergência), 4. Inspeção de 7 pontos.
import { useCallback, useEffect, useState } from 'react';
import {
  cancelarEtiqueta, conferirLacre, desovasAbertas, detalheDesova, gerarEtiqueta, listarDesovas, registrarDivergencia, reverterDesova,
} from '../api/desova.js';
import { EtiquetaVolume } from '../components/CodigoBarras.jsx';
import { mensagemDe } from './ColetorCarregamento.jsx';

const ETAPAS = [['fila', '1. Fila'], ['lacre', '2. Lacre'], ['coleta', '3. Coleta'], ['sete', '4. 7 Pontos']];
const AVARIAS = ['Amassada', 'Molhada', 'Rasgada / rompida', 'Contaminada'];
const PONTOS = ['Parede frontal', 'Lado esquerdo', 'Lado direito', 'Piso', 'Teto', 'Portas internas e externas', 'Parte inferior e vedação'];
const NAO_GRAVA = 'Peso, medida, embalagem e fotos ainda não são gravados pelo sistema.';

// Etapa conforme o status da desova: lacre antes da contagem, contagem até a inspeção.
const etapaDoStatus = (status) => (status === 'AGUARDANDO_LACRE' || status === 'LACRE_DIVERGENTE' ? 'lacre' : 'coleta');

// Foto pela câmera do aparelho. A foto fica só na tela: a API ainda não tem armazenamento de fotos.
function FotoCampo({ rotulo }) {
  const [url, setUrl] = useState(null);
  return (
    <label className={`dz-foto dz-foto--btn${url ? ' dz-foto--ok' : ''}`}>
      <span>📷 {rotulo}</span>
      <small>{url ? 'Capturada' : 'Tirar foto'}</small>
      <input type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) setUrl(URL.createObjectURL(f)); }} />
    </label>
  );
}

function Cabeca({ titulo, subtitulo, onVoltar }) {
  return (
    <div className="dz-head">
      <div className="dz-head-linha">
        <button type="button" className="dz-voltar" onClick={onVoltar} aria-label="Voltar">←</button>
        <div className="dz-titulo">
          <h1>{titulo}</h1>
          <p><span className="dz-ponto" />{subtitulo}</p>
        </div>
      </div>
    </div>
  );
}

function Abas({ atual, habilitadas, onIr }) {
  return (
    <div className="dz-abas" role="tablist" aria-label="Etapas da desova">
      {ETAPAS.map(([id, rotulo]) => {
        const pos = ETAPAS.findIndex(([k]) => k === id);
        const atualPos = ETAPAS.findIndex(([k]) => k === atual);
        const classe = atual === id ? 'dz-aba dz-aba--on' : pos < atualPos ? 'dz-aba dz-aba--feito' : 'dz-aba';
        return (
          <button key={id} type="button" role="tab" aria-selected={atual === id} className={classe}
            disabled={!habilitadas.includes(id)} onClick={() => onIr(id)}>
            {rotulo}
          </button>
        );
      })}
    </div>
  );
}

function Fila({ lista, admin, filtro, onFiltro, onAbrir, onReverter }) {
  const [escolhida, setEscolhida] = useState(null);
  const fechadas = filtro === 'fechadas';
  if (lista === null) return <p className="col-ajuda">Carregando…</p>;
  return (
    <>
      {admin && (
        <div className="dz-seg">
          <button type="button" className={!fechadas ? 'on' : ''} onClick={() => { setEscolhida(null); onFiltro('abertas'); }}>Abertas</button>
          <button type="button" className={fechadas ? 'on' : ''} onClick={() => { setEscolhida(null); onFiltro('fechadas'); }}>Fechadas</button>
        </div>
      )}
      <div className="dz-sect"><h2>{fechadas ? 'Containers fechados' : 'Containers disponíveis'}</h2><span>{lista.length} {fechadas ? 'fechados' : 'disponíveis'}</span></div>
      {lista.length === 0 && <p className="col-ajuda">Nenhuma desova aberta.</p>}
      {lista.map((s) => (
        <button key={s.id} type="button" className={`dz-card${escolhida?.id === s.id ? ' dz-card--sel' : ''}`} onClick={() => setEscolhida(s)}>
          <div className="dz-cid"><b>{s.conteiner}</b><span className="dz-tag">CHEIO</span></div>
          <div className="dz-linha"><span>{s.doca ?? 'Sem doca'} · BL master {s.masterBl}</span></div>
          <div className="dz-linha"><span><b>{s.lotes}</b> lotes</span><span><b>{s.contado}/{s.declarado}</b> volumes</span></div>
        </button>
      ))}
      {escolhida && (
        <div className="dz-card dz-card--sel">
          <span className="dz-rotulo">Container selecionado</span>
          <div className="dz-cid"><b>{escolhida.conteiner}</b><span className="dz-tag">CHEIO</span></div>
          <div className="dz-grade">
            <div><span className="dz-rotulo">Doca</span><b>{escolhida.doca ?? '—'}</b></div>
            <div><span className="dz-rotulo">Lotes</span><b>{escolhida.lotes}</b></div>
            <div><span className="dz-rotulo">Volumes</span><b>{escolhida.declarado}</b></div>
          </div>
          {!fechadas && <button type="button" className="dz-botao" onClick={() => onAbrir(escolhida)}>Iniciar desova</button>}
          {admin && <button type="button" className="dz-botao dz-botao--linha" onClick={() => onReverter(escolhida)}>Voltar status (administrador)</button>}
        </div>
      )}
    </>
  );
}

function Lacre({ token, desova, detalhe, onResultado, onFeito }) {
  const [lacre, setLacre] = useState('');
  const [rompido, setRompido] = useState(false);
  const travada = detalhe.status === 'LACRE_DIVERGENTE';
  async function conferir() {
    try {
      const r = await conferirLacre(token, desova.id, { lacre, rompido });
      onResultado({ ok: r.resultado === 'ALLOW', texto: r.mensagem });
      onFeito();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  const volumes = detalhe.lotes.reduce((soma, l) => soma + l.declarado, 0);
  return (
    <>
      <div className="dz-card">
        <div className="dz-grade">
          <div><span className="dz-rotulo">Lotes</span><b>{detalhe.lotes.length}</b></div>
          <div><span className="dz-rotulo">Volumes</span><b>{volumes}</b></div>
          <div><span className="dz-rotulo">Doca</span><b>{desova.doca ?? '—'}</b></div>
        </div>
      </div>
      {travada && <p className="dz-alerta">Lacre divergente. Desova travada até o coordenador liberar com o fiscal no painel.</p>}
      {!travada && (
        <>
          <div className="dz-campo"><span>Conferir número do lacre</span>
            <input className="dz-input dz-input--foco" value={lacre} onChange={(e) => setLacre(e.target.value.toUpperCase())} placeholder="Digite ou bipe o lacre" autoFocus />
          </div>
          <label className="col-ajuda"><input type="checkbox" checked={rompido} onChange={(e) => setRompido(e.target.checked)} /> Lacre rompido ou violado</label>
          <div className="dz-campo"><span>Fotos da operação</span>
            <FotoCampo rotulo="Foto antes de abrir (lacre)" />
            <FotoCampo rotulo="Foto desovando o container" />
          </div>
          <p className="dz-nota">As fotos ficam só neste aparelho. O sistema ainda não as grava.</p>
          <button type="button" className="dz-botao" disabled={!rompido && !lacre.trim()} onClick={conferir}>Confirmar lacre e iniciar coleta</button>
        </>
      )}
    </>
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
      <div className="dz-chips">
        {detalhe.lotes.map((l) => (
          <button key={l.id} type="button" className={l.id === loteId ? 'on' : ''} onClick={() => setLoteId(l.id)}>
            {l.houseBl} · {l.contado}/{l.declarado}
          </button>
        ))}
      </div>

      {lote && (
        <div className="dz-card">
          <div className="dz-lote">
            <div><small>Lote {lote.houseBl} · {lote.regime}</small><strong>{lote.consignatario}</strong></div>
            <span className="dz-restam">Restam {restam}/{lote.declarado}</span>
          </div>
          <div className="dz-progresso"><i style={{ width: `${lote.declarado ? (lote.contado / lote.declarado) * 100 : 0}%` }} /></div>
        </div>
      )}

      {lote && (
        <div className="dz-caixa">
          <div className="dz-campo"><span>Quantidade nesta etiqueta</span>
            <input className="dz-input" type="number" min="1" value={volumes} onChange={(e) => setVolumes(e.target.value)} />
          </div>
          <div className="dz-campo"><span>Possui avaria?</span>
            <div className="dz-seg">
              <button type="button" className={!temAvaria ? 'on' : ''} onClick={() => setTemAvaria(false)}>Não</button>
              <button type="button" className={temAvaria ? 'alerta' : ''} onClick={() => setTemAvaria(true)}>Sim (Avaria)</button>
            </div>
          </div>

          {temAvaria && (
            <>
              <span className="dz-obrig">Tipo de avaria (obrigatório)</span>
              <div className="dz-chips">
                {AVARIAS.map((t) => (
                  <button key={t} type="button" className={avaria.tipo === t ? 'on' : ''} onClick={() => setAvaria((a) => ({ ...a, tipo: t }))}>{t}</button>
                ))}
              </div>
              <div className="dz-campo"><span>Volumes avariados</span>
                <input className="dz-input" type="number" min="1" value={avaria.quantidade} onChange={(e) => setAvaria((a) => ({ ...a, quantidade: e.target.value }))} />
              </div>
              <div className="dz-campo"><span>Observação (obrigatória)</span>
                <input className="dz-input" value={avaria.observacao} onChange={(e) => setAvaria((a) => ({ ...a, observacao: e.target.value }))} placeholder="Descreva a avaria" />
              </div>
              <div className="dz-campo"><span>Etiqueta do volume avariado</span>
                <input className="dz-input" value={avaria.etiqueta} onChange={(e) => setAvaria((a) => ({ ...a, etiqueta: e.target.value.toUpperCase() }))} placeholder="Bipe a etiqueta" />
              </div>
              <FotoCampo rotulo="Foto da carga / avaria" />
              <button type="button" className="dz-botao" onClick={registrarAvaria}>Registrar avaria</button>
            </>
          )}

          <span className="dz-obrig">Divergência de quantidade</span>
          <div className="dz-seg">
            <button type="button" className={falta.tipo === 'FALTA' ? 'alerta' : ''} onClick={() => setFalta((f) => ({ ...f, tipo: 'FALTA' }))}>Falta</button>
            <button type="button" className={falta.tipo === 'SOBRA' ? 'on' : ''} onClick={() => setFalta((f) => ({ ...f, tipo: 'SOBRA' }))}>Sobra</button>
          </div>
          <div className="dz-campo"><span>Quantidade de volumes</span>
            <input className="dz-input" type="number" min="1" value={falta.quantidade} onChange={(e) => setFalta((f) => ({ ...f, quantidade: e.target.value }))} />
          </div>
          <div className="dz-campo"><span>Observação</span>
            <input className="dz-input" value={falta.observacao} onChange={(e) => setFalta((f) => ({ ...f, observacao: e.target.value }))} placeholder="Observação (opcional)" />
          </div>
          <button type="button" className="dz-botao dz-botao--linha" onClick={registrarFalta}>Registrar divergência</button>
          <p className="dz-nota">{NAO_GRAVA}</p>
          <button type="button" className="dz-botao" onClick={gerar}>Registrar etiqueta e subtrair lote</button>
        </div>
      )}

      {ultima && (
        <div className="col-acoes">
          <EtiquetaVolume etiqueta={ultima} />
          <div className="col-acoes-linha">
            <button type="button" className="dz-botao" onClick={() => window.print()}>Imprimir</button>
            <button type="button" className="dz-botao dz-botao--linha" onClick={cancelarUltima}>Cancelar esta etiqueta</button>
          </div>
        </div>
      )}
      <p className="dz-aviso">Sobra, acréscimo ou peso fora de ±5% bloqueia o lote automaticamente.</p>
    </>
  );
}

function SetePontos({ detalhe }) {
  const [marcados, setMarcados] = useState({});
  const todosLotes = detalhe.lotes.every((l) => l.contado >= l.declarado);
  const feitos = PONTOS.filter((_, i) => marcados[i]).length;
  return (
    <>
      <div className="dz-sect"><h2>Inspeção de 7 pontos</h2><span>{feitos}/7</span></div>
      {!todosLotes && <p className="dz-alerta">Conte todos os lotes antes da inspeção.</p>}
      {PONTOS.map((ponto, i) => (
        <button key={ponto} type="button" className="dz-check" disabled={!todosLotes} aria-pressed={!!marcados[i]}
          onClick={() => setMarcados((m) => ({ ...m, [i]: !m[i] }))}>
          {i + 1}. {ponto}
          <span className={`dz-ck${marcados[i] ? ' dz-ck--on' : ''}`}>{marcados[i] ? '✓' : ''}</span>
        </button>
      ))}
      <FotoCampo rotulo="Foto inspeção 7 pontos" />
      <p className="dz-nota">A inspeção e as fotos ainda não são gravadas pelo sistema.</p>
      <button type="button" className="dz-botao" disabled title="Ainda não há endpoint para finalizar a desova pelo coletor">Finalizar desova e remover da lista</button>
    </>
  );
}

export function VisaoDesova({ token, operador, admin = false, onVoltar, onResultado, onErro }) {
  const [lista, setLista] = useState(null);
  const [filtro, setFiltro] = useState('abertas');
  const [desova, setDesova] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [etapa, setEtapa] = useState('fila');

  const carregarLista = useCallback(() => {
    setLista(null);
    const pedido = filtro === 'fechadas' ? listarDesovas(token, 'fechadas') : desovasAbertas(token);
    return pedido.then(setLista).catch((e) => onErro(mensagemDe(e)));
  }, [token, onErro, filtro]);

  async function reverter(s) {
    if (!window.confirm(`Voltar o status de ${s.conteiner}? As etiquetas ainda não endereçadas serão canceladas.`)) return;
    try {
      const r = await reverterDesova(token, s.id);
      onResultado({ ok: true, texto: r.mensagem });
      carregarLista();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  const carregarDetalhe = useCallback(() => desova && detalheDesova(token, desova.id).then((d) => {
    setDetalhe(d);
    setEtapa(etapaDoStatus(d.status));
  }).catch((e) => onErro(mensagemDe(e))), [token, desova, onErro]);
  useEffect(() => { carregarLista(); }, [carregarLista]);
  useEffect(() => { carregarDetalhe(); }, [carregarDetalhe]);

  function sair() {
    setDesova(null); setDetalhe(null); setEtapa('fila'); carregarLista();
  }

  if (!desova) {
    return (
      <div className="dz-coluna">
        <Cabeca titulo="Desova de Container" subtitulo={`Operador: ${operador}`} onVoltar={onVoltar} />
        <div className="dz-abas"><button type="button" className="dz-aba dz-aba--on" disabled>1. Fila</button><button type="button" className="dz-aba" disabled>2. Lacre</button><button type="button" className="dz-aba" disabled>3. Coleta</button><button type="button" className="dz-aba" disabled>4. 7 Pontos</button></div>
        <div className="dz-corpo">
          <Fila lista={lista} admin={admin} filtro={filtro} onFiltro={setFiltro}
            onAbrir={(s) => { setDesova(s); setEtapa('fila'); }} onReverter={reverter} />
        </div>
      </div>
    );
  }

  const habilitadas = ['fila'];
  if (detalhe) {
    habilitadas.push('lacre');
    if (detalhe.status === 'EM_ANDAMENTO') habilitadas.push('coleta', 'sete');
  }

  return (
    <div className="dz-coluna">
      <Cabeca titulo={desova.conteiner} subtitulo={`${desova.doca ?? 'Sem doca'} · BL master ${desova.masterBl}`} onVoltar={sair} />
      <Abas atual={etapa} habilitadas={habilitadas} onIr={setEtapa} />
      <div className="dz-corpo">
        {!detalhe && <p className="col-ajuda">Carregando…</p>}
        {detalhe && etapa === 'lacre' && <Lacre token={token} desova={desova} detalhe={detalhe} onResultado={onResultado} onFeito={carregarDetalhe} />}
        {detalhe && etapa === 'coleta' && <Coleta token={token} desova={desova} detalhe={detalhe} onResultado={onResultado} onFeito={carregarDetalhe} />}
        {detalhe && etapa === 'sete' && <SetePontos detalhe={detalhe} />}
        {detalhe?.status === 'FECHADA' && <p className="col-ajuda">Desova fechada. As etiquetas seguem para o endereçamento.</p>}
      </div>
    </div>
  );
}
