import { memo } from 'react';
import {
  BaseEdge,
  Position,
  getBezierPath,
  useInternalNode,
  type Edge,
  type EdgeProps
} from '@xyflow/react';

import type { Rect } from '../model/types';
import { routeLink, type Box, type Side } from './routing';

export type NavigateEdgeData = {
  screenId: string;
  hotspotId: string;
  /** зона в долях картинки */
  rect: Rect;
  /** высота картинки экрана, px (над ней — заголовок узла) */
  bodyHeight: number;
};

export type NavigateFlowEdge = Edge<NavigateEdgeData, 'navigate'>;

const POSITION: Record<Side, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left
};

/**
 * Стрелка перехода: выходит из той стороны зоны, к которой обращён экран назначения,
 * и входит в ближнюю к зоне сторону этого экрана (см. routing.ts).
 */
function NavigateEdge(props: EdgeProps<NavigateFlowEdge>) {
  const { source, target, data, sourceX, sourceY, targetX, targetY, markerEnd, style, interactionWidth } = props;
  const from = useInternalNode(source);
  const to = useInternalNode(target);

  let path: string;

  const fromBox = from && boxOf(from);
  const toBox = to && boxOf(to);

  if (data && fromBox && toBox) {
    const bodyTop = fromBox.y + fromBox.h - data.bodyHeight;
    const zone: Box = {
      x: fromBox.x + data.rect.x * fromBox.w,
      y: bodyTop + data.rect.y * data.bodyHeight,
      w: data.rect.w * fromBox.w,
      h: data.rect.h * data.bodyHeight
    };
    const route = routeLink(zone, fromBox, toBox);

    [ path ] = getBezierPath({
      sourceX: route.sx,
      sourceY: route.sy,
      sourcePosition: POSITION[route.sourceSide],
      targetX: route.tx,
      targetY: route.ty,
      targetPosition: POSITION[route.targetSide]
    });
  } else {
    // узлы ещё не измерены — как стрелка по умолчанию
    [ path ] = getBezierPath({ sourceX, sourceY, targetX, targetY });
  }

  return <BaseEdge path={ path } markerEnd={ markerEnd } style={ style } interactionWidth={ interactionWidth } />;
}

function boxOf(node: NonNullable<ReturnType<typeof useInternalNode>>): Box | null {
  const w = node.measured.width;
  const h = node.measured.height;
  const { x, y } = node.internals.positionAbsolute;

  return w && h ? { x, y, w, h } : null;
}

export default memo(NavigateEdge);
