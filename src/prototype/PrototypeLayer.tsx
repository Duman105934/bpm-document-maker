import PanelResizer from '../app/PanelResizer';
import { useUiStore } from '../store/uiStore';
import Inspector from './Inspector';
import PrototypeCanvas from './PrototypeCanvas';

import '../styles/prototype.css';

/** Слой «Прототип»: canvas экранов и инспектор справа (скрывается и тянется по ширине). */
export default function PrototypeLayer() {
  const panelVisible = useUiStore(s => s.propertiesVisible);

  return (
    <div className="prototype-layer">
      <PrototypeCanvas />
      { panelVisible && (
        <>
          <PanelResizer />
          <Inspector />
        </>
      ) }
    </div>
  );
}
