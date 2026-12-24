// Dados da carga bipada: onde está, lote, BL, volumes e o que impede.
import { STATUS_CARGA } from '../../utils/carga.js';

export function CartaoCarga({ carga, children }) {
  const alfandegada = carga.regime !== 'NACIONAL';
  return (
    <article className="col-carga">
      <div className="col-carga__topo"><strong>{carga.lpn}</strong><span>{carga.endereco ?? 'Sem posição'}</span></div>
      <p>{[carga.lote && `Lote ${carga.lote}`, carga.houseBl && `BL ${carga.houseBl}`, carga.volumes && `${carga.volumes} volume(s)`].filter(Boolean).join(' · ')}</p>
      <p>{[carga.consignatario, STATUS_CARGA[carga.status] ?? carga.status].filter(Boolean).join(' · ')}</p>
      {alfandegada && <p className="col-carga__regime">{carga.regime}: só em área alfandegada</p>}
      {carga.dtaVencida && <p className="col-alerta">DTA vencida em {new Date(carga.dtaVence).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</p>}
      {carga.travas > 0 && <p className="col-alerta">Carga com {carga.travas} trava(s) ativa(s)</p>}
      {children}
    </article>
  );
}
