// Troca de senha própria. Aparece no primeiro acesso (senha temporária) e pode ser aberta a qualquer momento.
import { useState } from 'react';
import { ApiError } from '../api/client.js';
import { trocarMinhaSenha } from '../api/usuarios.js';

const MIN_LENGTH = 10;

function validar({ atual, nova, confirmacao }) {
  if (!atual) return 'Informe a senha atual.';
  if (nova.length < MIN_LENGTH) return `A nova senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`;
  if (nova === atual) return 'A nova senha precisa ser diferente da atual.';
  if (nova !== confirmacao) return 'A confirmação não bate com a nova senha.';
  return '';
}

export function TrocarSenhaScreen({ token, obrigatoria, onDone, onCancel }) {
  const [campos, setCampos] = useState({ atual: '', nova: '', confirmacao: '' });
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  function alterar(campo) {
    return (evento) => setCampos((anterior) => ({ ...anterior, [campo]: evento.target.value }));
  }

  async function enviar(evento) {
    evento.preventDefault();
    const problema = validar(campos);
    if (problema) return setErro(problema);
    setEnviando(true);
    setErro('');
    try {
      await trocarMinhaSenha(token, { senhaAtual: campos.atual, novaSenha: campos.nova });
      onDone();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Não foi possível trocar a senha.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="welcome">
      <form className="cartao-form" onSubmit={enviar} autoComplete="off">
        <h1>{obrigatoria ? 'Crie a sua senha' : 'Trocar senha'}</h1>
        {obrigatoria && (
          <p className="notice" role="status">Você entrou com uma senha temporária. Escolha uma senha nova para continuar.</p>
        )}
        <label>Senha atual
          <input type="password" value={campos.atual} onChange={alterar('atual')} autoComplete="current-password" required />
        </label>
        <label>Nova senha (mínimo {MIN_LENGTH} caracteres)
          <input type="password" value={campos.nova} onChange={alterar('nova')} autoComplete="new-password" required />
        </label>
        <label>Confirmar nova senha
          <input type="password" value={campos.confirmacao} onChange={alterar('confirmacao')} autoComplete="new-password" required />
        </label>
        {erro && <p className="notice notice--erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button type="submit" className="primary-button" disabled={enviando}>
            {enviando ? 'Salvando…' : 'Salvar nova senha'}
          </button>
          {!obrigatoria && (
            <button type="button" className="ghost-button" onClick={onCancel}>Cancelar</button>
          )}
        </div>
      </form>
    </main>
  );
}
