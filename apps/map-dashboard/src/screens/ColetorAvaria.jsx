// Avaria encontrada no armazém: bipa a etiqueta e registra tipo, volumes, motivo, peso, medidas e foto, tudo obrigatório.
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { useEffect, useRef, useState } from 'react';
import { consultarParaAvaria, registrarAvariaNoArmazem } from '../api/avarias.js';
import { FolhaEtiquetas } from '../components/CodigoBarras.jsx';
import { mensagemDe } from './ColetorCarregamento.jsx';
import { useLeitor } from './coletor/leitor.js';
import { BotaoCamera } from '../components/BotaoCamera.jsx';
import { useVoltar } from '../utils/voltar.js';
import { AVARIA_VAZIA, CamposAvaria } from './desova/FichaMarcante.jsx';
import { Campo, EscolherFoto } from './desova/comum.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';

function Formulario({ carga, onRegistrar, onCancelar }) {
  const [quantidade, setQuantidade] = useState(String(carga.volumes));
  const [avaria, setAvaria] = useState(AVARIA_VAZIA);
  const [observacao, setObservacao] = useState('');
  const [foto, setFoto] = useState(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Mesma chave se a rede cair e a pessoa tentar de novo: a avaria não é registrada duas vezes.
  const chave = useRef(globalThis.crypto.randomUUID());
  const n = Number(quantidade);
  async function sair() {
    if (enviando) return;
    if ((foto || observacao) && !(await confirmar('Descartar os dados desta avaria?'))) return;
    onCancelar();
  }
  useVoltar(true, sair);

  async function enviar(e) {
    e.preventDefault();
    if (!Number.isInteger(n) || n < 1 || n > carga.volumes) { setErro(`Informe de 1 a ${carga.volumes} volume(s) avariado(s).`); return; }
    if (!avaria.tipoAvaria) { setErro('Escolha o tipo de avaria.'); return; }
    if (!foto) { setErro('Tire a foto da carga avariada.'); return; }
    setEnviando(true);
    const negada = await onRegistrar({ etiqueta: carga.etiqueta, quantidade: n, observacao, ...avaria }, foto, chave.current);
    if (negada) chave.current = globalThis.crypto.randomUUID();
    setEnviando(false);
  }
  return (
    <form className="usr-card dsv-form" onSubmit={enviar} onChange={() => setErro('')}>
      <div className="dsv-item__linha"><strong className="dsv-codigo">{carga.etiqueta}</strong><span>{carga.endereco ?? 'Sem posição'}</span></div>
      <p className="dsv-bl__sub">{[carga.lote && `Lote ${carga.lote}`, carga.houseBl && `BL ${carga.houseBl}`, carga.consignatario].filter(Boolean).join(', ')}</p>
      {carga.agendada && <p className="usr-aviso usr-aviso--erro">Esta carga está em um carregamento. Ela continua nele, e o termo de avaria é entregue ao motorista.</p>}
      {carga.volumes > 1 && <Campo rotulo={`Volumes avariados (de ${carga.volumes})`} inputMode="numeric" required value={quantidade} onFocus={(e) => e.target.select()} onChange={(e) => setQuantidade(e.target.value)} />}
      {n >= 1 && n < carga.volumes && <p className="dsv-nota">Os avariados recebem outra etiqueta e continuam no mesmo lote.</p>}
      <CamposAvaria valor={avaria} onMudar={setAvaria} obrigatorio />
      <Campo rotulo="Motivo da avaria" required value={observacao} onChange={(e) => setObservacao(e.target.value)} />
      <EscolherFoto rotulo="Tirar foto da avaria" foto={foto} onFoto={(f) => { setFoto(f); setErro(''); }} onErro={setErro} />
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
      <div className="usr-acoes dsv-botoes">
        <button type="button" className="usr-btn usr-btn--secundario" onClick={sair}>Cancelar</button>
        <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>{enviando ? 'Enviando…' : 'Registrar'}</button>
      </div>
    </form>
  );
}

function EtiquetaDosAvariados({ feita, onProxima }) {
  const [folha, setFolha] = useState([feita.nova]);
  return (
    <>
      <p className="col-ajuda" role="status">{feita.mensagem}</p>
      <div className="col-troca__nova"><strong>{feita.nova.etiqueta}</strong><span>{feita.nova.volumes} volume(s) avariado(s)</span></div>
      <div className="col-acoes">
        <button type="button" className="col-botao" onClick={onProxima}>Próxima avaria</button>
        <button type="button" className="col-botao col-botao--secundario" onClick={() => setFolha([feita.nova])}>Imprimir de novo</button>
      </div>
      <FolhaEtiquetas etiquetas={folha} conteiner={feita.conteiner ?? '—'} />
    </>
  );
}

export function VisaoAvaria({ token, bloqueado, onResultado }) {
  const [codigo, setCodigo] = useState('');
  const [carga, setCarga] = useState(null);
  const [feita, setFeita] = useState(null);
  const campo = useRef(null);
  useLeitor(campo);
  useEffect(() => { if (!carga && !feita && !bloqueado) campo.current?.focus(); }, [carga, feita, bloqueado]);
  useVoltar(Boolean(feita), () => setFeita(null));

  async function bipar(e) {
    e.preventDefault();
    const lido = codigo.trim().toUpperCase();
    if (!lido) return;
    setCodigo('');
    try { setCarga(await consultarParaAvaria(token, lido)); } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  // Devolve true quando o servidor negou: a ficha continua na tela para corrigir.
  async function registrar(dados, foto, chave) {
    try {
      const r = await registrarAvariaNoArmazem(token, dados, foto, chave);
      if (r.resultado !== 'ALLOW') { onResultado({ ok: false, texto: r.mensagem }); return true; }
      setCarga(null);
      if (r.etiquetaNova) setFeita(r); else onResultado({ ok: true, texto: r.mensagem });
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); }
    return false;
  }

  return (
    <section className="col-conteudo dsv" aria-label="Registro de avaria">
      {feita && <EtiquetaDosAvariados feita={feita} onProxima={() => setFeita(null)} />}
      {carga && <Formulario key={carga.etiqueta} carga={carga} onRegistrar={registrar} onCancelar={() => setCarga(null)} />}
      {!carga && !feita && (
        <form className="col-passo" onSubmit={bipar}>
          <label className="col-campo"><span>Bipe a etiqueta da carga avariada</span>
            <input ref={campo} className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Bipe ou digite" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
          </label>
          <BotaoCamera campo={campo} />
          <p className="col-ajuda">Para carga que já está no armazém. Na desova, registre a avaria na própria Desova.</p>
          {codigo.trim() && <button type="submit" className="col-botao">Continuar</button>}
        </form>
      )}
    </section>
  );
}
