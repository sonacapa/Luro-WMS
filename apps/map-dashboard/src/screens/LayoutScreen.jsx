// Tela de layout (spec, seção 9.4).
// Aberta pelo botão Editar layout do mapa (screens/MapaScreen.jsx), só para o administrador, com o editor de layout, adaptado da base warehouse_layout_editor (MIT; ver public/layout-editor/NOTICE.md).
// Os outros perfis veem o mapa somente leitura, a partir da API.
// O editor abre o último layout salvo no banco (/layout/atual) e grava por /layout/salvar. Também exporta e importa JSON.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { fetchLayout } from '../api/layout.js';
import { flattenRacks, layoutBounds } from '../layout/geometry.js';
import { montarCorredores } from '../utils/mapa.js';
import { useVoltar } from '../utils/voltar.js';
import { Mapa3D } from './mapa/Mapa3D.jsx';
import { RackMap } from './RackMap.jsx';
import '../styles/layout.css';
import '../styles/mapa.css';

// Só coordenador e admin editam (spec, seção 12).
const LAYOUT_EDITORS = ['COORDENADOR', 'ADMIN'];
const EDITOR_URL = '/layout-editor/index.html';

function useLayout(token, onSessionExpired) {
  const [zones, setZones] = useState(null);
  const [loadError, setLoadError] = useState('');

  const reload = useCallback(async () => {
    try {
      setZones(await fetchLayout(token));
      setLoadError('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionExpired();
      setZones([]);
      setLoadError(error.message);
    }
    return undefined;
  }, [token, onSessionExpired]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { zones, loadError, limparErro: () => setLoadError('') };
}

function ReadOnlyMap({ zones, loadError, limparErro }) {
  const racks = useMemo(() => flattenRacks(zones ?? []), [zones]);
  const bounds = useMemo(() => layoutBounds(racks), [racks]);
  return (
    <section className="layout-screen__map layout-screen__map--full" aria-label="Mapa do armazém">
      <AvisoCentral texto={loadError} onFechar={limparErro} />
      {zones === null ? <p className="layout-hint" role="status">Carregando o mapa…</p> : <RackMap racks={racks} bounds={bounds} />}
      <p className="layout-hint">{racks.length} racks · somente leitura. Edição: coordenador ou admin.</p>
    </section>
  );
}

export function LayoutScreen({ session, onSessionExpired }) {
  const canEdit = LAYOUT_EDITORS.includes(session.user.role);
  const frameRef = useRef(null);
  // Envia o token ao editor por mensagem (não vai na URL). O editor usa para ler o estoque do banco.
  const enviarToken = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage({ tipo: 'luro:token', token: session.token, papel: session.user.role, desenhar: true }, window.location.origin);
  }, [session.token, session.user.role]);
  const { zones, loadError, limparErro } = useLayout(session.token, onSessionExpired);

  // Vista 3D do desenho que está no editor, salvo ou não: a mesma do mapa do armazém. O editor continua aberto por trás.
  const [slots3d, setSlots3d] = useState(null);
  const [escolhido, setEscolhido] = useState(null);
  const corredores = useMemo(() => montarCorredores(slots3d ?? []), [slots3d]);
  useEffect(() => {
    const receber = (e) => {
      if (e.origin === window.location.origin && e.source === frameRef.current?.contentWindow && e.data?.tipo === 'luro:posicoes') { setEscolhido(null); setSlots3d(e.data.slots); }
    };
    window.addEventListener('message', receber);
    return () => window.removeEventListener('message', receber);
  }, []);
  const pedir3d = () => frameRef.current?.contentWindow?.postMessage({ tipo: 'luro:pedir-posicoes' }, window.location.origin);
  useVoltar(slots3d !== null, () => setSlots3d(null), 0.5);

  return (
    <div className="layout-screen">
      <Cabecalho titulo={slots3d ? 'Layout em 3D' : 'Editar layout'} subtitulo={slots3d ? 'O desenho como está agora, mesmo antes de salvar' : 'Desenhe ruas e prateleiras. Prateleira com carga não muda nem some.'}
        acoes={canEdit && <button type="button" onClick={slots3d ? () => setSlots3d(null) : pedir3d}>{slots3d ? 'Voltar ao desenho' : 'Ver em 3D'}</button>} />
      {slots3d && (
        <section className="layout-3d">
          {corredores.length === 0 ? <p className="mp__aviso">Ainda não há prateleiras no desenho.</p> : <Mapa3D corredores={corredores} nivel={null} filtro={null} atual={escolhido?.rua ?? ''} escolhido={escolhido} onEscolher={setEscolhido} />}
        </section>
      )}

      {canEdit ? (
        <iframe
          ref={frameRef}
          hidden={slots3d !== null}
          onLoad={enviarToken}
          className="layout-editor-frame"
          src={EDITOR_URL}
          title="Editor de layout do armazém"
        />
      ) : (
        <ReadOnlyMap zones={zones} loadError={loadError} limparErro={limparErro} />
      )}
    </div>
  );
}
