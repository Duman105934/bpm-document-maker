/**
 * Как показывать вызов через gateway: данные, которые описаны в узле схемы,
 * на вызове не дублируются, а берутся из узла.
 */

import type { ApiCall, Project } from './types';

/** Нужные здесь поля узла графа схемы (bpmn/graph.ts). */
export interface CallNode {
  name: string;
  description?: string;
  method?: string;
}

export interface CallNodes {
  nodes: { get(id: string): CallNode | undefined };
}

function nodeOf(call: ApiCall, graph?: CallNodes): CallNode | undefined {
  return call.bpmnElementId ? graph?.nodes.get(call.bpmnElementId) : undefined;
}

/** Метод вызова: свой, иначе метод узла API. */
export function callMethod(call: ApiCall, graph?: CallNodes): string {
  return call.method || nodeOf(call, graph)?.method || '';
}

/** «GET /api/…» или ''. */
export function callRoute(call: ApiCall, graph?: CallNodes): string {
  return [ callMethod(call, graph), call.gatewayUrl ].filter(Boolean).join(' ');
}

/**
 * Название вызова: название узла схемы; без узла — своё название из старых файлов,
 * иначе метод и URL. '' — показать нечего.
 */
export function callTitle(call: ApiCall, graph?: CallNodes): string {
  return nodeOf(call, graph)?.name || call.name || callRoute(call, graph);
}

/**
 * Своё описание вызова, если оно добавляет что-то к описанию узла.
 * Совпадающее с узлом (или пустое) — '': описание показывает узел.
 */
export function callOwnDescription(call: ApiCall, graph?: CallNodes): string {
  const own = call.description.trim();

  if (!own) {
    return '';
  }

  return same(own, nodeOf(call, graph)?.description || '') ? '' : own;
}

/** Поля узла, с которыми сравниваются старые поля вызова; у не-API роутинг и JSON пустые. */
export interface ApiNodeData {
  name: string;
  description: string;
  method: string;
  controller: string;
  endpoint: string;
  requestJson: string;
  responseJson: string;
}

/**
 * Очистить на вызовах поля, которые повторяют узел схемы: название, описание, метод,
 * сервис, внутренний URL и JSON. Расходящиеся значения не трогаются — их сверяет пользователь.
 * Пустой JSON вида {} или [] тоже считается пустым.
 * @param apiNode данные узла или null, если узла нет
 * @returns число изменённых вызовов
 */
export function pruneCallDuplicates(project: Project, apiNode: (id: string) => ApiNodeData | null): number {
  let changed = 0;

  // без forEachApiCall из refs.ts: refs.ts сам берёт отсюда callTitle
  const calls = project.screens.flatMap(screen => [
    ...screen.hotspots.flatMap(hotspot => hotspot.action?.type === 'gateway' ? [ hotspot.action.call ] : []),
    ...screen.onOpenCalls
  ]);

  calls.forEach(call => {
    const node = call.bpmnElementId ? apiNode(call.bpmnElementId) : null;

    if (!node) {
      return;
    }

    let touched = false;
    const clear = <K extends 'name' | 'description' | 'service' | 'serviceUrl'>(key: K, nodeValue: string) => {
      if (call[key] && same(call[key], nodeValue)) {
        call[key] = '';
        touched = true;
      }
    };

    clear('name', node.name);
    clear('description', node.description);
    clear('service', node.controller);
    clear('serviceUrl', node.endpoint);

    if (call.method && call.method === node.method) {
      call.method = '';
      touched = true;
    }

    ([ [ 'requestJson', node.requestJson ], [ 'responseJson', node.responseJson ] ] as const).forEach(([ key, nodeValue ]) => {
      if (call[key] && (isEmptyJson(call[key]) || sameJson(call[key], nodeValue))) {
        call[key] = '';
        touched = true;
      }
    });

    if (touched) {
      changed++;
    }
  });

  return changed;
}

function same(a: string, b: string): boolean {
  return a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isEmptyJson(text: string): boolean {
  if (!text.trim()) {
    return true;
  }

  const value = parse(text);

  return (Array.isArray(value) && !value.length) ||
    (!!value && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length);
}

/** Одинаковый JSON без учёта форматирования; некорректный сравнивается как текст. */
function sameJson(a: string, b: string): boolean {
  const x = parse(a);
  const y = parse(b);

  if (x === undefined || y === undefined) {
    return same(a, b);
  }

  return JSON.stringify(x) === JSON.stringify(y);
}
