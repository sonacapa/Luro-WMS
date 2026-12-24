// Travas (bloqueios): aplicar por etiqueta e baixar com motivo. Trava de órgão (RFB, ANVISA, MAPA), de avaria e de lacre
// só é baixada por coordenador ou administrador, com evidência (regra R-05).
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client.js';
import { aplicarTrava, baixarTrava, listarTravas } from '../api/travas.js';
import { lerFotoAvaria, listarAvarias } from '../api/avarias.js';
import { Miniatura, quando } from './desova/comum.jsx';
import '../styles/usuarios.css';
import '../styles/desova.css';

const TIPOS = [
  ['BLOQ_RFB', 'Receita Federal'], ['BLOQ_ANVISA', 'ANVISA'], ['BLOQ_MAPA', 'MAPA'], ['BLOQ_DTA', 'DTA'],
  ['BLOQ_AVARIA', 'Avaria'], ['BLOQ_LACRE', 'Lacre'], ['BLOQ_COMERCIAL', 'Comercial'],
];
const SO_COORDENACAO = ['BLOQ_RFB', 'BLOQ_ANVISA', 'BLOQ_MAPA', 'BLOQ_AVARIA', 'BLOQ_LACRE'];
const rotulo = (tipo) => TIPOS.find(([t]) => t === tipo)?.[1] ?? tipo;
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');

function NovaTrava({ token, onFeito, onErro }) {
  const [dados, setDados] = useState({ lpn: '', tipo: 'BLOQ_RFB', referencia: '', motivo: '', evidencia: '' });
  const alterar = (c) => (e) => setDados((d) => ({ ...d, [c]: e.target.value }));
  async function enviar(e) {
    e.preventDefault();
    try {
      await aplicarTrava(token, dados.lpn.trim().toUpperCase(), {
        tipo: dados.tipo, referencia: dados.referencia, motivo: dados.motivo, evidencia: dados.evidencia,
      });
      setDados((d) => ({ ...d, lpn: '', referencia: '', motivo: '', evidencia: '' }));
      onFeito();
    } catch (error) { onErro(mensagem(error)); }
  }
  return (
    <section className="usr-card">
      <h2>Aplicar trava</h2>
      <form className="usr-form-grid" onSubmit={enviar} autoComplete="off">
        <label className="usr-field">Etiqueta (LPN)<input className="usr-input" value={dados.lpn} onChange={alterar('lpn')} required /></label>
        <label className="usr-field">Tipo
          <select className="usr-input" value={dados.tipo} onChange={alterar('tipo')}>
            {TIPOS.filter(([v]) => v !== 'BLOQ_AVARIA').map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
        <label className="usr-field">Referência (nº do processo)<input className="usr-input" value={dados.referencia} onChange={alterar('referencia')} /></label>
        <label className="usr-field">Motivo<input className="usr-input" value={dados.motivo} onChange={alterar('motivo')} required /></label>
        <button type="submit" className="usr-btn usr-btn--primario">Aplicar</button>
      </form>
    </section>
  );
}

const lerFoto = (token, caminho, _id, pequena) => lerFotoAvaria(token, caminho, pequena);

// O que foi registrado da avaria, para a coordenação conferir antes de baixar a trava.
function Avarias({ token, lpn, onErro }) {
  const [lista, setLista] = useState(null);
  async function abrir() {
    try { setLista(await listarAvarias(token, lpn)); } catch (error) { onErro(mensagem(error)); }
  }
  if (!lista) return <button type="button" className="usr-btn usr-btn--secundario" onClick={abrir}>Ver avaria</button>;
  if (lista.length === 0) return <small>Sem registro de foto, peso e medidas.</small>;
  return lista.map((a) => (
    <div key={a.registradaEm}>
      <small>{a.quantidade} volume(s) · {a.peso ?? '—'} kg · {a.comprimento ?? '—'} × {a.largura ?? '—'} × {a.altura ?? '—'} cm<br />{a.motivo}<br />{a.origem === 'DESOVA' ? 'Na desova' : 'No armazém'}, {a.registradaPor}, {quando(a.registradaEm)}</small>
      <div className="dsv-foto">{a.fotos.map((f) => <Miniatura key={f} token={token} desovaId={f} foto={{ id: f, tiradaPor: a.registradaPor, tiradaEm: a.registradaEm }} ler={lerFoto} />)}</div>
    </div>
  ));
}

function LinhaTrava({ trava, token, coordenacao, onFeito, onErro }) {
  const [abrir, setAbrir] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [evidencia, setEvidencia] = useState('');
  const controlada = SO_COORDENACAO.includes(trava.tipo);
  async function baixar(e) {
    e.preventDefault();
    try { await baixarTrava(token, trava.id, { motivo, evidencia }); onFeito(); } catch (error) { onErro(mensagem(error)); }
  }
  return (
    <tr>
      <td data-rotulo="Etiqueta"><span className="usr-login">{trava.lpn}</span></td>
      <td data-rotulo="Tipo"><span className={`usr-badge ${controlada ? 'usr-badge--pendente' : 'usr-badge--inativo'}`}>{rotulo(trava.tipo)}</span></td>
      <td data-rotulo="Referência">{trava.referencia ?? '—'}</td>
      <td data-rotulo="Motivo">{trava.motivo}{trava.tipo === 'BLOQ_AVARIA' && <div><Avarias token={token} lpn={trava.lpn} onErro={onErro} /></div>}</td>
      <td data-rotulo="Aplicada">{trava.aplicadaPor} · {new Date(trava.aplicadaEm).toLocaleString('pt-BR')}</td>
      <td data-rotulo="Ações">
        {!abrir && (controlada && !coordenacao
          ? <span className="usr-badge usr-badge--inativo">só coordenador baixa</span>
          : <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAbrir(true)}>Baixar</button>)}
        {abrir && (
          <form className="usr-acoes" onSubmit={baixar}>
            <input className="usr-input" placeholder="Motivo da baixa" value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
            <input className="usr-input" placeholder={controlada ? 'Evidência (obrigatória)' : 'Evidência (opcional)'} value={evidencia}
              onChange={(e) => setEvidencia(e.target.value)} required={controlada} />
            <button type="submit" className="usr-btn usr-btn--primario">Confirmar</button>
            <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setAbrir(false)}>Cancelar</button>
          </form>
        )}
      </td>
    </tr>
  );
}

