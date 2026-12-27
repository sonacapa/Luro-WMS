// Dados da carga bipada: onde está, lote, BL, volumes e o que impede.
import { Pares } from '../../components/Pecas.jsx';
import { STATUS_CARGA, totalDoLote } from '../../utils/carga.js';
import { NOME_REGIME, lugarEmLinha } from '../../utils/mapa.js';

const TOM = { DISPONIVEL: 'ok', RESERVADA_CARGA: 'andamento', CARREGADA: 'andamento' };

export function CartaoCarga({ carga, children }) {
  const alfandegada = carga.regime !== 'NACIONAL';
  return (
    <article className="col-carga">
      <div className="col-carga__topo"><h2>{carga.lpn}</h2>
        <span className={`selo selo--${carga.travaDeSaida ? 'erro' : carga.travas > 0 ? 'aviso' : TOM[carga.status] ?? 'neutro'}`}>{carga.travaDeSaida ? 'Travada' : carga.travas > 0 ? 'Avariada' : STATUS_CARGA[carga.status] ?? carga.status}</span></div>
      <Pares itens={[
        ['Posição', carga.lugar ? lugarEmLinha(carga.lugar) : carga.endereco ?? 'Sem posição'], ['Lote', carga.lote], carga.houseBl && ['BL', carga.houseBl], carga.consignatario && ['Consignatário', carga.consignatario],
        ['Volumes nesta etiqueta', carga.volumes && String(carga.volumes)], carga.lote && ['Total do lote', totalDoLote(carga.totalDoLote)], ['Regime', NOME_REGIME[carga.regime] ?? carga.regime],
      ]} />
      {alfandegada && <p className="col-ajuda">Só pode ficar em área alfandegada.</p>}
      {carga.dtaVencida && <p className="col-alerta">DTA vencida em {new Date(carga.dtaVence).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</p>}
      {carga.travaDeSaida && <p className="col-alerta">Não pode sair: tem trava ativa.</p>}
      {!carga.travaDeSaida && carga.travas > 0 && <p className="col-alerta">Carga avariada. Sai com o lote, com o termo de avaria.</p>}
      {children}
    </article>
  );
}
