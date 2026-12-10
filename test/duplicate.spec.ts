import { describe, expect, it } from 'vitest';

import { DUPLICATE_OFFSET, callData, cloneApiCall, cloneHotspot, createApiCall } from '../src/model/project';
import type { Hotspot } from '../src/model/types';

describe('копирование вызовов и зон', () => {
  const call = createApiCall({ name: 'Отправить OTP', gatewayUrl: '/api/otp', requestJson: '{}', bpmnElementId: 'Task_1' });

  it('callData — все поля, кроме id', () => {
    const data = callData(call);

    expect(data).not.toHaveProperty('id');
    expect(data).toMatchObject({ name: 'Отправить OTP', gatewayUrl: '/api/otp', bpmnElementId: 'Task_1' });
  });

  it('cloneApiCall — новый id, те же данные', () => {
    const copy = cloneApiCall(call);

    expect(copy.id).not.toBe(call.id);
    expect(callData(copy)).toEqual(callData(call));
  });

  it('cloneHotspot — новые id зоны и вызова, сдвиг только по запросу и в пределах картинки', () => {
    const hotspot: Hotspot = { id: 'hs_1', name: 'Кнопка', rect: { x: 0.1, y: 0.97, w: 0.5, h: 0.03 }, action: { type: 'gateway', call } };

    const same = cloneHotspot(hotspot, { offset: true });

    expect(same.id).not.toBe(hotspot.id);
    expect(same.action?.type === 'gateway' && same.action.call.id).not.toBe(call.id);
    expect(same.rect.x).toBeCloseTo(0.1 + DUPLICATE_OFFSET);
    // нижний край уже у границы — копия не выходит за картинку
    expect(same.rect.y + same.rect.h).toBeLessThanOrEqual(1);

    expect(cloneHotspot(hotspot).rect).toEqual(hotspot.rect);
  });

  it('копия не делит объект вызова с оригиналом', () => {
    const hotspot: Hotspot = { id: 'hs_1', name: '', rect: { x: 0, y: 0, w: 0.1, h: 0.1 }, action: { type: 'gateway', call } };
    const copy = cloneHotspot(hotspot);

    expect(copy.action).not.toBe(hotspot.action);
  });
});
