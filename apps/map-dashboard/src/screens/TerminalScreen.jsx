// Dados do terminal que usa o sistema (só ADM): saem no cabeçalho do termo de avaria.
import { useEffect, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { emBase64, reduzirLogo } from '../utils/foto.js';
import { formatarCnpj } from '../utils/terminal.js';
import { TopoDoTermo } from './agendamentos/TermoAvaria.jsx';
import '../styles/usuarios.css';
import '../styles/termo.css';

const VAZIO = { nome: '', cnpj: '', endereco: '', logo: null };
const mensagem = (e) => (e instanceof ApiError ? e.message : 'Não foi possível concluir a operação.');
const doServidor = (t) => ({ ...VAZIO, nome: t?.nome ?? '', cnpj: formatarCnpj(t?.cnpj), endereco: t?.endereco ?? '', logo: t?.logo ?? null });

export function TerminalScreen({ session, onSessionExpired }) {
  const { token } = session;
  const [dados, setDados] = useState(null);
  const [logoMudou, setLogoMudou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState(null);

  function falhou(e) {
    if (e instanceof ApiError && e.status === 401) onSessionExpired();
    else setAviso({ tom: 'erro', texto: mensagem(e) });
  }
  useEffect(() => { request('/terminal', { token }).then((r) => setDados(doServidor(r.terminal))).catch(falhou); }, [token]);

  const alterar = (campo) => (e) => setDados({ ...dados, [campo]: e.target.value });
  const trocarLogo = (logo) => { setDados((d) => ({ ...d, logo })); setLogoMudou(true); };
  async function escolher(e) {
    const [arquivo] = e.target.files;
    e.target.value = '';
    if (!arquivo) return;
    try { trocarLogo(`data:image/png;base64,${await emBase64(await reduzirLogo(arquivo))}`); } catch { setAviso({ tom: 'erro', texto: 'Não consegui abrir esta imagem. Use um arquivo PNG ou JPG.' }); }
  }
  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    try {
      const { logo, ...textos } = dados;
      const r = await request('/terminal', { method: 'PUT', token, body: { ...textos, ...(logoMudou && { logo: logo?.split(',')[1] ?? null }) } });
      setDados(doServidor(r.terminal));
      setLogoMudou(false);
      setAviso({ tom: 'ok', texto: 'Dados do terminal salvos. Os próximos termos já saem com eles.' });
    } catch (erro) { falhou(erro); } finally { setSalvando(false); }
  }

  return (
    <>
      <Cabecalho titulo="Dados do terminal" subtitulo="Aparecem no cabeçalho do termo de avaria" />
      <main className="usr-page">
        {!dados && !aviso && <p className="usr-aviso">Carregando…</p>}
        {dados && (
          <>
            <section className="usr-card">
              <form className="ter-form" onSubmit={salvar} autoComplete="off">
                <label className="usr-field">Nome do terminal
                  <input className="usr-input" value={dados.nome} onChange={alterar('nome')} maxLength={120} />
                </label>
                <label className="usr-field">CNPJ
                  <input className="usr-input" value={dados.cnpj} onChange={alterar('cnpj')} onBlur={() => setDados((d) => ({ ...d, cnpj: formatarCnpj(d.cnpj) }))} maxLength={24} />
                </label>
                <label className="usr-field ter-inteiro">Endereço
                  <input className="usr-input" value={dados.endereco} onChange={alterar('endereco')} maxLength={200} />
                </label>
                <div className="ter-inteiro ter-acoes">
                  <label className="usr-btn usr-btn--secundario ter-arquivo">{dados.logo ? 'Trocar logo' : 'Escolher logo'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={escolher} />
                  </label>
                  {dados.logo && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => trocarLogo(null)}>Remover logo</button>}
                  <button type="submit" className="usr-btn usr-btn--primario" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar dados'}</button>
                </div>
              </form>
            </section>
            <section className="usr-card" aria-label="Como fica no termo">
              <h2>Como fica no termo</h2>
              <div className="termo__folha ter-previa"><TopoDoTermo titulo="Termo de avaria de origem" terminal={dados} /></div>
              <p className="usr-nota">Sem nenhum dado preenchido, o termo traz um espaço em branco para o carimbo.</p>
            </section>
          </>
        )}
        <AvisoCentral texto={aviso?.texto} tom={aviso?.tom} onFechar={() => setAviso(null)} />
      </main>
    </>
  );
}
