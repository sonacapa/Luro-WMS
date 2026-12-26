// Se uma tela quebrar, o menu continua funcionando e a pessoa consegue seguir.
import { Component } from 'react';

export class ErroDeTela extends Component {
  state = { quebrou: false };

  static getDerivedStateFromError() { return { quebrou: true }; }

  componentDidCatch(erro) { console.error('Tela com erro:', erro); }

  render() {
    if (!this.state.quebrou) return this.props.children;
    return (
      <main className="usr-page" role="alert">
        <section className="usr-card">
          <h2>Esta tela não abriu</h2>
          <p>O que já foi registrado está salvo. Tente abrir de novo; se continuar, avise o suporte.</p>
          <div className="usr-acoes">
            <button type="button" className="usr-btn usr-btn--primario" onClick={() => this.setState({ quebrou: false })}>Tentar de novo</button>
            <button type="button" className="usr-btn usr-btn--secundario" onClick={this.props.onVoltar}>Ir para o início</button>
          </div>
        </section>
      </main>
    );
  }
}
