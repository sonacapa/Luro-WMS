// Dossiê do sistema: resumo, o que já foi feito, pendências, decisões em aberto e próximos passos. Só ADM.
import { useEffect, useState } from 'react';
import { Cabecalho } from '../components/Cabecalho.jsx';
import { ApiError } from '../api/client.js';
import { lerDossie } from '../api/dossie.js';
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

export function DossieScreen({ session, onBack, onSessionExpired }) {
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

  return (
    <div className="dss">
      <Cabecalho titulo="Dossiê do sistema" subtitulo="Estado do LuRo WMS" onSair={onBack} />
      <main className="dss-corpo">
        {erro && <p className="dss-erro" role="alert">{erro}</p>}
        {!erro && !dossie && <p className="dss-carregando" aria-busy="true">Carregando…</p>}
        {dossie && <Conteudo dossie={dossie} />}
      </main>
    </div>
  );
}
