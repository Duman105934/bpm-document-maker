/**
 * Стороны стрелки перехода: откуда она выходит из зоны и куда входит в экран.
 * Сторона выбирается по взаимному положению экранов, как в Figma:
 * экран ниже — стрелка из нижнего края зоны в верх экрана, правее — из правого края в левый и т. д.
 */

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Route {
  sx: number;
  sy: number;
  sourceSide: Side;
  tx: number;
  ty: number;
  targetSide: Side;
}

/** Отступ точки входа от угла экрана, px. */
const EDGE_MARGIN = 24;

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/**
 * Сторона экрана from, к которой обращён экран to.
 * Зазор по оси — расстояние между экранами (отрицательный — перекрываются).
 */
export function facingSide(from: Box, to: Box): Side {
  const gapRight = to.x - (from.x + from.w);
  const gapLeft = from.x - (to.x + to.w);
  const gapBottom = to.y - (from.y + from.h);
  const gapTop = from.y - (to.y + to.h);

  const horizontal = Math.max(gapRight, gapLeft);
  const vertical = Math.max(gapBottom, gapTop);

  // экраны перекрываются по обеим осям — по направлению центров
  if (horizontal < 0 && vertical < 0) {
    const dx = (to.x + to.w / 2) - (from.x + from.w / 2);
    const dy = (to.y + to.h / 2) - (from.y + from.h / 2);

    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? 'right' : 'left';
    }

    return dy >= 0 ? 'bottom' : 'top';
  }

  if (horizontal >= vertical) {
    return gapRight >= gapLeft ? 'right' : 'left';
  }

  return gapBottom >= gapTop ? 'bottom' : 'top';
}

function clamp(value: number, min: number, max: number) {
  return min > max ? (min + max) / 2 : Math.min(max, Math.max(min, value));
}

/** Точка в середине стороны прямоугольника. */
function sidePoint(box: Box, side: Side) {
  switch (side) {
  case 'top': return { x: box.x + box.w / 2, y: box.y };
  case 'bottom': return { x: box.x + box.w / 2, y: box.y + box.h };
  case 'left': return { x: box.x, y: box.y + box.h / 2 };
  case 'right': return { x: box.x + box.w, y: box.y + box.h / 2 };
  }
}

/**
 * Маршрут стрелки от зоны (в координатах холста) экрана from к экрану to.
 * Точка входа стоит напротив зоны, если зона над экраном (или сбоку от него), — стрелка выходит прямой.
 */
export function routeLink(zone: Box, from: Box, to: Box): Route {
  const sourceSide = facingSide(from, to);
  const targetSide = OPPOSITE[sourceSide];
  const source = sidePoint(zone, sourceSide);
  let tx: number;
  let ty: number;

  if (targetSide === 'top' || targetSide === 'bottom') {
    tx = clamp(source.x, to.x + EDGE_MARGIN, to.x + to.w - EDGE_MARGIN);
    ty = targetSide === 'top' ? to.y : to.y + to.h;
  } else {
    tx = targetSide === 'left' ? to.x : to.x + to.w;
    ty = clamp(source.y, to.y + EDGE_MARGIN, to.y + to.h - EDGE_MARGIN);
  }

  return { sx: source.x, sy: source.y, sourceSide, tx, ty, targetSide };
}
