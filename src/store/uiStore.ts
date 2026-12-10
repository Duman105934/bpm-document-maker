import { create } from 'zustand';

import { bpmnBridge } from '../bpmn/bpmnBridge';
import { viewerBridge } from '../bpmn/viewerBridge';
import type { ApiCall, Hotspot } from '../model/types';

export type Layer = 'prototype' | 'bpmn';
export type Mode = 'edit' | 'view';
export type StatusType = 'info' | 'success' | 'warning' | 'error';

export type Selection =
  | { type: 'screen'; screenId: string }
  | { type: 'hotspot'; screenId: string; hotspotId: string }
  | null;

/** Инструмент слоя прототипа: выбор/перемещение или рисование зон. */
export type PrototypeTool = 'select' | 'hotspot';

export interface UiState {
  activeLayer: Layer;
  mode: Mode;
  selection: Selection;
  /** несколько выбранных экранов (Shift+клик, рамка с Shift, Ctrl/⌘+A); при выборе — selection = null */
  screenGroup: string[];
  tool: PrototypeTool;
  /** правая панель (инспектор прототипа, свойства схемы) показана; запоминается между сессиями */
  propertiesVisible: boolean;
  /** ширина правой панели, px; null — по умолчанию из CSS (--panel-width) */
  panelWidth: number | null;
  status: { message: string; type: StatusType } | null;
  dialog: 'new' | 'settings' | null;
  /** запрос показать экран на canvas прототипа (fitView); nonce — повторный запрос того же экрана */
  focusScreen: { screenId: string; nonce: number } | null;
  /** идёт выбор узла на схеме («Выбрать на схеме») */
  picking: boolean;
  problemsVisible: boolean;
  /** скопированная зона (Ctrl/⌘+C): вставляется на выбранный экран (Ctrl/⌘+V) */
  clipboard: { hotspot: Hotspot; screenId: string } | null;

  /** режим «Просмотр»: XML схемы, снятый при входе */
  viewXml: string | null;
  /** экран в плеере; им управляет единый проход (bpmn/tokenWalk.ts) */
  viewScreenId: string | null;
  /** открытая карточка вызова backend */
  viewCall: { call: ApiCall; screenId: string } | null;

  setLayer(layer: Layer): void;
  setMode(mode: Mode): void;
  select(selection: Selection): void;
  /** Выбрать экраны группой; один экран — обычный выбор экрана. */
  selectScreens(screenIds: string[]): void;
  setTool(tool: PrototypeTool): void;
  toggleProperties(): void;
  setPanelWidth(width: number | null): void;
  openDialog(dialog: UiState['dialog']): void;
  showStatus(message: string, type?: StatusType, timeout?: number): void;
  setPicking(picking: boolean): void;
  toggleProblems(visible?: boolean): void;
  setClipboard(clipboard: UiState['clipboard']): void;

  /** Слой «Прототип», показать и выделить экран (или зону). */
  openScreen(screenId: string, hotspotId?: string): void;
  /** Слой «Backend», центрировать и подсветить узел. @returns false, если узла нет */
  openBpmnElement(elementId: string): boolean;

  /** Войти в просмотр (XML уже снят), начиная с экрана screenId. */
  startView(xml: string, screenId: string | null): void;
  exitView(): void;
  /** Показать карточку вызова; если задан узел — перейти к нему на схеме. */
  viewOpenCall(call: ApiCall, screenId: string): void;
  closeViewCall(): void;
}

let statusTimer: ReturnType<typeof setTimeout> | undefined;

const PANEL_PREF_KEY = 'bpm-document-maker:panel';
export const PANEL_MIN_WIDTH = 240;

/** Шире 70% окна панель закрыла бы canvas. */
export function clampPanelWidth(width: number): number {
  const max = Math.max(PANEL_MIN_WIDTH, Math.round(window.innerWidth * 0.7));

  return Math.round(Math.min(max, Math.max(PANEL_MIN_WIDTH, width)));
}

function readPanelPref(): { visible: boolean; width: number | null } {
  try {
    const pref = JSON.parse(localStorage.getItem(PANEL_PREF_KEY) || '{}');

    return {
      visible: pref.visible !== false,
      width: typeof pref.width === 'number' && Number.isFinite(pref.width) ? pref.width : null
    };
  } catch {
    return { visible: true, width: null };
  }
}

