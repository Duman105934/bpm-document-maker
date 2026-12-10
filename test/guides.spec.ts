import { describe, expect, it } from 'vitest';

import { neighbourGaps, snapBox } from '../src/prototype/guides';

const box = (x: number, y: number, w = 100, h = 200) => ({ x, y, w, h });

describe('направляющие экранов', () => {
  it('край прилипает к краю соседа в пределах порога и рисуется линия', () => {
    const result = snapBox(box(203, 4), [ box(0, 0) ], 6);

    // верх 4 → 0, левый край 203 ни к чему не близок
    expect(result.y).toBe(0);
    expect(result.x).toBe(203);
    expect(result.guides).toContainEqual({ axis: 'y', pos: 0, from: 0, to: 303 });
  });

  it('центр прилипает к центру', () => {
    const result = snapBox(box(300, 52, 100, 100), [ box(0, 0, 100, 200) ], 6);

    expect(result.y).toBe(50);
    expect(result.guides.some(g => g.axis === 'y' && g.pos === 100)).toBe(true);
  });

  it('дальше порога — без прилипания и без линий', () => {
    const result = snapBox(box(300, 20), [ box(0, 0) ], 6);

    expect(result).toMatchObject({ x: 300, y: 20, guides: [] });
  });

  it('расстояние — до ближайшего соседа в том же ряду', () => {
    const gaps = neighbourGaps(box(300, 0), [ box(0, 0), box(150, 50), box(500, 1000) ]);

    expect(gaps).toEqual([ { axis: 'x', from: 250, to: 300, at: 125 } ]);
  });
});
