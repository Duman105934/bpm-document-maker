import { ViewportPortal, useStore } from '@xyflow/react';

import type { Gap, Guide } from './guides';

/** Направляющие и расстояния поверх холста, в координатах холста; толщина и подписи не зависят от масштаба. */
export default function SnapGuides({ guides, gaps }: { guides: Guide[]; gaps: Gap[] }) {
  const zoom = useStore(s => s.transform[2]);

  if (!guides.length && !gaps.length) {
    return null;
  }

  const k = 1 / zoom;

  return (
    <ViewportPortal>
      <svg className="snap-guides" style={ { overflow: 'visible', position: 'absolute', left: 0, top: 0, width: 1, height: 1 } }>
        { guides.map(guide => guide.axis === 'x'
          ? <line key={ `x${ guide.pos }` } x1={ guide.pos } x2={ guide.pos } y1={ guide.from } y2={ guide.to } strokeWidth={ k } />
          : <line key={ `y${ guide.pos }` } x1={ guide.from } x2={ guide.to } y1={ guide.pos } y2={ guide.pos } strokeWidth={ k } />) }

        { gaps.map(gap => {
          const tick = 4 * k;
          const [ x1, y1, x2, y2 ] = gap.axis === 'x'
            ? [ gap.from, gap.at, gap.to, gap.at ]
            : [ gap.at, gap.from, gap.at, gap.to ];

          return (
            <g key={ `${ gap.axis }${ gap.from }` } className="snap-guides__gap" strokeWidth={ k }>
              <line x1={ x1 } y1={ y1 } x2={ x2 } y2={ y2 } />
              { gap.axis === 'x' ? (
                <>
                  <line x1={ x1 } x2={ x1 } y1={ y1 - tick } y2={ y1 + tick } />
                  <line x1={ x2 } x2={ x2 } y1={ y2 - tick } y2={ y2 + tick } />
                </>
              ) : (
                <>
                  <line x1={ x1 - tick } x2={ x1 + tick } y1={ y1 } y2={ y1 } />
                  <line x1={ x2 - tick } x2={ x2 + tick } y1={ y2 } y2={ y2 } />
                </>
              ) }
            </g>
          );
        }) }
      </svg>

      { gaps.map(gap => (
        <span
          key={ `label${ gap.axis }${ gap.from }` }
          className="snap-guides__label"
          style={ {
            left: gap.axis === 'x' ? (gap.from + gap.to) / 2 : gap.at,
            top: gap.axis === 'x' ? gap.at : (gap.from + gap.to) / 2,
            transform: `translate(-50%, -50%) scale(${ k })`
          } }
        >{ Math.round(gap.to - gap.from) }</span>
      )) }
    </ViewportPortal>
  );
}
