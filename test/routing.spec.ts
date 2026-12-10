import { describe, expect, it } from 'vitest';

import { facingSide, routeLink } from '../src/prototype/routing';

const from = { x: 0, y: 0, w: 300, h: 600 };

describe('facingSide', () => {
  it('экран ниже, по горизонтали перекрываются — снизу', () => {
    expect(facingSide(from, { x: 0, y: 700, w: 300, h: 600 })).toBe('bottom');
  });

  it('экран правее — справа', () => {
    expect(facingSide(from, { x: 400, y: 100, w: 300, h: 600 })).toBe('right');
  });

  it('экран левее и выше: побеждает больший зазор', () => {
    expect(facingSide(from, { x: -900, y: -650, w: 300, h: 600 })).toBe('left');
    expect(facingSide(from, { x: -350, y: -1200, w: 300, h: 600 })).toBe('top');
  });

  it('экраны перекрываются — по направлению центров', () => {
    expect(facingSide(from, { x: 50, y: 400, w: 300, h: 600 })).toBe('bottom');
  });
});

describe('routeLink', () => {
  it('из нижнего края зоны в верх экрана, прямо под зоной', () => {
    const zone = { x: 120, y: 550, w: 60, h: 40 };
    const route = routeLink(zone, from, { x: 0, y: 700, w: 300, h: 600 });

    expect(route).toEqual({ sx: 150, sy: 590, sourceSide: 'bottom', tx: 150, ty: 700, targetSide: 'top' });
  });

  it('точка входа не выходит за угол экрана', () => {
    const zone = { x: 250, y: 300, w: 40, h: 20 };
    const route = routeLink(zone, from, { x: 400, y: 0, w: 300, h: 200 });

    expect(route.sourceSide).toBe('right');
    expect(route.tx).toBe(400);
    expect(route.ty).toBe(176);
  });
});
