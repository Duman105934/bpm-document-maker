/**
 * URI расширения sm в заголовке схемы.
 *
 * Схемы, сохранённые с прежним URI, должны открываться как текущие: иначе moddle
 * не узнаёт атрибуты sm:* и виды элементов пропадают. Перед импортом URI
 * в объявлении xmlns:sm заменяется на актуальный из sm.json.
 *
 * Прежние виды (LEGACY_KINDS) заменяются на текущие, чтобы при сохранении
 * в схему попал актуальный sm:kind.
 */

import smDescriptor from '../modeler/sm/moddle/sm.json';
import { LEGACY_KINDS } from '../modeler/sm/kinds.js';

const SM_XMLNS = /(\bxmlns:sm\s*=\s*)(["'])[^"']*\2/;

export function normalizeSmNamespace(xml: string): string {
  return xml.replace(SM_XMLNS, (_match, attr: string, quote: string) => `${ attr }${ quote }${ smDescriptor.uri }${ quote }`);
}

const SM_KIND = /(\bsm:kind\s*=\s*)(["'])([^"']*)\2/g;

export function normalizeSmKinds(xml: string): string {
  const legacy = LEGACY_KINDS as Record<string, string>;

  return xml.replace(SM_KIND, (match, attr: string, quote: string, kind: string) =>
    Object.hasOwn(legacy, kind) ? `${ attr }${ quote }${ legacy[kind] }${ quote }` : match);
}
