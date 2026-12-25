// Entrega um código ao campo de bipagem como se o leitor tivesse digitado e apertado Enter.
// Serve tanto para o leitor Bluetooth (modo teclado) quanto para a leitura pela câmera.
import { flushSync } from 'react-dom';

const SETTER_VALOR = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

export function entregarBipe(campo, texto) {
  if (!campo || !texto) return;
  campo.focus();
  // O React precisa atualizar o estado antes do envio, senão o formulário lê o valor antigo.
  flushSync(() => {
    SETTER_VALOR.call(campo, texto);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  if (campo.form) {
    campo.form.requestSubmit();
  } else {
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }
}
