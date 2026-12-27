// Separar: a escolha do veículo e, com ele aberto, o próximo endereço em destaque e os seguintes.
import { Destaque } from '../../components/Pecas.jsx';
import { lugarEmLinha, lugarEmPalavras } from '../../utils/mapa.js';
import { contarEmbalagem } from '../desova/FichaMarcante.jsx';
import { previsao } from '../desova/ListaDesovas.jsx';
import { CartaoVeiculo } from './CartaoVeiculo.jsx';

const MAX_PROXIMAS = 6;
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

const onde = (e) => e.lugar ?? e.endereco;
export const livresDe = (veiculo) => veiculo.etiquetas.filter((e) => !e.travada);

export function ProximoEndereco({ veiculo }) {
  const [proxima] = livresDe(veiculo);
  if (!proxima) return null;
  const [rua, resto] = lugarEmPalavras(onde(proxima));
  const carga = [proxima.volumes && proxima.embalagem ? contarEmbalagem(proxima.volumes, proxima.embalagem) : proxima.volumes && `${proxima.volumes} ${proxima.volumes === 1 ? 'volume' : 'volumes'}`, proxima.lote && `lote ${proxima.lote}`].filter(Boolean).join(', ');
  return <Destaque acima="Vá para" titulo={rua} detalhe={resto}><p>Pegue a etiqueta <b>{proxima.etiqueta}</b><br /><small>{carga}{proxima.endereco && proxima.endereco !== onde(proxima) ? `. Código da posição: ${proxima.endereco}` : ''}</small></p></Destaque>;
}

export function DepoisDesta({ veiculo }) {
  const depois = livresDe(veiculo).slice(1);
  const travadas = veiculo.etiquetas.length - livresDe(veiculo).length;
  return (
    <>
      {travadas > 0 && <p className="col-alerta">{travadas === 1 ? '1 etiqueta deste veículo tem trava e não pode sair.' : `${travadas} etiquetas deste veículo têm trava e não podem sair.`} Avise a coordenação.</p>}
      {depois.length > 0 && (
        <>
          <h2 className="col-subtitulo">Depois desta, na ordem do caminho</h2>
          <ul className="pc-lista">{depois.slice(0, MAX_PROXIMAS).map((e) => <li key={e.etiqueta}><b>{lugarEmLinha(onde(e))}</b><small>{e.etiqueta}</small></li>)}</ul>
          {depois.length > MAX_PROXIMAS && <p className="col-ajuda">E mais {depois.length - MAX_PROXIMAS}.</p>}
        </>
      )}
      <p className="col-ajuda col-fim">Só entram etiquetas deste carregamento. Uma etiqueta de fora é recusada.</p>
    </>
  );
}
