// Tela de layout (spec, seção 9.4).
// Coordenador e admin editam com o editor de layout, adaptado da base warehouse_layout_editor (MIT; ver public/layout-editor/NOTICE.md).
// Os outros perfis veem o mapa somente leitura, a partir da API.
// Limitação atual: o editor guarda o layout no navegador (localStorage), não no banco. Ainda não está ligado à API.
import { AvisoCentral } from '../components/Dialogo.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchLayout } from '../api/layout.js';
import { flattenRacks, layoutBounds } from '../layout/geometry.js';
import { RackMap } from './RackMap.jsx';
import '../styles/layout.css';

// Só coordenador e admin editam (spec, seção 12).
const LAYOUT_EDITORS = ['COORDENADOR', 'ADMIN'];
const EDITOR_URL = '/layout-editor/index.html';

function useLayout(token) {
  const [zones, setZones] = useState([]);
  const [loadError, setLoadError] = useState('');

  const reload = useCallback(async () => {
    try {
      setZones(await fetchLayout(token));
      setLoadError('');
    } catch (error) {
      setLoadError(error.message);
    }
  }, [token]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { zones, loadError, limparErro: () => setLoadError('') };
}

function ReadOnlyMap({ zones, loadError, limparErro }) {
  const racks = useMemo(() => flattenRacks(zones), [zones]);
  const bounds = useMemo(() => layoutBounds(racks), [racks]);
  return (
    <section className="layout-screen__map layout-screen__map--full" aria-label="Mapa do armazém">
      <AvisoCentral texto={loadError} onFechar={limparErro} />
      <RackMap racks={racks} bounds={bounds} />
      <p className="layout-hint">{racks.length} racks · somente leitura. Edição: coordenador ou admin.</p>
    </section>
  );
}

export function LayoutScreen({ session, onBack, atalhos = [] }) {
  const canEdit = LAYOUT_EDITORS.includes(session.user.role);
  const frameRef = useRef(null);
  // Envia o token ao editor por mensagem (não vai na URL). O editor usa para ler o estoque do banco.
  const enviarToken = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage({ tipo: 'luro:token', token: session.token, papel: session.user.role }, window.location.origin);
  }, [session.token, session.user.role]);
  const { zones, loadError, limparErro } = useLayout(session.token);

  return (
    <div className="layout-screen">
      <header className="layout-screen__head">
        <h1>Layout do armazém</h1>
        <div className="layout-screen__actions">
          {atalhos.map(([nome, abrir]) => <button key={nome} type="button" className="ghost-button" onClick={abrir}>{nome}</button>)}
          <button type="button" className="ghost-button" onClick={onBack}>Voltar</button>
        </div>
      </header>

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
