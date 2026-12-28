// Avaria encontrada no armazém, em dois passos: o que aconteceu (tipo, volumes, motivo) e a prova (foto, peso e medidas). Tudo obrigatório.
import { useEffect, useRef, useState } from 'react';
import { consultarParaAvaria, registrarAvariaNoArmazem } from '../api/avarias.js';
import { FolhaEtiquetas } from '../components/CodigoBarras.jsx';
import { confirmar } from '../components/Dialogo.jsx';
import { contarVolumes } from '../utils/carga.js';
import { reduzirFoto } from '../utils/foto.js';
import { sinal } from '../utils/sinal.js';
import { useVoltar } from '../utils/voltar.js';
import { Feito, Leitura, Tela, Traco, mensagemDe } from './coletor/Pecas.jsx';
import { AVARIAS, AVARIA_VAZIA } from './desova/FichaMarcante.jsx';

const nomeAvaria = (t) => AVARIAS.find(([v]) => v === t)?.[1] ?? '';
const MEDIDAS = [['comprimento', 'Comprimento', 'cm'], ['largura', 'Largura', 'cm'], ['altura', 'Altura', 'cm']];
const num = (v) => Number(String(v).replace(',', '.'));

function Medida({ rotulo, unidade, valor, onMudar }) {
  return <label className="cl-medida"><span>{rotulo}</span><span><input className="cl-campo" inputMode="decimal" autoComplete="off" value={valor} onChange={(e) => onMudar(e.target.value)} /><i>{unidade}</i></span></label>;
}

function Ficha({ carga, bloqueado, onErro, onRegistrar, onTitulo, onSair }) {
  const [passo, setPasso] = useState(1);
  const [quantidade, setQuantidade] = useState(carga.volumes);
  const [avaria, setAvaria] = useState(AVARIA_VAZIA);
  const [motivo, setMotivo] = useState('');
  const [foto, setFoto] = useState(null);
  const [url, setUrl] = useState(null);
  const [enviando, setEnviando] = useState(false);
  // Mesma chave se a rede cair e a pessoa tentar de novo: a avaria não é registrada duas vezes.
  const chave = useRef(globalThis.crypto.randomUUID());
  const mudar = (c) => (v) => setAvaria((a) => ({ ...a, [c]: v }));
  useEffect(() => { if (!foto) return undefined; const u = URL.createObjectURL(foto); setUrl(u); return () => URL.revokeObjectURL(u); }, [foto]);
  useEffect(() => {
    onTitulo('Registrar avaria', passo === 1 ? [carga.etiqueta, carga.lote && `lote ${carga.lote}`].filter(Boolean).join(', ') : `${nomeAvaria(avaria.tipoAvaria)}, ${contarVolumes(quantidade)}`, { texto: `Passo ${passo} de 2` });
    window.scrollTo(0, 0);
  }, [passo, onTitulo]);
  useVoltar(true, async () => {
    if (enviando) return;
    if (passo === 2) { setPasso(1); return; }
    if ((foto || motivo || avaria.tipoAvaria) && !(await confirmar('Descartar os dados desta avaria?', 'Sair sem registrar?', 'Descartar'))) return;
    onSair();
  }, 2);

  function continuar() {
    if (!avaria.tipoAvaria) { onErro('Escolha o que aconteceu com a carga.'); return; }
    if (!motivo.trim()) { onErro('Escreva o motivo da avaria.'); return; }
    setPasso(2);
  }
  async function escolherFoto(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    try { setFoto(await reduzirFoto(arquivo)); } catch { onErro('Não foi possível ler a foto. Tire outra.'); }
  }
  async function registrar() {
    if (!foto) { onErro('Tire a foto da carga avariada.'); return; }
    const medidas = Object.fromEntries(['peso', 'comprimento', 'largura', 'altura'].map((c) => [c, num(avaria[c])]));
    if (Object.values(medidas).some((v) => !(v > 0))) { onErro('Informe o peso e as três medidas.'); return; }
    setEnviando(true);
    const negada = await onRegistrar({ etiqueta: carga.etiqueta, quantidade, observacao: motivo.trim(), tipoAvaria: avaria.tipoAvaria, ...Object.fromEntries(Object.entries(medidas).map(([k, v]) => [k, String(v)])) }, foto, chave.current);
    if (negada) chave.current = globalThis.crypto.randomUUID();
    setEnviando(false);
  }

  if (passo === 1) {
    return (
      <Tela key="1" nome="O que aconteceu" duas rodape={<button type="button" className="cl-botao" onClick={continuar}>Continuar</button>}>
        <section><h2 className="cl-titulo">O que aconteceu?</h2><div className="cl-opcoes" role="group" aria-label="Tipo de avaria">{AVARIAS.map(([v, nome]) => <button key={v} type="button" aria-pressed={avaria.tipoAvaria === v} onClick={() => mudar('tipoAvaria')(v)}>{nome}</button>)}</div></section>
        <div className="cl-coluna">
          {carga.agendada && <p className="cl-atencao">Esta carga está em um carregamento. Ela continua nele, e o termo de avaria é entregue ao motorista.</p>}
          {carga.volumes > 1 && (
            <section className="cl-cartao cl-quantos"><div><span><b>Volumes avariados</b><small>de {carga.volumes} na etiqueta</small></span>
              <button type="button" aria-label="Diminuir" disabled={quantidade <= 1} onClick={() => setQuantidade((q) => Math.max(1, q - 1))}><Traco nome="menos" /></button>
              <input inputMode="numeric" aria-label="Volumes avariados" value={quantidade} onFocus={(e) => e.target.select()} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '')); setQuantidade(Math.min(carga.volumes, Math.max(1, n || 1))); }} />
              <button type="button" aria-label="Aumentar" disabled={quantidade >= carga.volumes} onClick={() => setQuantidade((q) => Math.min(carga.volumes, q + 1))}><Traco nome="mais" /></button></div>
              {quantidade < carga.volumes && <p className="cl-s">{quantidade === 1 ? 'O avariado recebe' : `Os ${quantidade} recebem`} outra etiqueta, no mesmo lote.</p>}
            </section>
          )}
          <label className="cl-rotulo"><span>Motivo</span><input className="cl-campo" autoComplete="off" maxLength={300} placeholder="Ex.: caiu da empilhadeira" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
        </div>
      </Tela>
    );
  }
  return (
    <Tela key="2" nome="Foto e medidas" duas rodape={<div className="cl-dois"><button type="button" className="cl-botao cl-botao--claro" disabled={enviando} onClick={() => setPasso(1)}>Voltar</button><button type="button" className="cl-botao" disabled={enviando || bloqueado} onClick={registrar}>{enviando ? 'Enviando…' : 'Registrar avaria'}</button></div>}>
      <section><h2 className="cl-titulo">Foto e medidas</h2>
        <label className={`cl-foto${url ? ' cl-foto--tem' : ''}`}>{url ? <img src={url} alt="Foto da avaria" /> : <Traco nome="foto" />}<span>{url ? 'Trocar foto' : 'Tirar foto da avaria'}</span><input type="file" accept="image/*" capture="environment" onChange={escolherFoto} /></label>
      </section>
      <div className="cl-coluna">
        <Medida rotulo="Peso" unidade="kg" valor={avaria.peso} onMudar={mudar('peso')} />
        <div className="cl-medidas">{MEDIDAS.map(([c, nome, un]) => <Medida key={c} rotulo={nome} unidade={un} valor={avaria[c]} onMudar={mudar(c)} />)}</div>
      </div>
    </Tela>
  );
}

