// Fila de contêineres. No computador, tabela para a coordenação acompanhar; no tablet e no celular, cartões com o campo de bipar.
import { useEffect, useRef, useState } from 'react';
import { detalheDesova } from '../../api/desova.js';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { Filtro, Pares, useTelaLarga } from '../../components/Pecas.jsx';
import { useLeitor } from '../coletor/leitor.js';
import { LiberarLacre } from './EtapaLacre.jsx';

const TAMANHO_CONTEINER = 11;
const COLUNAS = ['Contêiner', 'Doca', 'Previsto', 'BLs', 'Volumes', 'Etapa', 'Situação', 'Ação'];
const NUMERICAS = ['BLs', 'Volumes'];
const limpar = (t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function previsao(iso) {
  if (!iso) return 'Sem horário';
  const dia = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const d = new Date(iso);
  return `${dia(d) === dia(new Date()) ? 'Hoje' : dia(d)}, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

// Em que etapa o contêiner está e o que falta fazer nele.
export function andamento(s) {
  if (s.status === 'FECHADA') return { etapa: 'Finalizada', falta: 'Fechada', tom: 'ok' };
  if (s.status === 'LACRE_DIVERGENTE') return { etapa: '2. Lacre', falta: 'Lacre divergente', tom: 'erro' };
  if (!s.lacreRompido) return s.etiquetado < s.declarado ? { etapa: '1. Etiquetas', falta: 'Falta etiqueta', tom: 'neutro' } : { etapa: '2. Lacre', falta: s.status === 'EM_ANDAMENTO' ? 'Pode abrir' : 'Falta lacre', tom: s.status === 'EM_ANDAMENTO' ? 'ok' : 'neutro' };
  return s.contado < s.declarado ? { etapa: '3. Conferir', falta: 'Conferindo', tom: 'andamento' } : { etapa: '4. Vistoria', falta: 'Falta vistoria', tom: 'andamento' };
}
const bls = (n) => `${n} ${n === 1 ? 'BL' : 'BLs'}`;

// O contêiner parado por lacre já aparece com o que a coordenação precisa para decidir.
function LacreParado({ token, sessao, onLiberado, onErro }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let ativo = true;
    detalheDesova(token, sessao.id).then((r) => ativo && setD(r)).catch((e) => ativo && onErro(e));
    return () => { ativo = false; };
  }, [token, sessao.id, onErro]);
  if (!d) return null;
  return (
    <section className="usr-card dsv-parado">
      <h2>Lacre divergente: {d.conteiner}</h2>
      <Pares itens={[
        ['Origem no manifesto', d.lacreOrigem], ['Encontrado pelo conferente', d.lacreEncontrado ?? 'Nenhum'],
        d.temLacreAduaneiro && ['Aduaneiro no manifesto', d.lacreAduaneiro], d.temLacreAduaneiro && ['Aduaneiro encontrado', d.lacreAduaneiroEncontrado ?? 'Nenhum'],
      ]} />
      <LiberarLacre token={token} desova={d} onLiberar={onLiberado} />
    </section>
  );
}

function Tabela({ lista, onAbrir }) {
  return (
    <section className="usr-card usr-card--tabela">
      <table className="usr-tabela">
        <thead><tr>{COLUNAS.map((c) => <th key={c} className={NUMERICAS.includes(c) ? 'usr-num' : undefined}>{c}</th>)}</tr></thead>
        <tbody>
          {lista.map((s) => {
            const a = andamento(s);
            return (
              <tr key={s.id}>
                <td><b className="dsv-codigo">{s.conteiner}</b></td><td>{s.doca ?? 'Sem doca'}</td><td>{previsao(s.previsto)}</td>
                <td className="usr-num">{s.lotes}</td><td className="usr-num">{s.contado} de {s.declarado}</td><td>{a.etapa}</td>
                <td><span className={`selo selo--${a.tom}`}>{a.falta}</span></td>
                <td><button type="button" className="usr-btn usr-btn--linha" aria-label={`${a.tom === 'erro' ? 'Analisar' : 'Abrir'} ${s.conteiner}`} onClick={() => onAbrir(s.id)}>{a.tom === 'erro' ? 'Analisar' : 'Abrir'}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const Cartoes = ({ lista, onAbrir }) => (
  <div className="dsv-fila">
    {lista.map((s) => {
      const a = andamento(s);
      return (
        <button key={s.id} type="button" className="dsv-item" onClick={() => onAbrir(s.id)}>
          <span className="dsv-item__linha"><strong className="dsv-codigo">{s.conteiner}</strong><span className={`selo selo--${a.tom}`}>{a.falta}</span></span>
          <span className="dsv-item__linha"><span>{s.doca ?? 'Sem doca'}, {bls(s.lotes)}</span><span>{a.tom === 'erro' ? 'Espere a coordenação' : s.lacreRompido ? `${s.contado} de ${s.declarado} volumes` : `${s.declarado} volumes`}</span></span>
        </button>
      );
    })}
  </div>
);

export function ListaDesovas({ token, coordenacao, lista, filtro, onFiltro, onAbrir, pendencias, onBuscarFinalizado, onLiberado, onErro }) {
  const [busca, setBusca] = useState('');
  const larga = useTelaLarga();
  const campo = useRef(null);
  useLeitor(campo);
  const termo = limpar(busca);
  const visiveis = (lista ?? []).filter((s) => !termo || [s.conteiner, s.masterBl, s.doca ?? ''].some((c) => limpar(c).includes(termo)));
  const parado = coordenacao && visiveis.find((s) => s.status === 'LACRE_DIVERGENTE');
  function enviar(e) {
    e.preventDefault();
    const exato = visiveis.find((s) => s.conteiner === termo);
    if (exato || visiveis.length === 1) onAbrir((exato ?? visiveis[0]).id);
    else if (filtro === 'fechadas' && termo.length === TAMANHO_CONTEINER) onBuscarFinalizado(termo);
  }
  return (
    <>
      <div className="dsv-topo">
        <Filtro rotulo="Situação" opcoes={[['pendentes', filtro === 'pendentes' && lista ? `A fazer (${lista.length})` : 'A fazer'], ['regularizar', 'A regularizar'], ['fechadas', 'Finalizadas']]} valor={filtro} onEscolher={onFiltro} />
        <form className="dsv-busca" onSubmit={enviar}>
          <input ref={campo} className={`usr-input${larga ? '' : ' dsv-bipe'}`} autoFocus={larga} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Contêiner, BL master ou doca"
            placeholder={larga ? 'Contêiner, BL ou doca' : 'Bipe ou digite o contêiner'} value={busca} onChange={(e) => setBusca(e.target.value)} />
          <BotaoCamera campo={campo} />
        </form>
      </div>
      {filtro === 'regularizar' ? pendencias : (
        <>
          {lista === null && <p className="usr-aviso">Carregando…</p>}
          {lista !== null && visiveis.length === 0 && (
            <p className="usr-aviso">{termo ? `Nenhum contêiner encontrado para "${busca}".` : filtro === 'fechadas' ? 'Nenhuma desova finalizada nas últimas 48 horas.' : 'Nenhum contêiner liberado para desova. Eles aparecem aqui quando a documentação de importação libera.'}</p>
          )}
          {filtro === 'fechadas' && <p className="dsv-nota">Últimas 48 horas. Para ver uma mais antiga, digite o número completo do contêiner e tecle Enter.</p>}
          {visiveis.length > 0 && (larga ? <Tabela lista={visiveis} onAbrir={onAbrir} /> : <Cartoes lista={visiveis} onAbrir={onAbrir} />)}
          {larga && parado && <LacreParado key={parado.id} token={token} sessao={parado} onLiberado={onLiberado} onErro={onErro} />}
        </>
      )}
    </>
  );
}
