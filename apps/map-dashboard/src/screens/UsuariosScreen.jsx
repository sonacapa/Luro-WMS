// Gestão de usuários (CRUD) para o ADM: listar, criar, editar, redefinir senha e excluir (desativar).
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client.js';
import { useVoltar } from '../utils/voltar.js';
import {
  atualizarUsuario, criarUsuario, excluirUsuario, listarUsuarios, redefinirSenhaUsuario,
} from '../api/usuarios.js';
import { quandoCurto } from '../utils/quando.js';
import '../styles/usuarios.css';

export const PAPEIS = [
  ['ADMIN', 'Administrador'], ['GESTOR', 'Gestor'], ['COORDENADOR', 'Coordenador'],
  ['OPERADOR', 'Operador'], ['COLETOR', 'Coletor'], ['DOCUMENTACAO', 'Documentação de importação'], ['AUDITOR', 'Auditor'], ['GESTOR_TV', 'Gestor da TV'],
];
const NOVO_VAZIO = { login: '', fullName: '', role: 'OPERADOR', senhaInicial: '' };
const MIN_SENHA = 10;

function mensagem(error) {
  return error instanceof ApiError ? error.message : 'Não foi possível concluir a operação.';
}

function rotuloPapel(role) {
  return PAPEIS.find(([valor]) => valor === role)?.[1] ?? role;
}

