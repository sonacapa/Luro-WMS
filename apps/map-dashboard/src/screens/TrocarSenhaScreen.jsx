// Troca de senha própria. Aparece no primeiro acesso (senha temporária) e pode ser aberta a qualquer momento.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useState } from 'react';
import { ApiError, trocarSenhaVencida } from '../api/client.js';
import { trocarMinhaSenha } from '../api/usuarios.js';
import { LuRoLogo } from '../components/LuRoLogo.jsx';
import '../styles/usuarios.css';

const MIN_LENGTH = 10;

function validar({ atual, nova, confirmacao }) {
  if (!atual) return 'Informe a senha atual.';
  if (nova.length < MIN_LENGTH) return `A nova senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`;
  if (nova === atual) return 'A nova senha precisa ser diferente da atual.';
  if (nova !== confirmacao) return 'A confirmação não bate com a nova senha.';
  return '';
}

// `vencida`: login e senha que a pessoa acabou de digitar e que o servidor recusou por prazo. Troca sem sessão e já entra.
export function TrocarSenhaScreen({ token, vencida, obrigatoria = false, onDone, onEntrou, onCancel }) {
  const [campos, setCampos] = useState({ atual: vencida?.senhaAtual ?? '', nova: '', confirmacao: '' });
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
      if (vencida) { onEntrou(await trocarSenhaVencida({ ...vencida, novaSenha: campos.nova })); return; }
      await trocarMinhaSenha(token, { senhaAtual: campos.atual, novaSenha: campos.nova });
      onDone();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Não foi possível trocar a senha.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
    {!obrigatoria && <Cabecalho titulo="Trocar senha" />}
    <main className={`usr-page usr-page--estreita${obrigatoria ? ' login-senha' : ''}`}>
      {obrigatoria && <LuRoLogo variant="login" />}
      <form className="usr-card usr-form-troca" onSubmit={enviar} autoComplete="off">
        {obrigatoria && <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Crie a sua senha</h1>}
        {obrigatoria && (
          <p className="usr-aviso usr-aviso--info" role="status">
            {vencida ? 'A sua senha venceu. Crie uma nova para entrar.' : 'Você entrou com uma senha temporária. Escolha uma senha nova para continuar.'}
          </p>
        )}
        {!vencida && (
          <label className="usr-field">Senha atual
            <input className="usr-input" type="password" value={campos.atual} onChange={alterar('atual')} autoComplete="current-password" required />
          </label>
        )}
        <label className="usr-field">Nova senha (mínimo {MIN_LENGTH} caracteres)
          <input className="usr-input" type="password" value={campos.nova} onChange={alterar('nova')} autoComplete="new-password" required />
        </label>
        <label className="usr-field">Confirmar nova senha
          <input className="usr-input" type="password" value={campos.confirmacao} onChange={alterar('confirmacao')} autoComplete="new-password" required />
        </label>
        <AvisoCentral texto={erro} onFechar={() => setErro('')} />
        <div className="usr-acoes">
          <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>
            {enviando ? 'Salvando…' : 'Salvar nova senha'}
          </button>
          {(!obrigatoria || vencida) && onCancel && (
            <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancel}>{vencida ? 'Voltar ao login' : 'Cancelar'}</button>
          )}
        </div>
      </form>
    </main>
    </>
  );
}
