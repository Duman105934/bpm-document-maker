/**
 * Направляющие при перетаскивании экрана, как в Figma: края и центры
 * экрана прилипают к краям и центрам других экранов, совпадения показываются
 * красными линиями, до ближайших соседей — расстояние в px холста.
 * Без DOM: координаты холста (flow), а не экрана.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Линия совпадения: вертикальная (axis x, на x = pos) или горизонтальная (axis y, на y = pos). */
export interface Guide {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

/** Расстояние до соседа: отрезок вдоль axis от from до to, на поперечной координате at. */
export interface Gap {
  axis: 'x' | 'y';
  from: number;
  to: number;
  at: number;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: Guide[];
  gaps: Gap[];
}

/** Совпадение после прилипания — с точностью до доли пикселя. */
const EPS = 0.5;

/** Линии бокса по оси: начало, центр, конец. */
function lines(box: Box, axis: 'x' | 'y'): number[] {
  const start = axis === 'x' ? box.x : box.y;
  const size = axis === 'x' ? box.w : box.h;

  return [ start, start + size / 2, start + size ];
}

/** Ближайший сдвиг по оси, при котором линия moving совпадёт с линией другого бокса; 0 — нечего ловить. */
function snapDelta(moving: Box, others: Box[], axis: 'x' | 'y', threshold: number): number {
  let best = 0;
  let bestDist = threshold + EPS;

  const own = lines(moving, axis);

  others.forEach(other => {
    lines(other, axis).forEach(target => {
      own.forEach(line => {
        const delta = target - line;
        const dist = Math.abs(delta);

        if (dist < bestDist) {
          best = delta;
          bestDist = dist;
        }
      });
    });
  });

  return bestDist <= threshold ? best : 0;
}

/** Отрезки [a1, a2] и [b1, b2] пересекаются: общий интервал или null. */
function overlap(a1: number, a2: number, b1: number, b2: number): [ number, number ] | null {
  const from = Math.max(a1, b1);
  const to = Math.min(a2, b2);

  return to > from ? [ from, to ] : null;
}

/** Линии совпадения бокса с другими (после прилипания). */
export function alignGuides(box: Box, others: Box[]): Guide[] {
  const guides: Guide[] = [];

  ([ 'x', 'y' ] as const).forEach(axis => {
    const cross = axis === 'x' ? 'y' : 'x';
    const own = lines(box, axis);
    const byPos = new Map<number, Guide>();

    others.forEach(other => {
      const theirs = lines(other, axis);

      own.forEach(line => {
        if (!theirs.some(target => Math.abs(target - line) < EPS)) {
          return;
        }

        const pos = Math.round(line * 2) / 2;
        const ends = [ box[cross], box[cross] + (cross === 'x' ? box.w : box.h), other[cross], other[cross] + (cross === 'x' ? other.w : other.h) ];
        const from = Math.min(...ends);
        const to = Math.max(...ends);
        const known = byPos.get(pos);

        // одна линия через все экраны на этой координате
        byPos.set(pos, known
          ? { ...known, from: Math.min(known.from, from), to: Math.max(known.to, to) }
          : { axis, pos, from, to });
      });
    });

    guides.push(...byPos.values());
  });

  return guides;
}

/**
 * Расстояния до ближайших соседей слева, справа, сверху и снизу —
 * только до тех, кто перекрывается с боксом по поперечной оси (стоят в одном ряду или столбце).
 */
export function neighbourGaps(box: Box, others: Box[]): Gap[] {
  const gaps: Gap[] = [];

  const nearest = (axis: 'x' | 'y', side: 'before' | 'after') => {
    let best: Gap | null = null;

    others.forEach(other => {
      const shared = axis === 'x'
        ? overlap(box.y, box.y + box.h, other.y, other.y + other.h)
        : overlap(box.x, box.x + box.w, other.x, other.x + other.w);

      if (!shared) {
        return;
      }

      const boxStart = axis === 'x' ? box.x : box.y;
      const boxEnd = boxStart + (axis === 'x' ? box.w : box.h);
      const otherStart = axis === 'x' ? other.x : other.y;
      const otherEnd = otherStart + (axis === 'x' ? other.w : other.h);

      const [ from, to ] = side === 'before' ? [ otherEnd, boxStart ] : [ boxEnd, otherStart ];

      if (to - from <= 0) {
        return;
      }

      if (!best || to - from < best.to - best.from) {
        best = { axis, from, to, at: (shared[0] + shared[1]) / 2 };
      }
    });

    if (best) {
      gaps.push(best);
    }
  };

  nearest('x', 'before');
  nearest('x', 'after');
  nearest('y', 'before');
  nearest('y', 'after');

  return gaps;
}

/**
 * Прилипание перетаскиваемого бокса к другим: позиция после прилипания,
 * линии совпадения и расстояния до соседей. threshold — в px холста.
 */
export function snapBox(moving: Box, others: Box[], threshold: number): SnapResult {
  const x = moving.x + snapDelta(moving, others, 'x', threshold);
  const y = moving.y + snapDelta(moving, others, 'y', threshold);
  const box = { ...moving, x, y };

  return { x, y, guides: alignGuides(box, others), gaps: neighbourGaps(box, others) };
}