function SelectPapel({ value, onChange }) {
  return (
    <select className="usr-input" value={value} onChange={onChange}>
      {PAPEIS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
    </select>
  );
}

function FormularioNovo({ token, onCriado }) {
  const [dados, setDados] = useState(NOVO_VAZIO);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  function alterar(campo) {
    return (evento) => setDados((anterior) => ({ ...anterior, [campo]: evento.target.value }));
  }

  async function enviar(evento) {
    evento.preventDefault();
    if (dados.senhaInicial.length < MIN_SENHA) return setErro(`A senha inicial precisa ter ${MIN_SENHA} caracteres.`);
    setEnviando(true);
    try {
      await criarUsuario(token, dados);
      setDados(NOVO_VAZIO);
      setErro('');
      onCriado();
    } catch (error) {
      setErro(mensagem(error));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="usr-card">
      <form className="usr-form-grid" onSubmit={enviar} autoComplete="off">
        <label className="usr-field">Login
          <input className="usr-input" value={dados.login} onChange={alterar('login')} required maxLength={40} />
        </label>
        <label className="usr-field">Nome completo
          <input className="usr-input" value={dados.fullName} onChange={alterar('fullName')} required maxLength={120} />
        </label>
        <label className="usr-field">Perfil
          <SelectPapel value={dados.role} onChange={alterar('role')} />
        </label>
        <label className="usr-field">Senha inicial
          <input className="usr-input" type="password" value={dados.senhaInicial} onChange={alterar('senhaInicial')} autoComplete="new-password" required />
        </label>
        <button type="submit" className="usr-btn usr-btn--primario" disabled={enviando}>
          {enviando ? 'Criando…' : 'Criar usuário'}
        </button>
      </form>
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
    </section>
  );
}

function EdicaoLinha({ usuario, euMesmo, token, onSalvo, onCancelar, onErro }) {
  const [rascunho, setRascunho] = useState({ fullName: usuario.fullName, role: usuario.role, isActive: usuario.isActive });

  async function salvar() {
    try {
      await atualizarUsuario(token, usuario.id, rascunho);
      onSalvo();
    } catch (error) {
      onErro(mensagem(error));
    }
  }

  return (
    <tr className="usr-edicao">
      <td data-rotulo="Nome">
        <input className="usr-input" type="text" aria-label="Nome" value={rascunho.fullName}
          onChange={(e) => setRascunho({ ...rascunho, fullName: e.target.value })} />
      </td>
      <td data-rotulo="Login">{usuario.login}</td>
      <td data-rotulo="Perfil">
        <SelectPapel value={rascunho.role} onChange={(e) => setRascunho({ ...rascunho, role: e.target.value })} />
      </td>
      <td data-rotulo="Último acesso">{quandoCurto(usuario.lastLoginAt)}</td>
      <td data-rotulo="Situação">
        <label className="usr-ativo">
          <input type="checkbox" checked={rascunho.isActive} disabled={euMesmo}
            onChange={(e) => setRascunho({ ...rascunho, isActive: e.target.checked })} />
          {rascunho.isActive ? 'Ativo' : 'Inativo'}
        </label>
      </td>
      <td data-rotulo="Ações">
        <div className="usr-acoes">
          <button type="button" className="usr-btn usr-btn--primario" onClick={salvar}>Salvar</button>
          <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button>
        </div>
      </td>
    </tr>
  );
}

function SenhaLinha({ usuario, token, onSalvo, onCancelar, onErro }) {
  const [senha, setSenha] = useState('');

  async function redefinir(evento) {
    evento.preventDefault();
    if (senha.length < MIN_SENHA) return onErro(`A senha temporária precisa ter ${MIN_SENHA} caracteres.`);
    try {
      await redefinirSenhaUsuario(token, usuario.id, senha);
      onSalvo();
    } catch (error) {
      onErro(mensagem(error));
    }
  }

  return (
    <tr>
      <td colSpan={6}>
        <form className="usr-acoes" onSubmit={redefinir} autoComplete="off">
          <span>Nova senha temporária para <strong>{usuario.login}</strong>:</span>
          <input className="usr-input" type="password" value={senha} autoComplete="new-password"
            onChange={(e) => setSenha(e.target.value)} />
          <button type="submit" className="usr-btn usr-btn--primario">Confirmar</button>
          <button type="button" className="usr-btn usr-btn--secundario" onClick={onCancelar}>Cancelar</button>
        </form>
      </td>
    </tr>
  );
}

function LinhaUsuario({ usuario, token, euMesmo, onAlterado, onErro }) {
  const [modo, setModo] = useState('ver');

  async function excluir() {
    if (!(await confirmar(`Desativar ${usuario.login}? O acesso é bloqueado e o histórico é mantido.`))) return;
    try {
      await excluirUsuario(token, usuario.id);
      onAlterado();
    } catch (error) {
      onErro(mensagem(error));
    }
  }

  if (modo === 'editar') {
    return (
      <EdicaoLinha usuario={usuario} euMesmo={euMesmo} token={token}
        onSalvo={() => { setModo('ver'); onAlterado(); }} onCancelar={() => setModo('ver')} onErro={onErro} />
    );
  }
  if (modo === 'senha') {
    return (
      <SenhaLinha usuario={usuario} token={token}
        onSalvo={() => { setModo('ver'); onAlterado(); }} onCancelar={() => setModo('ver')} onErro={onErro} />
    );
  }

  const situacao = !usuario.isActive ? ['neutro', 'Inativo'] : usuario.senhaVencida ? ['aviso', 'Senha vencida'] : usuario.mustChangePassword ? ['aviso', 'Troca de senha pendente'] : ['ok', 'Ativo'];
  return (
    <tr>
      <td data-rotulo="Nome"><span className="usr-login">{usuario.fullName}</span></td>
      <td data-rotulo="Login">{usuario.login}</td>
      <td data-rotulo="Perfil">{rotuloPapel(usuario.role)}</td>
      <td data-rotulo="Último acesso">{quandoCurto(usuario.lastLoginAt)}</td>
      <td data-rotulo="Situação"><span className={`selo selo--${situacao[0]}`}>{situacao[1]}</span></td>
      <td data-rotulo="Ações">
        <div className="usr-acoes">
          <button type="button" className="usr-btn usr-btn--linha" onClick={() => setModo('editar')}>Editar</button>
          <button type="button" className="usr-btn usr-btn--linha" onClick={() => setModo('senha')}>Nova senha</button>
          {!euMesmo && usuario.isActive && (
            <button type="button" className="usr-btn usr-btn--perigo" onClick={excluir}>Desativar</button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function UsuariosScreen({ session, onSessionExpired }) {
  const [usuarios, setUsuarios] = useState(null);
  const [criando, setCriando] = useState(false);
  useVoltar(criando, () => setCriando(false), 0);
  const [erro, setErro] = useState('');
  const token = session.token;

  const carregar = useCallback(async () => {
    try {
      setUsuarios(await listarUsuarios(token));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setUsuarios((u) => u ?? []);
      setErro(mensagem(error));
    }
    return undefined;
  }, [token, onSessionExpired]);

  useEffect(() => { carregar(); }, [carregar]);

  return (
    <>
      <Cabecalho titulo={criando ? 'Novo usuário' : 'Usuários'} subtitulo={criando ? 'A pessoa troca a senha no primeiro acesso' : 'Cadastro, perfis e senhas'}
        acoes={!criando && <button type="button" className="cab__novo" onClick={() => setCriando(true)}>Novo usuário</button>} />
      <main className="usr-page">

      {criando && <FormularioNovo token={token} onCriado={() => { setCriando(false); carregar(); }} />}

      <AvisoCentral texto={erro} onFechar={() => setErro('')} />

      {!criando && <section className="usr-card usr-card--tabela">
        <table className="usr-tabela">
          <thead>
            <tr><th>Nome</th><th>Login</th><th>Perfil</th><th>Último acesso</th><th>Situação</th><th>Ações</th></tr>
          </thead>
          <tbody>
            {usuarios === null && <tr><td colSpan={6} className="usr-aviso">Carregando…</td></tr>}
            {usuarios?.map((usuario) => (
              <LinhaUsuario
                key={usuario.id}
                usuario={usuario}
                token={token}
                euMesmo={usuario.login === session.user.login}
                onAlterado={carregar}
                onErro={setErro}
              />
            ))}
          </tbody>
        </table>
      </section>}
      </main>
    </>
  );
}
