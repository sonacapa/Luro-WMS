// Fila de contêineres. Feita para o coletor: bipar ou digitar o contêiner abre direto; um toque no cartão também.
import { useRef, useState } from 'react';
import { BotaoCamera } from '../../components/BotaoCamera.jsx';
import { useLeitor } from '../coletor/leitor.js';
import { SeloStatus, quando } from './comum.jsx';

const TAMANHO_CONTEINER = 11;
const limpar = (t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function ListaDesovas({ lista, filtro, onFiltro, onAbrir, pendencias, onBuscarFinalizado }) {
  const [busca, setBusca] = useState('');
  const campo = useRef(null);
  useLeitor(campo);
  const termo = limpar(busca);
  const visiveis = (lista ?? []).filter((s) => !termo || [s.conteiner, s.masterBl, s.doca ?? ''].some((c) => limpar(c).includes(termo)));
  function enviar(e) {
    e.preventDefault();
    const exato = visiveis.find((s) => s.conteiner === termo);
    if (exato || visiveis.length === 1) onAbrir((exato ?? visiveis[0]).id);
    else if (filtro === 'fechadas' && termo.length === TAMANHO_CONTEINER) onBuscarFinalizado(termo);
  }
  return (
    <>
      <form className="dsv-busca" onSubmit={enviar}>
        <input ref={campo} className="usr-input dsv-bipe" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Contêiner, BL master ou doca"
          placeholder="Bipe ou digite o contêiner" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <BotaoCamera campo={campo} />
      </form>
      <div className="dsv-alternar" role="group" aria-label="Situação">
        {[['pendentes', 'A fazer'], ['fechadas', 'Finalizadas'], ['regularizar', 'A regularizar']].map(([v, r]) => (
          <button key={v} type="button" aria-pressed={filtro === v} onClick={() => onFiltro(v)}>{r}</button>
        ))}
      </div>
      {filtro === 'regularizar' ? pendencias : <>
      {lista === null && <p className="usr-aviso">Carregando…</p>}
      {lista !== null && visiveis.length === 0 && (
        <p className="usr-aviso">{termo ? `Nenhum contêiner encontrado para "${busca}".` : filtro === 'fechadas' ? 'Nenhuma desova finalizada nas últimas 48 horas.' : 'Nenhum contêiner liberado para desova. Eles aparecem aqui quando a documentação de importação libera.'}</p>
      )}
      {filtro === 'fechadas' && <p className="dsv-nota">Últimas 48 horas. Para ver uma mais antiga, digite o número completo do contêiner e tecle Enter.</p>}
      <div className="dsv-fila">
        {visiveis.map((s) => (
          <button key={s.id} type="button" className="dsv-item" onClick={() => onAbrir(s.id)}>
            <span className="dsv-item__linha"><strong className="dsv-codigo">{s.conteiner}</strong><SeloStatus status={s.status} /></span>
            <span className="dsv-item__linha"><span>{s.doca ?? 'Sem doca'}{s.previsto ? ` · ${quando(s.previsto)}` : ''}</span><b>{s.contado}/{s.declarado} vol.</b></span>
            <span className="dsv-item__linha"><span>{s.masterBl} · {s.lotes} {s.lotes === 1 ? 'BL' : 'BLs'}</span>{s.etiquetado < s.declarado && s.status === 'AGUARDANDO_LACRE' && <span>Sem etiquetas</span>}</span>
          </button>
        ))}
      </div>
      </>}
    </>
  );
}
