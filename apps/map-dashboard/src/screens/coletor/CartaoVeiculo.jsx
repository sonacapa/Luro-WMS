// Veículo numa lista: placa e transportadora à esquerda, situação e contagem à direita.
export function CartaoVeiculo({ placa, apoio, selo, tom, detalhe, onAbrir, children }) {
  return (
    <article className="col-veic">
      <button type="button" className="col-veic__abrir" onClick={onAbrir}>
        <span><strong>{placa}</strong><small>{apoio}</small></span>
        <span className="col-veic__fim">{selo && <span className={`selo selo--${tom}`}>{selo}</span>}<small>{detalhe}</small></span>
      </button>
      {children}
    </article>
  );
}
