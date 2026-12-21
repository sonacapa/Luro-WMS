// Gestão de usuários (CRUD) para o ADM: listar, criar, editar, redefinir senha e excluir (desativar).
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client.js';
import {
  atualizarUsuario, criarUsuario, excluirUsuario, listarUsuarios, redefinirSenhaUsuario,
} from '../api/usuarios.js';

export const PAPEIS = [
  ['ADMIN', 'Administrador'], ['GESTOR', 'Gestor'], ['COORDENADOR', 'Coordenador'],
  ['OPERADOR', 'Operador'], ['COLETOR', 'Coletor'], ['AUDITOR', 'Auditor'], ['GESTOR_TV', 'Gestor da TV'],
];
const NOVO_VAZIO = { login: '', fullName: '', role: 'OPERADOR', senhaInicial: '' };
const MIN_SENHA = 10;

function mensagem(error) {
  return error instanceof ApiError ? error.message : 'Não foi possível concluir a operação.';
}

function rotuloPapel(role) {
  return PAPEIS.find(([valor]) => valor === role)?.[1] ?? role;
}

function FormularioNovo({ token, onCriado }) {
  const [dados, setDados] = useState(NOVO_VAZIO);
  const [erro, setErro] = useState('');

  function alterar(campo) {
    return (evento) => setDados((anterior) => ({ ...anterior, [campo]: evento.target.value }));
  }

  async function enviar(evento) {
    evento.preventDefault();
    if (dados.senhaInicial.length < MIN_SENHA) return setErro(`A senha inicial precisa ter ${MIN_SENHA} caracteres.`);
    try {
      await criarUsuario(token, dados);
      setDados(NOVO_VAZIO);
      setErro('');
      onCriado();
    } catch (error) {
      setErro(mensagem(error));
    }
  }

  return (
    <form className="cartao-form" onSubmit={enviar} autoComplete="off">
      <h2>Novo usuário</h2>
      <div className="linha-form">
        <label>Login
          <input value={dados.login} onChange={alterar('login')} required maxLength={40} />
        </label>
        <label>Nome completo
          <input value={dados.fullName} onChange={alterar('fullName')} required maxLength={120} />
        </label>
        <label>Papel
          <select value={dados.role} onChange={alterar('role')}>
            {PAPEIS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
          </select>
        </label>
        <label>Senha inicial
          <input type="password" value={dados.senhaInicial} onChange={alterar('senhaInicial')} autoComplete="new-password" required />
        </label>
        <button type="submit" className="primary-button">Criar usuário</button>
      </div>
      {erro && <p className="notice notice--erro" role="alert">{erro}</p>}
    </form>
  );
}

function LinhaUsuario({ usuario, token, euMesmo, onAlterado, onErro }) {
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(usuario);
  const [novaSenha, setNovaSenha] = useState(null);

  async function salvar() {
    try {
      await atualizarUsuario(token, usuario.id, {
        fullName: rascunho.fullName, role: rascunho.role, isActive: rascunho.isActive,
      });
      setEditando(false);
      onAlterado();
    } catch (error) {
      onErro(mensagem(error));
    }
  }

  async function redefinir() {
    if (!novaSenha || novaSenha.length < MIN_SENHA) return onErro(`A senha temporária precisa ter ${MIN_SENHA} caracteres.`);
    try {
      await redefinirSenhaUsuario(token, usuario.id, novaSenha);
      setNovaSenha(null);
      onAlterado();
    } catch (error) {
      onErro(mensagem(error));
    }
  }

  async function excluir() {
    if (!window.confirm(`Desativar o usuário ${usuario.login}? Ele deixa de entrar, mas o histórico é mantido.`)) return;
    try {
      await excluirUsuario(token, usuario.id);
      onAlterado();
    } catch (error) {
      onErro(mensagem(error));
    }
  }

  if (editando) {
    return (
      <tr>
        <td>{usuario.login}</td>
        <td><input value={rascunho.fullName} onChange={(e) => setRascunho({ ...rascunho, fullName: e.target.value })} /></td>
        <td>
          <select value={rascunho.role} onChange={(e) => setRascunho({ ...rascunho, role: e.target.value })}>
            {PAPEIS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
          </select>
        </td>
        <td>
          <label><input type="checkbox" checked={rascunho.isActive} disabled={euMesmo}
            onChange={(e) => setRascunho({ ...rascunho, isActive: e.target.checked })} /> ativo</label>
        </td>
        <td className="acoes">
          <button type="button" className="primary-button" onClick={salvar}>Salvar</button>
          <button type="button" className="ghost-button" onClick={() => { setRascunho(usuario); setEditando(false); }}>Cancelar</button>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>{usuario.login}{usuario.mustChangePassword && <span className="tag"> troca de senha pendente</span>}</td>
      <td>{usuario.fullName}</td>
      <td>{rotuloPapel(usuario.role)}</td>
      <td>{usuario.isActive ? 'Ativo' : 'Desativado'}</td>
      <td className="acoes">
        <button type="button" className="ghost-button" onClick={() => setEditando(true)}>Editar</button>
        {novaSenha === null ? (
          <button type="button" className="ghost-button" onClick={() => setNovaSenha('')}>Redefinir senha</button>
        ) : (
          <span>
            <input type="password" placeholder="senha temporária" value={novaSenha} autoComplete="new-password"
              onChange={(e) => setNovaSenha(e.target.value)} />
            <button type="button" className="primary-button" onClick={redefinir}>Confirmar</button>
          </span>
        )}
        {!euMesmo && usuario.isActive && (
          <button type="button" className="ghost-button" onClick={excluir}>Excluir</button>
        )}
      </td>
    </tr>
  );
}

export function UsuariosScreen({ session, onBack, onSessionExpired }) {
  const [usuarios, setUsuarios] = useState([]);
  const [erro, setErro] = useState('');
  const token = session.token;

  const carregar = useCallback(async () => {
    try {
      setUsuarios(await listarUsuarios(token));
      setErro('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setErro(mensagem(error));
    }
  }, [token, onSessionExpired]);

  useEffect(() => { carregar(); }, [carregar]);

  return (
    <div className="shell">
      <header className="topbar">
        <strong>Usuários</strong>
        <button type="button" className="ghost-button" onClick={onBack}>Voltar</button>
      </header>
      <main className="welcome">
        <FormularioNovo token={token} onCriado={carregar} />
        {erro && <p className="notice notice--erro" role="alert">{erro}</p>}
        <table className="tabela-usuarios">
          <thead>
            <tr><th>Login</th><th>Nome</th><th>Papel</th><th>Situação</th><th>Ações</th></tr>
          </thead>
          <tbody>
            {usuarios.map((usuario) => (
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
      </main>
    </div>
  );
}
