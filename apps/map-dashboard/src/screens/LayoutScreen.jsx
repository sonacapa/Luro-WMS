// Tela de layout (spec, seção 9.4).
// Coordenador e admin editam com o editor de layout, adaptado da base warehouse_layout_editor (MIT; ver public/layout-editor/NOTICE.md).
// Os outros perfis veem o mapa somente leitura, a partir da API.
// O editor abre o último layout salvo no banco (/layout/atual) e grava por /layout/salvar. Também exporta e importa JSON.
import { Cabecalho } from '../components/Cabecalho.jsx';
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client.js';
import { fetchLayout } from '../api/layout.js';
import { flattenRacks, layoutBounds } from '../layout/geometry.js';
import { RackMap } from './RackMap.jsx';
import '../styles/layout.css';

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

export function LayoutScreen({ session, onBack, onSessionExpired, atalhos = [] }) {
  const canEdit = LAYOUT_EDITORS.includes(session.user.role);
  const frameRef = useRef(null);
  // Envia o token ao editor por mensagem (não vai na URL). O editor usa para ler o estoque do banco.
  const enviarToken = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage({ tipo: 'luro:token', token: session.token, papel: session.user.role }, window.location.origin);
  }, [session.token, session.user.role]);
  const { zones, loadError, limparErro } = useLayout(session.token, onSessionExpired);

  return (
    <div className="layout-screen">
      <Cabecalho titulo="Layout do armazém" onSair={onBack}
        acoes={atalhos.length > 0 && atalhos.map(([nome, abrir]) => <button key={nome} type="button" onClick={abrir}>{nome}</button>)} />

      {canEdit ? (
        <iframe
          ref={frameRef}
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
