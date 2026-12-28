// Peças das telas do coletor: corpo que rola com o campo de bipar preso embaixo, endereço em letra grande e a prateleira vista de frente.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client.js';
import { prateleiraDaPosicao } from '../../api/coletor.js';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { contarVolumes } from '../../utils/carga.js';
import { lugarEmPalavras } from '../../utils/mapa.js';
import { contarEmbalagem } from '../desova/FichaMarcante.jsx';
import { useLeitor } from './leitor.js';

export const contarCarga = (c) => (c.volumes && c.embalagem ? contarEmbalagem(c.volumes, c.embalagem) : contarVolumes(c.volumes));

const TRACOS = {
  seta: 'M9 5l7 7-7 7', baixo: 'M5 9l7 7 7-7', outra: 'M20 11a8 8 0 1 0-2.300 6.300M20 5v6h-6', desce: 'M12 5v14M6 13l6 6 6-6',
  transferir: 'M4 8h14l-4-4M20 16H6l4 4', avaria: 'M12 4l9 16H3zM12 10v4M12 17v.200', vazia: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3',
  caixa: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', fim: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2', menos: 'M5 12h14', mais: 'M5 12h14M12 5v14',
  foto: 'M4 8h3.500L9 5.500h6L16.500 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z', certo: 'M7 12.500l3.500 3.500L17 9',
};
export const Traco = ({ nome }) => <svg className="cl-traco" viewBox="0 0 24 24" aria-hidden="true"><path d={TRACOS[nome]} /></svg>;

// `rodape` fica sempre à vista, perto do dedo. `duas`: no tablet deitado o corpo se divide em duas colunas.
export function Tela({ nome, duas = false, rodape, children }) {
  return (
    <div className="cl">
      <main className={`cl-corpo${duas ? ' cl-corpo--duas' : ''}`} aria-label={nome}>{children}</main>
      {rodape && <div className="cl-pe">{rodape}</div>}
    </div>
  );
}

export const Feito = ({ children }) => (children ? <p className="cl-feito" role="status"><span><Traco nome="certo" /></span><b>{children}</b></p> : null);
export const Aguarde = ({ children = 'Carregando…' }) => <p className="cl-s" role="status">{children}</p>;

// Campo de bipar. O leitor digita e termina com Enter; quem digita à mão ganha o botão Confirmar.
// `aoLer` recebe o código já limpo. Enquanto confere, outra leitura é ignorada.
export function Leitura({ rotulo, bloqueado, aoLer, preencher, children }) {
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef(null);
  const lendo = useRef(false);
  const vivo = useRef(true);
  useLeitor(campo);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  // Depois de um aviso o navegador devolve o foco ao campo, mas sem o cursor: a primeira leitura se perderia. Sair e entrar de novo resolve.
  useEffect(() => {
    if (bloqueado || ocupado || document.querySelector('dialog[open]')) return;
    campo.current?.blur();
    campo.current?.focus({ preventScroll: true });
  }, [bloqueado, ocupado, rotulo]);
  // Tocar numa etiqueta da lista só preenche o campo, já selecionado: um bipe por cima substitui.
  useEffect(() => {
    if (!preencher?.valor) return;
    setTexto(preencher.valor);
    requestAnimationFrame(() => { campo.current?.focus(); campo.current?.select(); });
  }, [preencher]);

  async function ler(valor) {
    const codigo = valor.trim().toUpperCase();
    if (!codigo || lendo.current) return;
    lendo.current = true;
    setOcupado(true); setTexto('');
    try { await aoLer(codigo); } finally {
      lendo.current = false;
      if (vivo.current) setOcupado(false);
    }
  }
  return (
    <form className={`cl-leitura${children ? ' cl-leitura--mais' : ''}`} onSubmit={(e) => { e.preventDefault(); ler(campo.current.value); }}>
      <div>
        <label><span className="cl-oculto">{rotulo}</span>
          <input ref={campo} className="cl-campo" autoComplete="off" autoCapitalize="characters" spellCheck={false} readOnly={ocupado} enterKeyHint="done"
            placeholder={ocupado ? 'Conferindo…' : rotulo} value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        {texto.trim() && !ocupado ? <button type="submit" className="cl-botao cl-botao--ler">Confirmar</button> : <BotaoCamera campo={campo} icone />}
      </div>
      {children}
    </form>
  );
}

