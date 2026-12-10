import { describe, expect, it } from 'vitest';

import { callMethod, callOwnDescription, callRoute, callTitle, pruneCallDuplicates, type ApiNodeData } from '../src/model/callView';
import { createApiCall, validateProject } from '../src/model/project';
import type { Project } from '../src/model/types';

const graph = {
  nodes: new Map([
    [ 'Api_1', { name: 'Отправить OTP', method: 'POST', description: 'Отправляет код' } ],
    [ 'Event_1', { name: 'Код отправлен' } ]
  ])
};

describe('показ вызова', () => {

  it('название — из узла; без узла — своё название или метод и URL', () => {
    expect(callTitle(createApiCall({ name: 'старое', bpmnElementId: 'Api_1' }), graph)).toBe('Отправить OTP');
    expect(callTitle(createApiCall({ name: 'старое' }), graph)).toBe('старое');
    expect(callTitle(createApiCall({ method: 'GET', gatewayUrl: '/api/v1/otp' }), graph)).toBe('GET /api/v1/otp');
    expect(callTitle(createApiCall(), graph)).toBe('');
  });

  it('пустой метод берётся из узла, свой метод важнее', () => {
    expect(callMethod(createApiCall({ bpmnElementId: 'Api_1' }), graph)).toBe('POST');
    expect(callMethod(createApiCall({ method: 'GET', bpmnElementId: 'Api_1' }), graph)).toBe('GET');
    expect(callRoute(createApiCall({ gatewayUrl: '/x', bpmnElementId: 'Event_1' }), graph)).toBe('/x');
  });

  it('своё описание показывается, только если отличается от узла', () => {
    expect(callOwnDescription(createApiCall({ description: ' Отправляет  код ', bpmnElementId: 'Api_1' }), graph)).toBe('');
    expect(callOwnDescription(createApiCall({ description: 'Другое', bpmnElementId: 'Api_1' }), graph)).toBe('Другое');
  });

  it('старые файлы: метод читается как был, пустой метод сохраняется', () => {
    const project = validateProject({
      formatVersion: 1, appVersion: '0', meta: {}, startScreenId: null,
      screens: [ {
        id: 's', name: '', code: '', description: '', position: { x: 0, y: 0 }, displayWidth: 100,
        asset: { path: 'screens/s.png', mime: 'image/png', width: 1, height: 1 }, hotspots: [],
        onOpenCalls: [ { id: 'a', method: 'GET' }, { id: 'b', method: '' }, { id: 'c', method: 'XXX' } ]
      } ]
    }).project;

    expect(project.screens[0].onOpenCalls.map(c => c.method)).toEqual([ 'GET', '', 'POST' ]);
  });
});

describe('pruneCallDuplicates', () => {

  const node: ApiNodeData = {
    name: 'Отправить OTP', description: 'Отправляет код', method: 'POST',
    controller: 'otp-service', endpoint: '/internal/otp/send',
    requestJson: '{"phone":"+70000000000"}', responseJson: ''
  };

  function project(...calls: ReturnType<typeof createApiCall>[]): Project {
    return {
      formatVersion: 1, appVersion: '0', startScreenId: null,
      meta: { name: '', code: '', description: '', author: '', version: '', date: '' },
      screens: [ {
        id: 's', name: '', code: '', description: '', position: { x: 0, y: 0 }, displayWidth: 100,
        asset: { path: 'screens/s.png', mime: 'image/png', width: 1, height: 1 },
        hotspots: [ { id: 'h', name: '', rect: { x: 0, y: 0, w: 1, h: 1 }, action: { type: 'gateway', call: calls[0] } } ],
        onOpenCalls: calls.slice(1)
      } ]
    };
  }

  it('очищает совпадающее с узлом, оставляет расходящееся', () => {
    const same = createApiCall({
      name: 'Отправить OTP', description: 'Отправляет код', method: 'POST', gatewayUrl: '/api/v1/otp/send',
      service: 'otp-service', serviceUrl: '/internal/otp/send',
      requestJson: '{\n  "phone": "+70000000000"\n}', responseJson: '{}', bpmnElementId: 'Api_1'
    });
    const differs = createApiCall({ service: 'other-service', responseJson: '{"ok":true}', bpmnElementId: 'Api_1' });
    const noNode = createApiCall({ name: 'Свой', service: 'otp-service' });
    const p = project(same, differs, noNode);

    expect(pruneCallDuplicates(p, id => id === 'Api_1' ? node : null)).toBe(1);

    const [ a ] = [ p.screens[0].hotspots[0].action ].map(action => action?.type === 'gateway' ? action.call : null);

    expect(a).toMatchObject({
      name: '', description: '', method: '', gatewayUrl: '/api/v1/otp/send',
      service: '', serviceUrl: '', requestJson: '', responseJson: ''
    });
    expect(p.screens[0].onOpenCalls[0]).toMatchObject({ service: 'other-service', responseJson: '{"ok":true}' });
    expect(p.screens[0].onOpenCalls[1]).toMatchObject({ name: 'Свой', service: 'otp-service' });
  });
});
