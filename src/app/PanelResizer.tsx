import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

import { useUiStore } from '../store/uiStore';

const KEY_STEP = 20;

/**
 * Ручка на левом краю правой панели: потянуть — изменить ширину, двойной клик — ширина по умолчанию.
 * С клавиатуры — стрелки влево/вправо. Ширина общая для прототипа и схемы и запоминается.
 */
export default function PanelResizer() {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  const currentWidth = (handle: HTMLElement) =>
    (handle.nextElementSibling as HTMLElement | null)?.getBoundingClientRect().width ?? 340;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: currentWidth(event.currentTarget) };
    document.body.classList.add('panel-resizing');
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) {
      return;
    }

    // панель справа: тянем влево — шире
    useUiStore.getState().setPanelWidth(drag.current.startWidth + drag.current.startX - event.clientX);
  };

  const stop = () => {
    drag.current = null;
    document.body.classList.remove('panel-resizing');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0;

    if (delta) {
      event.preventDefault();
      useUiStore.getState().setPanelWidth(currentWidth(event.currentTarget) + delta);
    }
  };

  return (
    <div
      className="panel-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Ширина панели"
      title="Потяните, чтобы изменить ширину. Двойной клик — по умолчанию"
      tabIndex={ 0 }
      onPointerDown={ onPointerDown }
      onPointerMove={ onPointerMove }
      onPointerUp={ stop }
      onPointerCancel={ stop }
      onDoubleClick={ () => useUiStore.getState().setPanelWidth(null) }
      onKeyDown={ onKeyDown }
    />
  );
}
