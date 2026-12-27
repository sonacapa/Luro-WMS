// Cadastro das docas do terminal (só ADM): incluir uma ou várias, mudar o nome ou o uso e excluir. Cada ação salva na hora.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { criarDocas, editarDoca, excluirDoca, listarDocas } from '../api/docas.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral, confirmar } from '../components/Dialogo.jsx';
import { USOS_DOCA, separarNomes, textoDaDoca, tomDaDoca } from '../utils/docas.js';
import '../styles/usuarios.css';
import '../styles/docas.css';

const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const Uso = ({ valor, onMudar }) => <select className="usr-input" aria-label="Uso da doca" value={valor} onChange={(e) => onMudar(e.target.value)}>{Object.entries(USOS_DOCA).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>;

function Linha({ d, onSalvar, onExcluir }) {
  const [rascunho, setRascunho] = useState(null);
  if (rascunho) {
    const salvar = async () => { if (await onSalvar(d.id, rascunho)) setRascunho(null); };
    return (
      <tr className="usr-edicao">
        <td data-rotulo="Doca"><input className="usr-input" type="text" aria-label="Nome da doca" autoFocus maxLength={20} value={rascunho.nome} onChange={(e) => setRascunho({ ...rascunho, nome: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') salvar(); if (e.key === 'Escape') setRascunho(null); }} /></td>
        <td data-rotulo="Uso"><Uso valor={rascunho.uso} onMudar={(uso) => setRascunho({ ...rascunho, uso })} /></td>
        <td data-rotulo="Agora">{textoDaDoca(d)}</td>
        <td data-rotulo="Ações"><div className="usr-acoes"><button type="button" className="usr-btn usr-btn--primario" onClick={salvar}>Salvar</button><button type="button" className="usr-btn usr-btn--secundario" onClick={() => setRascunho(null)}>Desistir</button></div></td>
      </tr>
    );
  }
  return (
    <tr>
      <td data-rotulo="Doca"><span className="usr-login">{d.doca}</span></td>
      <td data-rotulo="Uso">{USOS_DOCA[d.uso]}</td>
      <td data-rotulo="Agora"><span className={`selo selo--${tomDaDoca(d)}`}>{textoDaDoca(d)}</span></td>
      <td data-rotulo="Ações"><div className="usr-acoes"><button type="button" className="usr-btn usr-btn--linha" onClick={() => setRascunho({ nome: d.doca, uso: d.uso })}>Editar</button><button type="button" className="usr-btn usr-btn--perigo" onClick={() => onExcluir(d)}>Excluir</button></div></td>
    </tr>
  );
}

export function DocasScreen({ session, onSessionExpired }) {
  const { token } = session;
  const [docas, setDocas] = useState(null);
  const [nomes, setNomes] = useState('');
  const [uso, setUso] = useState('CARREGAMENTO');
  const [aviso, setAviso] = useState(null);
  const ocupado = useRef(false);

  function falhou(e) { if (e instanceof ApiError && e.status === 401) onSessionExpired(); else setAviso({ tom: 'erro', texto: mensagem(e) }); }
  const carregar = () => listarDocas(token).then(setDocas).catch(falhou);
  useEffect(() => { carregar(); }, [token]);

  // Devolve true quando deu certo, para a linha sair do modo de edição.
  async function executar(acao, texto) {
    if (ocupado.current) return false;
    ocupado.current = true;
    try { await acao(); await carregar(); if (texto) setAviso({ tom: 'ok', texto }); return true; } catch (e) { falhou(e); return false; } finally { ocupado.current = false; }
  }
  const lista = separarNomes(nomes);
  async function adicionar(e) {
    e.preventDefault();
    if (lista.length === 0) return;
    if (await executar(() => criarDocas(token, { nomes: lista, uso }))) setNomes('');
  }
  async function excluir(d) {
    if (await confirmar(`Excluir a ${d.doca}? O histórico do que já passou por ela continua guardado.`, 'Excluir doca?', 'Excluir')) executar(() => excluirDoca(token, d.id));
  }

  return (
    <>
      <Cabecalho titulo="Docas" subtitulo="Onde os veículos carregam e os contêineres são desovados" />
      <main className="usr-page">
        <form className="usr-card dc-nova" onSubmit={adicionar} autoComplete="off">
          <label className="usr-field dc-nova__nomes">Nome da doca<input className="usr-input" placeholder="DOCA-01" value={nomes} onChange={(e) => setNomes(e.target.value)} /></label>
          <label className="usr-field">Uso<Uso valor={uso} onMudar={setUso} /></label>
          <button type="submit" className="usr-btn usr-btn--primario" disabled={lista.length === 0}>{lista.length > 1 ? `Adicionar ${lista.length} docas` : 'Adicionar doca'}</button>
          <p className="usr-nota">Para várias de uma vez, separe por vírgula: DOCA-01, DOCA-02, DOCA-03.</p>
        </form>
        {docas === null && !aviso && <p className="usr-aviso">Carregando…</p>}
        {docas?.length === 0 && <p className="usr-aviso">Nenhuma doca cadastrada. Os veículos são liberados para carregar sem doca.</p>}
        {docas?.length > 0 && (
          <section className="usr-card usr-card--tabela">
            <table className="usr-tabela dc-tabela">
              <thead><tr><th>Doca</th><th>Uso</th><th>Agora</th><th>Ações</th></tr></thead>
              <tbody>{docas.map((d) => <Linha key={d.id} d={d} onSalvar={(id, r) => executar(() => editarDoca(token, id, r))} onExcluir={excluir} />)}</tbody>
            </table>
          </section>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}