function writePanelPref({ propertiesVisible, panelWidth }: { propertiesVisible: boolean; panelWidth: number | null }) {
  try {
    localStorage.setItem(PANEL_PREF_KEY, JSON.stringify({ visible: propertiesVisible, width: panelWidth }));
  } catch {
    // приватный режим или переполнение — настройка просто не запомнится
  }
}

export const useUiStore = create<UiState>()((set, get) => ({
  activeLayer: 'prototype',
  mode: 'edit',
  selection: null,
  screenGroup: [],
  tool: 'select',
  propertiesVisible: readPanelPref().visible,
  panelWidth: readPanelPref().width,
  status: null,
  dialog: null,
  focusScreen: null,
  picking: false,
  problemsVisible: false,
  clipboard: null,
  viewXml: null,
  viewScreenId: null,
  viewCall: null,

  setLayer(activeLayer) {
    set({ activeLayer });
  },

  setMode(mode) {
    set({ mode });
  },

  select(selection) {
    set({ selection, screenGroup: [] });
  },

  selectScreens(screenIds) {
    const ids = [ ...new Set(screenIds) ];

    set(ids.length > 1
      ? { selection: null, screenGroup: ids }
      : { selection: ids.length ? { type: 'screen', screenId: ids[0] } : null, screenGroup: [] });
  },

  setTool(tool) {
    set({ tool });
  },

  toggleProperties() {
    set(state => ({ propertiesVisible: !state.propertiesVisible }));
    writePanelPref(get());
  },

  setPanelWidth(width) {
    set({ panelWidth: width === null ? null : clampPanelWidth(width) });
    writePanelPref(get());
  },

  openDialog(dialog) {
    set({ dialog });
  },

  showStatus(message, type = 'info', timeout = 4000) {
    clearTimeout(statusTimer);
    set({ status: { message, type } });

    if (timeout) {
      statusTimer = setTimeout(() => set({ status: null }), timeout);
    }
  },

  setPicking(picking) {
    set({ picking });
  },

  toggleProblems(visible) {
    set(state => ({ problemsVisible: visible ?? !state.problemsVisible }));
  },

  setClipboard(clipboard) {
    set({ clipboard });
  },

  openScreen(screenId, hotspotId) {
    // уход со схемы отменяет «Выбрать на схеме»: иначе следующий клик по узлу привяжет его к старому вызову
    bpmnBridge.stopPicking();

    if (get().mode === 'view') {
      // в просмотре экран открывает единый проход: он же переключит слой
      viewerBridge.walkToScreen(screenId);
      return;
    }

    set(state => ({
      activeLayer: 'prototype',
      tool: 'select',
      screenGroup: [],
      selection: hotspotId ? { type: 'hotspot', screenId, hotspotId } : { type: 'screen', screenId },
      focusScreen: { screenId, nonce: (state.focusScreen?.nonce ?? 0) + 1 }
    }));
  },

  openBpmnElement(elementId) {
    bpmnBridge.stopPicking();

    if (get().mode === 'view') {
      if (!viewerBridge.hasElement(elementId)) {
        get().showStatus(`Узел ${ elementId } не найден на схеме`, 'warning');
        return false;
      }

      // токен прохода встаёт на узел и сам показывает слой схемы; дальше — «Шаг →» на панели прохода
      viewerBridge.walkTo(elementId);

      return true;
    }

    if (!bpmnBridge.hasElement(elementId)) {
      get().showStatus(`Узел ${ elementId } не найден на схеме`, 'warning');
      return false;
    }

    set({ activeLayer: 'bpmn' });

    // слой показывается в следующем кадре: сначала canvas.resized(), затем фокус
    requestAnimationFrame(() => bpmnBridge.focusElement(elementId));

    return true;
  },

  startView(xml, screenId) {
    set({
      mode: 'view',
      tool: 'select',
      picking: false,
      problemsVisible: false,
      viewXml: xml,
      viewScreenId: screenId,
      viewCall: null
    });
  },

  exitView() {
    set({ mode: 'edit', viewXml: null, viewScreenId: null, viewCall: null });
  },

  viewOpenCall(call, screenId) {
    set({ viewCall: { call, screenId } });

    if (call.bpmnElementId) {
      get().openBpmnElement(call.bpmnElementId);
    }
  },

  closeViewCall() {
    set({ viewCall: null });
  }
}));
