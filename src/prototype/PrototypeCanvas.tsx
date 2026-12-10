import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type IsValidConnection,
  type NodeChange,
  type OnBeforeDelete
} from '@xyflow/react';

import '@xyflow/react/dist/style.css';

import { isEditable } from '../app/dom';
import Icon from '../app/Icon';
import { isImageFile } from '../io/images';
import { displayHeight } from '../model/geometry';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import {
  addHotspot,
  addScreens,
  clearNavigations,
  copyHotspot,
  duplicateHotspotInPlace,
  moveScreen,
  moveScreens,
  pasteHotspot,
  removeHotspot,
  setHotspotNavigate
} from './actions';
import { snapBox, type Box, type Gap, type Guide } from './guides';
import NavigateEdge, { type NavigateFlowEdge } from './NavigateEdge';
import ScreenNode, { SCREEN_TARGET_HANDLE, parseElementHandle, type ScreenFlowNode } from './ScreenNode';
import SnapGuides from './SnapGuides';

const nodeTypes = { screen: ScreenNode };
const edgeTypes = { navigate: NavigateEdge };

const EDGE_COLOR = '#2D5BE3';
const DELETE_KEYS = [ 'Delete', 'Backspace' ];

/** Изменения узлов, которые принимаем от React Flow (выделение и удаление — свои). */
const LOCAL_NODE_CHANGES = new Set([ 'position', 'dimensions' ]);

/** Порог прилипания к направляющим, экранные px. */
const SNAP_PX = 6;

const NO_SNAP: { guides: Guide[]; gaps: Gap[] } = { guides: [], gaps: [] };

function nodeBox(node: ScreenFlowNode, position = node.position): Box | null {
  const w = node.measured?.width;
  const h = node.measured?.height;

  return w && h ? { x: position.x, y: position.y, w, h } : null;
}

type HotspotEdge = NavigateFlowEdge;

export default function PrototypeCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}