export function TravasScreen({ session, onBack, onSessionExpired }) {
  const [travas, setTravas] = useState([]);
  const [erro, setErro] = useState('');
  const coordenacao = ['COORDENADOR', 'ADMIN'].includes(session.user.role);
  const podeAplicar = ['OPERADOR', 'COORDENADOR', 'ADMIN'].includes(session.user.role);

  const carregar = useCallback(async () => {
    try { setTravas(await listarTravas(session.token)); setErro(''); } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setErro(mensagem(error));
    }
  }, [session.token, onSessionExpired]);
  useEffect(() => { carregar(); }, [carregar]);

  return (
    <main className="usr-page">
      <header className="usr-header">
        <h1>Travas</h1>
        <button type="button" className="usr-btn usr-btn--secundario" onClick={onBack}>Voltar</button>
      </header>
      {podeAplicar && <NovaTrava token={session.token} onFeito={carregar} onErro={setErro} />}
      <AvisoCentral texto={erro} onFechar={() => setErro('')} />
      <section className="usr-card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="usr-tabela">
          <thead><tr><th>Etiqueta</th><th>Tipo</th><th>Referência</th><th>Motivo</th><th>Aplicada</th><th>Ações</th></tr></thead>
          <tbody>
            {travas.length === 0 && <tr><td colSpan={6} className="usr-aviso">Nenhuma trava ativa.</td></tr>}
            {travas.map((t) => (
              <LinhaTrava key={t.id} trava={t} token={session.token} coordenacao={coordenacao} onFeito={carregar} onErro={setErro} />
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