function Registrada({ feita, onProxima }) {
  const [folha, setFolha] = useState([feita.nova]);
  const boas = feita.carga.volumes - feita.nova.volumes;
  return (
    <Tela nome="Avaria registrada" duas rodape={<div className="cl-dois"><button type="button" className="cl-botao cl-botao--claro" onClick={() => setFolha([feita.nova])}>Imprimir de novo</button><button type="button" className="cl-botao" onClick={onProxima}>Próxima avaria</button></div>}>
      <div className="cl-coluna"><Feito>Avaria registrada</Feito>
        <section className="cl-cartao cl-proxima cl-proxima--fixa"><span className="cl-s">Cole a etiqueta nova nos avariados</span><b>{feita.nova.etiqueta}</b><span className="cl-m">{contarVolumes(feita.nova.volumes)}</span></section></div>
      <dl className="cl-cartao cl-pares">{[['Continua boa', `${feita.carga.etiqueta}, ${contarVolumes(boas)}`], ['Lote', feita.carga.lote && `${feita.carga.lote}, o mesmo`], ['Na saída', 'Vai com o termo de avaria']].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <FolhaEtiquetas etiquetas={folha} conteiner={feita.conteiner ?? '—'} />
    </Tela>
  );
}

export function VisaoAvaria({ token, bloqueado, onErro, onTitulo, inicial }) {
  const [carga, setCarga] = useState(null);
  const [feita, setFeita] = useState(null);
  const [aviso, setAviso] = useState('');
  useVoltar(Boolean(feita), () => setFeita(null));
  useEffect(() => { if (!carga) onTitulo('Registrar avaria', feita ? [feita.carga.lote && `Lote ${feita.carga.lote}`].join('') : 'Foto, peso e medidas'); }, [carga, feita, onTitulo]);
  const negar = (texto) => { sinal(false); onErro(texto); };

  async function bipar(lido) {
    setAviso('');
    try { setCarga(await consultarParaAvaria(token, lido)); sinal(true); } catch (error) { negar(mensagemDe(error)); }
  }
  const abriu = useRef(false);
  useEffect(() => { if (inicial && !abriu.current) { abriu.current = true; bipar(inicial); } }, [inicial]);
  // Devolve true quando o servidor negou: a ficha continua na tela para corrigir.
  async function registrar(dados, foto, chave) {
    try {
      const r = await registrarAvariaNoArmazem(token, dados, foto, chave);
      if (r.resultado !== 'ALLOW') { negar(r.mensagem); return true; }
      sinal(true);
      if (r.etiquetaNova) setFeita({ ...r, carga }); else setAviso(`Avaria registrada em ${carga.etiqueta}`);
      setCarga(null);
    } catch (error) { negar(mensagemDe(error)); }
    return false;
  }
  if (feita) return <Registrada feita={feita} onProxima={() => setFeita(null)} />;
  if (carga) return <Ficha key={carga.etiqueta} carga={carga} bloqueado={bloqueado} onErro={negar} onRegistrar={registrar} onTitulo={onTitulo} onSair={() => setCarga(null)} />;
  return (
    <Tela nome="Registrar avaria" rodape={<Leitura rotulo="Bipe a avariada" bloqueado={bloqueado} aoLer={bipar} />}>
      <Feito>{aviso}</Feito>
      <p className="cl-m cl-guia">Bipe a etiqueta da carga avariada que já está no armazém. Na desova, registre a avaria na própria Desova.</p>
    </Tela>
  );
}
