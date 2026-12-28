// Início: o que precisa de alguém agora, com o botão que leva à solução, e os números do dia.
import { useEffect, useState } from 'react';
import { ApiError, request } from '../api/client.js';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { Icone } from '../components/Icone.jsx';
import { gruposDo, podeAbrir } from '../navegacao.js';
import '../styles/inicio.css';

const ATUALIZAR_MS = 60_000;
const MAX_NA_LISTA = 8;
const VE_PENDENCIAS = ['ADMIN', 'GESTOR', 'COORDENADOR', 'OPERADOR', 'AUDITOR', 'DOCUMENTACAO'];
const TOM = { Bloqueado: 'erro', Atrasado: 'aviso', 'Não achada': 'aviso', 'Sem posição': 'aviso', 'Não veio': 'neutro', Documento: 'neutro' };
const inteiro = (n) => n.toLocaleString('pt-BR');

function useAtualizado(caminho, token, onSessionExpired) {
  const [dados, setDados] = useState(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (!caminho) return undefined;
    let ativo = true;
    const carregar = () => request(caminho, { token })
      .then((r) => { if (ativo) { setDados(r); setFalhou(false); } })
      .catch((e) => { if (!ativo) return; if (e instanceof ApiError && e.status === 401) onSessionExpired(); else setFalhou(true); });
    carregar();
    const id = setInterval(carregar, ATUALIZAR_MS);
    return () => { ativo = false; clearInterval(id); };
  }, [caminho, token, onSessionExpired]);
  return [dados, falhou];
}

// Números do dia. Cada um abre a tela de onde ele vem, quando o perfil tem acesso.
function Numeros({ r, papel, onAbrir }) {
  const livres = r ? r.posicoes - r.ocupadas : 0;
  const ocupacao = r?.posicoes > 0 ? Math.round((r.ocupadas / r.posicoes) * 100) : 0;
  const itens = [
    ['layout', r && `${ocupacao}%`, r ? `ocupado, ${inteiro(livres)} posições livres` : 'ocupação do armazém'],
    ['agendamentos', r && `${r.carregamentosConcluidos} de ${r.carregamentos}`, 'carregamentos concluídos hoje'],
    ['desovas', r && inteiro(r.desovas), r ? `desovas em aberto, ${r.desovasEmAndamento} em andamento` : 'desovas em aberto'],
    ['coletor', r && inteiro(r.semPosicao), 'etiquetas ainda sem posição'],
  ];
  return (
    <div className="ini-numeros" role="group" aria-label="Números do dia" aria-busy={!r}>
      {itens.map(([tela, numero, nota]) => {
        const conteudo = <><strong>{numero ?? '—'}</strong><span>{nota}</span></>;
        return podeAbrir(papel, tela) ? <button key={tela} type="button" onClick={() => onAbrir(tela)}>{conteudo}</button> : <div key={tela}>{conteudo}</div>;
      })}
    </div>
  );
}

function Pendencias({ lista, falhou, papel, onAbrir }) {
  const [todas, setTodas] = useState(false);
  if (lista === null) return <p className="usr-aviso" role="status">{falhou ? 'Não foi possível carregar as pendências. Tentando de novo em 1 minuto.' : 'Carregando…'}</p>;
  if (lista.length === 0) return <p className="ini-vazio">Nada pendente agora. Tudo no prazo.</p>;
  const visiveis = todas ? lista : lista.slice(0, MAX_NA_LISTA);
  return (
    <>
      <ul className="ini-lista">
        {visiveis.map((p) => (
          <li key={`${p.tela}-${p.id}`}>
            <span className={`selo selo--${TOM[p.tipo] ?? 'neutro'}`}>{p.tipo}</span>
            <div><strong>{p.titulo}</strong><small>{p.texto}</small></div>
            {podeAbrir(papel, p.tela) && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => onAbrir(p.tela)}>{p.acao}</button>}
          </li>
        ))}
      </ul>
      {lista.length > MAX_NA_LISTA && !todas && <button type="button" className="usr-btn usr-btn--secundario" onClick={() => setTodas(true)}>Ver as {lista.length} pendências</button>}
    </>
  );
}

// Quem não acompanha pendências (conferente) entra direto nas opções que usa.
function Atalhos({ papel, onAbrir }) {
  const itens = gruposDo(papel).flatMap(([, x]) => x).filter(([t]) => t !== 'home');
  return (
    <div className="ini-atalhos">
      {itens.map(([t, nome]) => <button key={t} type="button" onClick={() => onAbrir(t)}><Icone nome={t} />{nome}</button>)}
    </div>
  );
}

export function InicioScreen({ session, onAbrir, onSessionExpired }) {
  const papel = session.user.role;
  const vePendencias = VE_PENDENCIAS.includes(papel);
  const [resumo] = useAtualizado('/inicio/resumo', session.token, onSessionExpired);
  const [pendencias, falhou] = useAtualizado(vePendencias ? '/inicio/pendencias' : null, session.token, onSessionExpired);
  const n = pendencias?.length;
  const titulo = !vePendencias || n === undefined ? `Olá, ${session.user.fullName.split(' ')[0]}` : n === 0 ? 'Tudo em dia' : n === 1 ? '1 pendência para resolver' : `${n} pendências para resolver`;
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <>
      <Cabecalho titulo={titulo} subtitulo={<span className="ini-data">{hoje}</span>} />
      <main className="ini">
        <Numeros r={resumo} papel={papel} onAbrir={onAbrir} />
        {vePendencias ? <section aria-labelledby="ini-t"><h2 id="ini-t">Resolver agora</h2><Pendencias lista={pendencias} falhou={falhou} papel={papel} onAbrir={onAbrir} /></section> : <Atalhos papel={papel} onAbrir={onAbrir} />}
      </main>
    </>
  );
}