function Canvas() {
  const screens = useProjectStore(s => s.project!.screens);
  const startScreenId = useProjectStore(s => s.project!.startScreenId);
  const selection = useUiStore(s => s.selection);
  const screenGroup = useUiStore(s => s.screenGroup);
  const tool = useUiStore(s => s.tool);
  const { fitView, getZoom, screenToFlowPosition } = useReactFlow();
  const fileInput = useRef<HTMLInputElement>(null);

  // узлы: из проекта, но React Flow хранит в них measured и позицию во время перетаскивания
  const [ nodes, setNodes ] = useState<ScreenFlowNode[]>([]);

  useEffect(() => {
    setNodes(prev => {
      const byId = new Map(prev.map(node => [ node.id, node ]));

      return screens.map(screen => {
        const old = byId.get(screen.id);

        return {
          ...old,
          id: screen.id,
          type: 'screen' as const,
          position: old?.dragging ? old.position : screen.position,
          dragHandle: '.screen-node__header, .screen-node__image',
          data: { screen, isStart: screen.id === startScreenId },
          selected: selection?.screenId === screen.id || screenGroup.includes(screen.id)
        };
      });
    });
  }, [ screens, startScreenId, selection, screenGroup ]);

  const nodesRef = useRef(nodes);

  nodesRef.current = nodes;

  // направляющие при перетаскивании одного экрана: края и центры прилипают к другим экранам
  const [ snap, setSnap ] = useState(NO_SNAP);

  const onNodesChange = useCallback((changes: NodeChange<ScreenFlowNode>[]) => {
    const local = changes.filter(change => LOCAL_NODE_CHANGES.has(change.type));
    const dragged = local.filter(change => change.type === 'position' && change.dragging && change.position);

    if (dragged.length === 1 && dragged[0].type === 'position' && dragged[0].position) {
      const change = dragged[0];
      const all = nodesRef.current;
      const node = all.find(n => n.id === change.id);
      const box = node && nodeBox(node, change.position);

      if (box) {
        const others = all
          .filter(n => n.id !== change.id)
          .map(n => nodeBox(n))
          .filter((b): b is Box => !!b);
        const result = snapBox(box, others, SNAP_PX / getZoom());

        change.position = { x: result.x, y: result.y };
        setSnap({ guides: result.guides, gaps: result.gaps });
      }
    } else if (local.some(change => change.type === 'position' && !change.dragging)) {
      setSnap(NO_SNAP);
    }

    if (local.length) {
      setNodes(nds => applyNodeChanges(local, nds));
    }
  }, [ getZoom ]);

  // рамка выбора: Shift + протянуть по пустому месту; экран попадает в группу, если рамка его задела
  const [ marquee, setMarquee ] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const marqueeBase = useRef<string[]>([]);

  const onMarqueeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;

    if (!editable || !event.shiftKey || event.button !== 0 || !target.classList.contains('react-flow__pane')) {
      return;
    }

    // иначе react-flow начал бы двигать холст
    event.stopPropagation();
    event.preventDefault();
    target.setPointerCapture?.(event.pointerId);

    const ui = useUiStore.getState();

    marqueeBase.current = ui.screenGroup.length
      ? ui.screenGroup
      : ui.selection?.type === 'screen' ? [ ui.selection.screenId ] : [];
    setMarquee({ x0: event.clientX, y0: event.clientY, x1: event.clientX, y1: event.clientY });
  };

  const onMarqueeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!marquee) {
      return;
    }

    const next = { ...marquee, x1: event.clientX, y1: event.clientY };
    const a = screenToFlowPosition({ x: Math.min(next.x0, next.x1), y: Math.min(next.y0, next.y1) });
    const b = screenToFlowPosition({ x: Math.max(next.x0, next.x1), y: Math.max(next.y0, next.y1) });
    const hit = nodesRef.current
      .filter(node => {
        const box = nodeBox(node);

        return box && box.x < b.x && box.x + box.w > a.x && box.y < b.y && box.y + box.h > a.y;
      })
      .map(node => node.id);

    setMarquee(next);
    useUiStore.getState().selectScreens([ ...marqueeBase.current, ...hit ]);
  };

  const onMarqueeUp = () => setMarquee(null);

  // стрелки: из зон с переходом; выделение стрелок — локальное
  const [ selectedEdges, setSelectedEdges ] = useState<Set<string>>(() => new Set());

  const edges = useMemo<HotspotEdge[]>(() => {
    const ids = new Set(screens.map(s => s.id));

    return screens.flatMap(screen => screen.hotspots.flatMap(hotspot => {
      const action = hotspot.action;

      if (action?.type !== 'navigate' || !ids.has(action.targetScreenId)) {
        return [];
      }

      const id = `nav_${ hotspot.id }`;

      return [ {
        id,
        type: 'navigate' as const,
        source: screen.id,
        sourceHandle: hotspot.id,
        target: action.targetScreenId,
        targetHandle: SCREEN_TARGET_HANDLE,
        selected: selectedEdges.has(id),
        markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLOR, width: 18, height: 18 },
        style: { stroke: EDGE_COLOR, strokeWidth: 2 },
        data: {
          screenId: screen.id,
          hotspotId: hotspot.id,
          rect: hotspot.rect,
          bodyHeight: displayHeight(screen.displayWidth, screen.asset)
        }
      } ];
    }));
  }, [ screens, selectedEdges ]);

  const onEdgesChange = useCallback((changes: EdgeChange<HotspotEdge>[]) => {
    const select = changes.filter(change => change.type === 'select');

    if (!select.length) {
      return;
    }

    setSelectedEdges(prev => {
      const next = new Set(prev);

      select.forEach(change => change.selected ? next.add(change.id) : next.delete(change.id));

      return next;
    });
  }, []);

  // выбор экрана, зоны или группы снимает выделение стрелок
  useEffect(() => {
    if (selection || screenGroup.length) {
      setSelectedEdges(prev => prev.size ? new Set() : prev);
    }
  }, [ selection, screenGroup ]);

  const isValidConnection = useCallback<IsValidConnection>(connection =>
    !!connection.sourceHandle && connection.target !== connection.source, []);

  const onConnect = useCallback((connection: Connection) => {
    const source = useProjectStore.getState().project?.screens.find(screen => screen.id === connection.source);
    const hotspot = source?.hotspots.find(h => h.id === connection.sourceHandle);

    // gateway-зона не превращается в переход молча
    if (hotspot?.action?.type === 'gateway') {
      return;
    }

    // стрелка от найденного элемента экрана: зона по его границам и переход — одним действием
    const element = parseElementHandle(connection.sourceHandle);

    if (element && connection.target !== connection.source) {
      const hotspotId = addHotspot(connection.source, element, connection.target);

      useUiStore.getState().select({ type: 'hotspot', screenId: connection.source, hotspotId });
      return;
    }

    if (connection.sourceHandle && connection.target !== connection.source) {
      setHotspotNavigate(connection.source, connection.sourceHandle, connection.target);
      useUiStore.getState().select({ type: 'hotspot', screenId: connection.source, hotspotId: connection.sourceHandle });
    }
  }, []);

  // удаление клавишей: только стрелки; экраны удаляются из инспектора, зоны — своим обработчиком
  const onBeforeDelete = useCallback<OnBeforeDelete<ScreenFlowNode, HotspotEdge>>(async ({ edges }) => ({
    nodes: [],
    edges: edges.filter(edge => edge.selected)
  }), []);

  const editable = useUiStore(s => s.mode === 'edit' && s.activeLayer === 'prototype');

  const onEdgesDelete = useCallback((deleted: HotspotEdge[]) => {
    clearNavigations(deleted.flatMap(edge => edge.data ? [ { screenId: edge.data.screenId, hotspotId: edge.data.hotspotId } ] : []));
    setSelectedEdges(new Set());
  }, []);

  // клавиатура слоя: R — зоны, Esc — выбор, Delete — удалить зону
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUiStore.getState();

      if (ui.activeLayer !== 'prototype' || ui.mode !== 'edit' || ui.dialog || event.altKey || isEditable(event.target)) {
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        // event.code — чтобы работало и в русской раскладке
        const key = event.code.startsWith('Key') ? event.code.slice(3).toLowerCase() : '';
        const selection = ui.selection;

        // выделенный на странице текст копируется как обычно
        if (key === 'a') {
          event.preventDefault();
          ui.selectScreens(useProjectStore.getState().project?.screens.map(screen => screen.id) ?? []);
        } else if (key === 'c' && selection?.type === 'hotspot' && !window.getSelection()?.toString()) {
          event.preventDefault();
          copyHotspot(selection.screenId, selection.hotspotId);
        } else if (key === 'v' && selection && ui.clipboard) {
          event.preventDefault();
          pasteHotspot(selection.screenId);
        } else if (key === 'd' && selection?.type === 'hotspot') {
          event.preventDefault();
          duplicateHotspotInPlace(selection.screenId, selection.hotspotId);
        }

        return;
      }

      if (event.key === 'r' || event.key === 'R' || event.key === 'к' || event.key === 'К') {
        event.preventDefault();
        ui.setTool(ui.tool === 'hotspot' ? 'select' : 'hotspot');
      } else if (event.key === 'Escape') {
        if (ui.tool !== 'select') {
          ui.setTool('select');
        } else if (ui.selection || ui.screenGroup.length) {
          ui.select(null);
        }
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && ui.selection?.type === 'hotspot') {
        event.preventDefault();
        removeHotspot(ui.selection.screenId, ui.selection.hotspotId);
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // переход со схемы (uiStore.openScreen) — показать экран; слой мог быть скрыт, ждём кадр
  const focusScreen = useUiStore(s => s.focusScreen);

  useEffect(() => {
    if (!focusScreen) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      fitView({ nodes: [ { id: focusScreen.screenId } ], duration: 300, maxZoom: 1, padding: 0.3 });
    });

    return () => cancelAnimationFrame(frame);
  }, [ focusScreen, fitView ]);

  // первый экран в пустом проекте — показать его
  const hadScreens = useRef(screens.length > 0);

  useEffect(() => {
    if (!hadScreens.current && screens.length) {
      setTimeout(() => fitView({ duration: 250, maxZoom: 1 }), 50);
    }

    hadScreens.current = screens.length > 0;
  }, [ screens.length, fitView ]);

  // картинки, брошенные на canvas, становятся экранами
  const onDragOver = (event: DragEvent) => {
    if (Array.from(event.dataTransfer.types).includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const onDrop = (event: DragEvent) => {
    const images = Array.from(event.dataTransfer.files).filter(isImageFile);

    // не картинки (.fmg, .bpmn) обработает общий обработчик окна
    if (!images.length) {
      return;
    }

    event.preventDefault();
    addScreens(images, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  };

  const pickFiles = () => fileInput.current?.click();

  return (
    <div
      className={ `prototype-canvas ${ tool === 'hotspot' ? 'prototype-canvas--draw' : '' }` }
      data-own-drop
      onDragOver={ onDragOver }
      onDrop={ onDrop }
      onPointerDownCapture={ onMarqueeDown }
      onPointerMove={ onMarqueeMove }
      onPointerUp={ onMarqueeUp }
      onPointerCancel={ onMarqueeUp }
    >
      <ReactFlow<ScreenFlowNode, HotspotEdge>
        nodes={ nodes }
        edges={ edges }
        nodeTypes={ nodeTypes }
        edgeTypes={ edgeTypes }
        onNodesChange={ onNodesChange }
        onEdgesChange={ onEdgesChange }
        onNodeClick={ (event, node) => {
          const ui = useUiStore.getState();

          if (event.shiftKey || event.metaKey || event.ctrlKey) {
            // Shift / Ctrl / ⌘ + клик — добавить экран в группу или убрать из неё
            const current = ui.screenGroup.length
              ? ui.screenGroup
              : ui.selection?.type === 'screen' ? [ ui.selection.screenId ] : [];

            ui.selectScreens(current.includes(node.id) ? current.filter(id => id !== node.id) : [ ...current, node.id ]);
            return;
          }

          ui.select({ type: 'screen', screenId: node.id });
        } }
        onNodeDragStart={ (event, node) => {
          const ui = useUiStore.getState();

          // экран из группы тянет за собой всю группу; клик с модификатором обработает onNodeClick
          if (!ui.screenGroup.includes(node.id) && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
            ui.select({ type: 'screen', screenId: node.id });
          }
        } }
        onNodeDragStop={ (_, node, dragged) => {
          setSnap(NO_SNAP);

          if (dragged.length > 1) {
            moveScreens(dragged.map(n => ({ id: n.id, position: n.position })));
            return;
          }

          // позиция после прилипания — в своих узлах
          const snapped = nodesRef.current.find(n => n.id === node.id)?.position ?? node.position;

          moveScreen(node.id, snapped);
        } }
        onEdgeClick={ () => useUiStore.getState().select(null) }
        onPaneClick={ () => useUiStore.getState().select(null) }
        onConnect={ onConnect }
        isValidConnection={ isValidConnection }
        // стрелки клавиатуры двигали бы экран мимо store: позиция пишется только в onNodeDragStop
        disableKeyboardA11y
        onBeforeDelete={ onBeforeDelete }
        onEdgesDelete={ onEdgesDelete }
        // клавиатура react-flow слушает document: на скрытом слое и в просмотре — выключить
        deleteKeyCode={ editable ? DELETE_KEYS : null }
        multiSelectionKeyCode={ null }
        selectionKeyCode={ null }
        nodesConnectable
        connectionRadius={ 30 }
        connectionLineStyle={ { stroke: EDGE_COLOR, strokeWidth: 2 } }
        panOnScroll
        minZoom={ 0.05 }
        maxZoom={ 4 }
        fitView
        fitViewOptions={ { maxZoom: 1 } }
        proOptions={ { hideAttribution: true } }
      >
        <SnapGuides guides={ snap.guides } gaps={ snap.gaps } />
        <Background variant={ BackgroundVariant.Dots } gap={ 22 } size={ 1.4 } color="#CDD2DB" />
        <MiniMap pannable zoomable nodeColor="#D5D9E2" nodeBorderRadius={ 6 } maskColor="rgba(240, 242, 246, 0.72)" />
        <Controls showInteractive={ false } />

        <Panel position="top-left" className="prototype-tools">
          <button type="button" onClick={ pickFiles }>
            <Icon name="plus" />
            Экраны
          </button>
          <span className="prototype-tools__sep" />
          <button
            type="button"
            className={ tool === 'hotspot' ? 'active' : '' }
            aria-pressed={ tool === 'hotspot' }
            title="Зоны: клик по элементу экрана или прямоугольник (R). Esc — выход"
            disabled={ !screens.length }
            onClick={ () => useUiStore.getState().setTool(tool === 'hotspot' ? 'select' : 'hotspot') }
          >
            <Icon name="zone" />
            Зона
            <kbd>R</kbd>
          </button>
          <span className="prototype-tools__sep" />
          <button
            type="button"
            className="prototype-tools__icon"
            title="Показать все экраны"
            aria-label="Показать все экраны"
            disabled={ !screens.length }
            onClick={ () => fitView({ duration: 250, maxZoom: 1 }) }
          >
            <Icon name="fit" />
          </button>
        </Panel>

        { tool === 'hotspot' && (
          <Panel position="top-center" className="prototype-hint">
            Кликните по элементу экрана или нарисуйте прямоугольник
            <kbd>Esc</kbd>
          </Panel>
        ) }
      </ReactFlow>

      { marquee && (
        <div
          className="prototype-marquee"
          style={ {
            left: Math.min(marquee.x0, marquee.x1),
            top: Math.min(marquee.y0, marquee.y1),
            width: Math.abs(marquee.x1 - marquee.x0),
            height: Math.abs(marquee.y1 - marquee.y0)
          } }
        />
      ) }

      { !screens.length && (
        <div className="prototype-empty-hint">
          <span className="prototype-empty-hint__icon"><Icon name="image" size={ 26 } /></span>
          <b>Начните с экранов</b>
          <p>Перетащите сюда скриншоты мобильного приложения — PNG, JPG или SVG</p>
          <button type="button" className="button button--primary" onClick={ pickFiles }>
            <Icon name="plus" />
            Добавить экраны
          </button>
        </div>
      ) }

      <input
        ref={ fileInput }
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
        multiple
        hidden
        onChange={ event => {
          const files = Array.from(event.target.files || []);

          event.target.value = '';

          if (files.length) {
            addScreens(files);
          }
        } }
      />
    </div>
  );
}
