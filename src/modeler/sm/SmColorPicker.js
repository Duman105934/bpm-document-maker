import { is } from 'bpmn-js/lib/util/ModelUtil';

import { isLabel } from './util.js';

const MENU_ID = 'sm-color-picker';

/**
 * Цвета элементов: заливка светлая, обводка и текст — тёмные того же тона.
 * fill / stroke undefined — стандартные чёрно-белые цвета.
 */
export const COLORS = [
  { id: 'default', label: 'Без цвета', fill: undefined, stroke: undefined },
  { id: 'blue', label: 'Синий', fill: '#BBDEFB', stroke: '#0D4372' },
  { id: 'green', label: 'Зелёный', fill: '#C8E6C9', stroke: '#205022' },
  { id: 'orange', label: 'Оранжевый', fill: '#FFE0B2', stroke: '#6B3C00' },
  { id: 'red', label: 'Красный', fill: '#FFCDD2', stroke: '#831311' },
  { id: 'purple', label: 'Фиолетовый', fill: '#E1BEE7', stroke: '#5B176D' },
  { id: 'gray', label: 'Серый', fill: '#E4E7EC', stroke: '#344054' }
];

const PALETTE_ICON_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="28" height="28">' +
  '<path d="M8 1.5a6.5 6.5 0 1 0 0 13c.9 0 1.4-.6 1.4-1.3 0-.4-.2-.7-.4-1-.2-.3-.4-.6-.4-1 0-.8.6-1.3 1.4-1.3h1.5' +
  'a3 3 0 0 0 3-3C14.5 3.9 11.6 1.5 8 1.5z" fill="none" stroke="#22242a" stroke-width="1.2"/>' +
  '<circle cx="4.6" cy="7.6" r="1.1" fill="#0D4372"/><circle cx="6.4" cy="4.6" r="1.1" fill="#205022"/>' +
  '<circle cx="9.8" cy="4.6" r="1.1" fill="#831311"/><circle cx="11.6" cy="7.4" r="1.1" fill="#6B3C00"/></svg>'
);

/**
 * Выбор цвета элемента: кнопка в context pad открывает меню с цветами.
 * Работает для любых фигур и потоков, в том числе элементов state machine
 * (SmRenderer рисует их иконки цветом обводки). Цвет хранится в DI (bioc / color),
 * его видят режим «Просмотр» и экспорт.
 */
export default class SmColorPicker {

  constructor(contextPad, popupMenu, modeling) {
    this._popupMenu = popupMenu;
    this._modeling = modeling;

    contextPad.registerProvider(this);
    popupMenu.registerProvider(MENU_ID, this);
  }

  getContextPadEntries(element) {
    if (!canColor(element)) {
      return {};
    }

    const popupMenu = this._popupMenu;

    return entries => ({
      ...entries,
      'sm.set-color': {
        group: 'edit',
        className: 'sm-context-pad-entry',
        imageUrl: PALETTE_ICON_URL,
        title: 'Цвет',
        action: {
          click: (event, target) => {
            popupMenu.open(target, MENU_ID, {
              x: event.x,
              y: event.y,
              cursor: { x: event.x, y: event.y }
            }, {
              title: 'Цвет',
              width: 220
            });
          }
        }
      }
    });
  }

  getPopupMenuEntries(target) {
    const modeling = this._modeling;
    const elements = Array.isArray(target) ? target : [ target ];
    const entries = {};

    COLORS.forEach(color => {
      entries[`sm-color-${ color.id }`] = {
        label: color.label,
        imageHtml: swatch(color),
        action: () => modeling.setColor(elements, { fill: color.fill, stroke: color.stroke })
      };
    });

    return entries;
  }
}

SmColorPicker.$inject = [ 'contextPad', 'popupMenu', 'modeling' ];

function canColor(element) {
  if (!element || Array.isArray(element) || isLabel(element)) {
    return false;
  }

  return !is(element, 'bpmn:Process') && !is(element, 'bpmn:Collaboration') && !!element.parent;
}

function swatch(color) {
  const fill = color.fill || '#FFFFFF';
  const stroke = color.stroke || '#22242A';

  return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">` +
    `<rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="${ fill }" stroke="${ stroke }" stroke-width="1.5"/></svg>`;
}