// Rua em letra grande; lado, nível e posição ao lado. O código serve para quem digita.
export function Endereco({ acima, lugar, codigo, nota }) {
  const [rua, resto] = lugarEmPalavras(lugar ?? codigo);
  return (
    <div className="cl-endereco" aria-live="polite">
      {acima && <p className="cl-s">{acima}</p>}
      <div><h2>{rua}</h2>{resto && <strong>{resto}</strong>}</div>
      {(nota || (codigo && codigo !== lugar)) && <p className="cl-s">{nota}{codigo && codigo !== lugar && <>{nota && '. '}<span className="cl-junto">Código {codigo}</span></>}</p>}
    </div>
  );
}

// A prateleira em volta da posição. O desenho é uma ajuda: se não carregar, o endereço em letra grande já basta.
// `reservadas`: onde vão ficar as outras etiquetas do lote que ainda esperam.
export function Prateleira({ token, codigo, lote, desde, reservadas = [] }) {
  const [dados, setDados] = useState(undefined);
  useEffect(() => {
    let ativo = true;
    if (!codigo) { setDados(null); return undefined; }
    prateleiraDaPosicao(token, codigo, lote, desde).then((r) => ativo && setDados(r)).catch(() => ativo && setDados(null));
    return () => { ativo = false; };
  }, [token, codigo, lote, desde]);
  if (dados === null) return null;
  if (!dados) return <div className="cl-cartao cl-prat cl-prat--espera" aria-hidden="true" />;
  const niveis = [...new Set(dados.celulas.map((c) => c.nivel))];
  const colunas = [...new Set(dados.celulas.map((c) => c.posicao))].sort((a, b) => a - b);
  const celula = (n, p) => dados.celulas.find((c) => c.nivel === n && c.posicao === p);
  const p2 = (n) => `P${String(n).padStart(2, '0')}`;
  const doLote = dados.celulas.filter((c) => c.mesmoLote && !(c.nivel === dados.nivel && c.posicao === dados.posicao)).length;
  const vai = (c) => reservadas.includes(c.lugar);
  const temReserva = dados.celulas.some(vai);
  return (
    <section className="cl-cartao cl-prat" role="img" aria-label={`Prateleira ${dados.quadra} vista de frente: nível ${dados.nivel}, posição ${p2(dados.posicao)}.${doLote ? ` ${doLote} do mesmo lote por perto.` : ''}`}>
      {dados.quadras.length > 1 && dados.quadras.length <= 8 && <div className="cl-prat__quadras">{dados.quadras.map((q) => <span key={q} className={q === dados.quadra ? 'cl-aqui' : ''}>{q}</span>)}</div>}
      <div className="cl-prat__grade" style={{ '--colunas': colunas.length }} data-altas={niveis.length > 4 ? '' : undefined}>
        {niveis.map((n) => [
          <span key={`n${n}`} className={`cl-prat__nivel${n === dados.nivel ? ' cl-aqui' : ''}`}>{n}</span>,
          ...colunas.map((p) => {
            const c = celula(n, p);
            const aqui = n === dados.nivel && p === dados.posicao;
            return <i key={`${n}-${p}`} className={!c ? 'cl-vao' : aqui ? 'cl-vaga cl-vaga--aqui' : c.mesmoLote ? 'cl-vaga cl-vaga--lote' : vai(c) ? 'cl-vaga cl-vaga--vai' : c.ocupada ? 'cl-vaga cl-vaga--cheia' : 'cl-vaga'}>{aqui && p2(p)}</i>;
          }),
          <hr key={`h${n}`} />,
        ])}
        <span />{colunas.map((p) => <small key={p}>{p2(p)}</small>)}
      </div>
      {(doLote > 0 || temReserva) && <p className="cl-prat__legenda">{doLote > 0 && <span><i className="cl-vaga--lote" />{temReserva ? 'Lote já guardado' : 'Mesmo lote'}</span>}{temReserva && <span><i className="cl-vaga--vai" />Próximas do lote</span>}</p>}
    </section>
  );
}

export const Etiqueta = ({ carga, codigo }) => (
  <section className="cl-cartao cl-etiqueta"><div><span className="cl-s">Etiqueta</span><b>{codigo}</b></div><span className="cl-s">{carga}</span></section>
);

// Escrita que pode ser repetida: se a rede cair, a mesma leitura vai com a mesma chave e o servidor não grava duas vezes.
export function useGravar() {
  const chave = useRef(null);
  return useCallback(async (assinatura, enviar) => {
    const a = JSON.stringify(assinatura);
    if (chave.current?.a !== a) chave.current = { a, id: globalThis.crypto.randomUUID() };
    try {
      const r = await enviar(chave.current.id);
      chave.current = null;
      return r;
    } catch (error) {
      if (error instanceof ApiError) chave.current = null;
      throw error;
    }
  }, []);
}
export const mensagemDe = (error) => (error instanceof ApiError ? error.message : 'Sem conexão com o servidor. Tente de novo.');
