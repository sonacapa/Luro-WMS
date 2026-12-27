// Gaveta do veículo: abre ao lado, sem empurrar o quadro. No celular ocupa a tela.
import { useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client.js';
import { cancelarAgendamento, fecharAgendamento, liberarVeiculo, marcarNaoCompareceu, reverterAgendamento } from '../../api/agendamentos.js';
import { confirmar } from '../../components/Dialogo.jsx';
import { Progresso } from '../../components/Pecas.jsx';
import { podeAbrir } from '../../navegacao.js';
import { contarVolumes } from '../../utils/carga.js';
import { STATUS_AGENDA, tomDoStatus } from '../../utils/docas.js';
import { Liberar } from './Liberar.jsx';

const PODE_MUDAR = ['AGENDADO', 'NO_PATIO'];
const contar = (n) => `${n} ${n === 1 ? 'etiqueta' : 'etiquetas'}`;
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export function Gaveta({ a, token, papel, docas, podeConduzir, podeReverter, onFechar, onFeito, onErro, onEditar, onVer, onTermo, onAbrir }) {
  const dialogo = useRef(null);
  const ocupado = useRef(false);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  useLayoutEffect(() => { const el = dialogo.current; el.showModal(); return () => el.close(); }, []);

  async function executar(fn, corpo) {
    if (ocupado.current) return;
    ocupado.current = true;
    try {
      const r = await fn(token, a.agendamento, corpo);
      if (r.resultado === 'DENY') onErro(r.mensagem); else onFeito(r.mensagem ?? `Agendamento ${a.agendamento} atualizado.`);
    } catch (e) { onErro(e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.'); } finally { ocupado.current = false; }
  }
  const perguntar = async (texto, acao) => { if (await confirmar(texto)) executar(acao); };

  const pendentes = a.etiquetas - a.coletadas;
  const podeSair = a.travadas === 0 && pendentes === 0;
  const naDoca = ['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status);
  const motivos = [a.travadas > 0 && `${contar(a.travadas)} com trava ativa`, naDoca && pendentes > 0 && `${contar(pendentes)} fora do veículo`].filter(Boolean);
  const outras = [
    onVer && ['Ver carregamento', () => onVer(a.agendamento)],
    a.avariadas > 0 && ['Termo de avaria', () => onTermo(a)],
    podeConduzir && PODE_MUDAR.includes(a.status) && ['Mudar', () => onEditar(a)],
    podeConduzir && a.status === 'AGENDADO' && ['Não compareceu', () => perguntar(`Marcar que o veículo de ${a.agendamento} não compareceu? A carga fica livre para outro agendamento.`, marcarNaoCompareceu)],
    podeReverter && a.status !== 'AGENDADO' && ['Desfazer status', () => perguntar(`Voltar ${a.agendamento} ao status anterior?`, reverterAgendamento)],
  ].filter(Boolean);

  return (
    <dialog ref={dialogo} className="veic" aria-labelledby="gv-t" onCancel={(e) => { e.preventDefault(); onFechar(); }} onClick={(e) => { if (e.target === dialogo.current) onFechar(); }}>
      <div className="veic__dentro">
        <header>
          <div><h2 id="gv-t">{a.placa}</h2><span className={`selo selo--${tomDoStatus(a.status)}`}>{STATUS_AGENDA[a.status] ?? a.status}</span></div>
          <button type="button" className="usr-btn usr-btn--linha" onClick={onFechar}>Fechar</button>
        </header>
        <dl className="veic__dados">
          {[['Agendado para', quando(a.agendadoPara)], ['Doca', a.doca ?? (PODE_MUDAR.includes(a.status) ? 'Na liberação' : 'Sem doca')], ['Transportadora', a.transportadora ?? 'Não informada'], ['Veículo', a.veiculo ?? 'Não informado'],
            ['Carga', a.lotes > 0 ? `${a.lotes} ${a.lotes === 1 ? 'lote' : 'lotes'}, ${contarVolumes(a.volumes)}` : a.etiquetas > 0 ? contar(a.etiquetas) : 'Sem carga'], ['Agendamento', a.agendamento]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {a.etiquetas > 0 && <Progresso feito={a.coletadas} total={a.etiquetas} texto={`${a.coletadas} de ${contar(a.etiquetas)} no veículo`} />}
        {motivos.length > 0 && <p className="veic__alerta">{naDoca ? 'Ainda não pode sair: ' : ''}{motivos.join(' e ')}.</p>}
        {a.avariadas > 0 && <p className="veic__alerta">{contar(a.avariadas)} com avaria. Entregue o termo ao motorista.</p>}

        {podeConduzir && ['NO_PATIO', 'EM_DOCA'].includes(a.status) && <Liberar key={`${a.status}${a.doca}`} a={a} docas={docas} onLiberar={(pedido) => executar(liberarVeiculo, pedido)} />}
        {podeConduzir && naDoca && (
          <div className="veic__principal">
            {a.travadas > 0 && podeAbrir(papel, 'travas') && <button type="button" className="usr-btn usr-btn--primario" onClick={() => onAbrir('travas')}>Abrir trava</button>}
            <button type="button" className={`usr-btn usr-btn--${podeSair ? 'primario' : 'secundario'}`} onClick={() => perguntar(`Fechar e expedir ${a.agendamento}? As etiquetas saem do estoque.`, fecharAgendamento)}>Fechar e expedir</button>
          </div>
        )}
        {outras.length > 0 && <div className="veic__outras">{outras.map(([nome, acao]) => <button key={nome} type="button" className="usr-btn usr-btn--secundario" onClick={acao}>{nome}</button>)}</div>}
        {podeConduzir && PODE_MUDAR.includes(a.status) && !cancelando && <button type="button" className="veic__cancelar" onClick={() => setCancelando(true)}>Cancelar agendamento</button>}
        {cancelando && (
          <form className="veic__motivo" onSubmit={(e) => { e.preventDefault(); executar(cancelarAgendamento, { motivo }); }}>
            <label className="usr-field">Motivo do cancelamento<input className="usr-input" autoFocus required maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
            <div className="veic__outras"><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setCancelando(false)}>Desistir</button><button type="submit" className="usr-btn usr-btn--perigo">Cancelar agendamento</button></div>
          </form>
        )}
      </div>
    </dialog>
  );
}
