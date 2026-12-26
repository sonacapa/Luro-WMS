// Buscar: bipa a etiqueta e vê a carga, ou bipa a posição e vê o que está nela. Quem pode, bloqueia a etiqueta.
import { useEffect, useRef, useState } from 'react';
import { buscarColetor } from '../../api/coletor.js';
import { aplicarTrava } from '../../api/travas.js';
import { mensagemDe } from '../ColetorCarregamento.jsx';
import { CartaoCarga } from './CartaoCarga.jsx';
import { useLeitor } from './leitor.js';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { useVoltar } from '../../utils/voltar.js';

// Avaria não está aqui: ela é registrada com foto, peso e medidas em Registrar avaria.
const TIPOS_TRAVA = [['BLOQ_RFB', 'Receita Federal'], ['BLOQ_ANVISA', 'ANVISA'], ['BLOQ_MAPA', 'MAPA'], ['BLOQ_DTA', 'DTA'], ['BLOQ_LACRE', 'Lacre'], ['BLOQ_COMERCIAL', 'Comercial']];

function BloquearEtiqueta({ token, lpn, onResultado, onFeito, onCancelar }) {
  const [tipo, setTipo] = useState(TIPOS_TRAVA[0][0]);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    setEnviando(true);
    try {
      await aplicarTrava(token, lpn, { tipo, motivo });
      onResultado({ ok: true, texto: `Etiqueta ${lpn} bloqueada.` });
      onFeito();
    } catch (error) { onResultado({ ok: false, texto: mensagemDe(error) }); setEnviando(false); }
  }
  return (
    <form className="col-acoes" onSubmit={enviar}>
      <label className="col-campo"><span>Quem bloqueou</span>
        <select className="col-input" value={tipo} onChange={(e) => setTipo(e.target.value)}>{TIPOS_TRAVA.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
      </label>
      <label className="col-campo"><span>Motivo</span><input className="col-input" required value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
      <div className="col-acoes-linha">
        <button type="button" className="col-botao col-botao--secundario" onClick={onCancelar}>Cancelar</button>
        <button type="submit" className="col-botao" disabled={!motivo.trim() || enviando}>Bloquear</button>
      </div>
    </form>
  );
}

export function VisaoBuscar({ token, podeTravar, bloqueado, onResultado }) {
  const [termo, setTermo] = useState('');
  const [achado, setAchado] = useState(null);
  const [bloqueando, setBloqueando] = useState(null);
  const campo = useRef(null);
  const pedido = useRef(0);
  useLeitor(campo);
  useEffect(() => { if (!bloqueado && !bloqueando) campo.current?.focus(); }, [bloqueado, bloqueando]);
  useEffect(() => () => { pedido.current += 1; }, []);
  useVoltar(Boolean(achado), () => { pedido.current += 1; setAchado(null); setBloqueando(null); campo.current?.focus(); });

  async function buscar(codigo) {
    const lido = codigo.trim().toUpperCase();
    if (!lido) return;
    const meu = pedido.current + 1;
    pedido.current = meu;
    setTermo(''); setBloqueando(null);
    try {
      const r = await buscarColetor(token, lido);
      if (pedido.current === meu) setAchado({ lido, ...r });
    } catch (error) { if (pedido.current === meu) onResultado({ ok: false, texto: mensagemDe(error) }); }
  }
  return (
    <section className="col-conteudo">
      <form className="col-passo" onSubmit={(e) => { e.preventDefault(); buscar(campo.current.value); }}>
        <label className="col-campo"><span>Bipe a etiqueta ou a posição</span>
          <input ref={campo} className="col-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Bipe ou digite" value={termo} onChange={(e) => setTermo(e.target.value)} />
        </label>
        <BotaoCamera campo={campo} />
        {termo.trim() && <button type="submit" className="col-botao">Buscar</button>}
      </form>
      {achado && (
        <p className="col-ajuda" role="status">
          {achado.itens.length === 0 ? `Nada encontrado em ${achado.lido}.` : achado.tipo === 'LPN' ? '' : `${achado.itens.length === 1 ? '1 etiqueta' : `${achado.itens.length} etiquetas`} na posição ${achado.lido}`}
        </p>
      )}
      {achado?.itens.map((carga) => (
        <CartaoCarga key={carga.lpn} carga={carga}>
          {podeTravar && (bloqueando === carga.lpn
            ? <BloquearEtiqueta token={token} lpn={carga.lpn} onResultado={onResultado} onCancelar={() => setBloqueando(null)} onFeito={() => buscar(achado.lido)} />
            : <button type="button" className="col-botao col-botao--perigo" onClick={() => setBloqueando(carga.lpn)}>Bloquear etiqueta</button>)}
        </CartaoCarga>
      ))}
    </section>
  );
}
