// Separar: a escolha do veículo.
import { previsao } from '../desova/ListaDesovas.jsx';
import { CartaoVeiculo } from './CartaoVeiculo.jsx';

const HORAS_URGENTE = 2;
const HORA_MS = 3_600_000;

export function agruparPorVeiculo(itens) {
  const veiculos = new Map();
  for (const { agendamento, placa, doca, agendadoPara, transportadora, total, lotesAvariados = [], ...etiqueta } of itens) {
    if (!veiculos.has(agendamento)) veiculos.set(agendamento, { agendamento, placa, doca, agendadoPara, transportadora, total, lotesAvariados, etiquetas: [] });
    veiculos.get(agendamento).etiquetas.push(etiqueta);
  }
  return [...veiculos.values()].map((v) => ({ ...v, separadas: Math.max(v.total - v.etiquetas.length, 0) }));
}

export function EscolherVeiculo({ veiculos, onEscolher }) {
  if (veiculos === null) return <p className="col-conteudo col-ajuda" role="status">Buscando o que falta separar…</p>;
  return (
    <section className="col-conteudo" aria-label="Carregamentos a separar">
      {veiculos.length === 0 && <p className="col-vazio">Nada para separar agora. A carga aparece aqui quando a coordenação agenda a saída.</p>}
      {veiculos.map((v) => (
        <CartaoVeiculo key={v.agendamento} placa={v.placa} apoio={v.transportadora ?? 'Sem transportadora'} selo={`Sai ${previsao(v.agendadoPara).toLowerCase()}`}
          tom={new Date(v.agendadoPara) - Date.now() < HORAS_URGENTE * HORA_MS ? 'aviso' : 'neutro'} detalhe={`${v.separadas} de ${v.total} separadas`} onAbrir={() => onEscolher(v.agendamento)} />
      ))}
      {veiculos.length > 0 && <p className="col-ajuda col-fim">Do mais cedo ao mais tarde. Duas pessoas podem separar o mesmo carregamento.</p>}
    </section>
  );
}

export const livresDe = (veiculo) => veiculo.etiquetas.filter((e) => !e.travada);
