// Tela de login: usuário e senha (spec, seção 12.1). Sem crachá/RFID.
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useState } from 'react';
import { login as requestLogin } from '../api/client.js';
import { LuRoLogo } from '../components/LuRoLogo.jsx';
import { TrocarSenhaScreen } from './TrocarSenhaScreen.jsx';

const LOGIN_MAX_LENGTH = 40;
const PASSWORD_MAX_LENGTH = 256;

export function LoginScreen({ onSignedIn }) {
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [vencida, setVencida] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canSubmit = loginName.trim() !== '' && password !== '' && !isSubmitting;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    setErrorMessage('');
    try {
      const session = await requestLogin({ login: loginName.trim().toLowerCase(), password });
      onSignedIn(session);
    } catch (error) {
      if (error.code === 'PASSWORD_EXPIRED') { setVencida({ login: loginName.trim().toLowerCase(), senhaAtual: password }); setPassword(''); return; }
      setErrorMessage(error.message);
      setPassword('');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (vencida) return <TrocarSenhaScreen vencida={vencida} obrigatoria onEntrou={onSignedIn} onCancel={() => setVencida(null)} />;

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <header className="brand brand--login">
          <LuRoLogo variant="login" />
        </header>

        <h1 id="login-title">Entrar no sistema</h1>
        <p className="login-card__hint">Use seu usuário e senha de colaborador.</p>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="login-user">Usuário</label>
            <input
              id="login-user"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={LOGIN_MAX_LENGTH}
              value={loginName}
              onChange={(event) => setLoginName(event.target.value)}
              disabled={isSubmitting}
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">Senha</label>
            <div className="field__with-action">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={PASSWORD_MAX_LENGTH}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={isSubmitting}
              />
              <button
                type="button"
                className="link-button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-pressed={showPassword}
              >
                {showPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
          </div>

          <AvisoCentral texto={errorMessage} onFechar={() => setErrorMessage('')} />

          <button type="submit" className="primary-button" disabled={!canSubmit}>
            {isSubmitting ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </section>
    </main>
  );
}
