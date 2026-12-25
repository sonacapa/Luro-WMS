// Dossiê do sistema (só ADM): a pessoa escolhe entre ler o dossiê (feito, pendências, decisões) e abrir a apresentação.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { ApiError } from '../api/client.js';
import { lerDossie } from '../api/dossie.js';
import { useVoltar } from '../utils/voltar.js';
import { ApresentacaoScreen } from './ApresentacaoScreen.jsx';
import '../styles/dossie.css';

const NIVEIS = {
  bloqueia: 'Bloqueia uso real',
  importante: 'Importante',
  negocio: 'Negócio e compliance',
};

function mensagem(error) {
  return error instanceof ApiError ? error.message : 'Não foi possível carregar o dossiê.';
}

function Item({ item }) {
  return (
    <li className="dss-item">
      {item.nivel && <span className={`dss-nivel dss-nivel--${item.nivel}`}>{NIVEIS[item.nivel]}</span>}
      <span>{item.texto}</span>
    </li>
  );
}

function Secao({ secao }) {
  return (
    <section className="dss-secao" aria-labelledby={`dss-${secao.id}`}>
      <h2 id={`dss-${secao.id}`}>{secao.titulo}</h2>
      <ul className="dss-lista">
        {secao.itens.map((item) => <Item key={item.texto} item={item} />)}
      </ul>
    </section>
  );
}

function Conteudo({ dossie }) {
  return (
    <>
      <p className="dss-resumo">{dossie.resumo}</p>
      <dl className="dss-indicadores">
        {dossie.indicadores.map((i) => (
          <div key={i.rotulo}>
            <dt>{i.rotulo}</dt>
            <dd>{i.valor}</dd>
            <small>{i.nota}</small>
          </div>
        ))}
      </dl>
      {dossie.secoes.map((secao) => <Secao key={secao.id} secao={secao} />)}
      <p className="dss-rodape">Atualizado em {dossie.atualizadoEm}. Visível só para o administrador.</p>
    </>
  );
}

const OPCOES = [
  { id: 'dossie', titulo: 'Ver o dossiê', texto: 'O que já foi feito, o que falta e as decisões em aberto. Uso interno.' },
  { id: 'apresentacao', titulo: 'Ver a apresentação', texto: 'O sistema em telas, do contêiner ao caminhão. Para mostrar a outras empresas.' },
];

function Escolha({ onEscolher, ultima }) {
  return (
    <div className="dss-escolha">
      {OPCOES.map((o) => (
        <button key={o.id} type="button" className="dss-opcao" autoFocus={o.id === ultima} onClick={() => onEscolher(o.id)}>
          <strong>{o.titulo}</strong>
          <span>{o.texto}</span>
        </button>
      ))}
    </div>
  );
}

function Leitura({ session, onSessionExpired }) {
  const [dossie, setDossie] = useState(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    lerDossie(session.token)
      .then((dados) => { if (ativo) setDossie(dados); })
      .catch((e) => {
        if (!ativo) return;
        if (e instanceof ApiError && e.status === 401) return onSessionExpired();
        setErro(mensagem(e));
      });
    return () => { ativo = false; };
  }, [session.token, onSessionExpired]);

  if (erro) return <p className="dss-erro" role="alert">{erro}</p>;
  if (!dossie) return <p className="dss-carregando" aria-busy="true">Carregando…</p>;
  return <Conteudo dossie={dossie} />;
}

export function DossieScreen({ session, onBack, onSessionExpired }) {
  const [aberto, setAberto] = useState(null);
  // Ao voltar, o foco fica no cartão que estava aberto.
  const [ultima, setUltima] = useState(null);
  const corpo = useRef(null);
  const fechar = useCallback(() => setAberto(null), []);
  const abrir = (id) => { setUltima(id); setAberto(id); };
  useEffect(() => { if (aberto === 'dossie') corpo.current.focus(); }, [aberto]);
  useVoltar(aberto !== null, fechar, 0);

  if (aberto === 'apresentacao') return <ApresentacaoScreen session={session} onFechar={fechar} onSessionExpired={onSessionExpired} />;
  return (
    <div className="dss">
      <Cabecalho titulo="Dossiê do sistema" subtitulo="Estado do LuRo WMS" onSair={onBack} />
      <main className="dss-corpo" ref={corpo} tabIndex={-1}>
        {aberto === 'dossie' ? <Leitura session={session} onSessionExpired={onSessionExpired} /> : <Escolha onEscolher={abrir} ultima={ultima} />}
      </main>
    </div>
  );
}
