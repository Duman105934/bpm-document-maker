import { describe, expect, it } from 'vitest';
import { BpmnModdle } from 'bpmn-moddle';

import smDescriptor from '../src/modeler/sm/moddle/sm.json';
import { buildBpmnGraph } from '../src/bpmn/graph';
import { startWalk, stepWalk, walkOptions, type WalkContext } from '../src/bpmn/walk';
import { buildFlowOrder } from '../src/model/flow';
import { createApiCall, createProject } from '../src/model/project';
import { findProblems } from '../src/model/refs';
import { screen } from './fixtures';

/** Развилка «код верный?»: да → Task_Ok, нет → End_Error с экраном ошибки. */
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:sm="${ smDescriptor.uri }" id="Defs">
  <bpmn:process id="P">
    <bpmn:startEvent id="Start" />
    <bpmn:exclusiveGateway id="Gw" name="Код верный?" />
    <bpmn:task id="Task_Ok" name="Выдать кредит" />
    <bpmn:endEvent id="End_Error" name="Ошибка" />
    <bpmn:sequenceFlow id="F0" sourceRef="Start" targetRef="Gw" />
    <bpmn:sequenceFlow id="F_ok" name="да" sourceRef="Gw" targetRef="Task_Ok" />
    <bpmn:sequenceFlow id="F_err" name="нет" sm:screen="scr_error" sourceRef="Gw" targetRef="End_Error" />
  </bpmn:process>
</bpmn:definitions>`;

async function graph() {
  const { rootElement } = await new BpmnModdle({ sm: smDescriptor }).fromXML(XML);

  return buildBpmnGraph(rootElement);
}

describe('ветка развилки ведёт на альтернативный экран', () => {
  it('граф читает sm:screen у стрелки', async () => {
    const g = await graph();

    expect(g.flows.get('F_err')?.screenId).toBe('scr_error');
    expect(g.flows.get('F_ok')?.screenId).toBeUndefined();
  });

  it('проход: по ветке «нет» узел показывает экран ветки, по «да» — нет', async () => {
    const ctx: WalkContext = { graph: await graph(), screens: [ screen('scr_error') ] };
    const atGw = { steps: [ { pos: { type: 'node' as const, id: 'Gw' }, flowId: null } ] };

    const viaError = stepWalk(ctx, atGw, 'F_err');

    expect(walkOptions(ctx, viaError)).toMatchObject([ { kind: 'screen', targetId: 'scr_error' } ]);

    const shown = stepWalk(ctx, viaError, 'screen:scr_error');

    expect(shown.steps.at(-1)).toMatchObject({ pos: { type: 'screen', id: 'scr_error' }, fromNode: 'End_Error' });

    const viaOk = stepWalk(ctx, atGw, 'F_ok');

    expect(walkOptions(ctx, viaOk).some(option => option.kind === 'screen')).toBe(false);
    expect(startWalk({ type: 'node', id: 'Gw' }).steps).toHaveLength(1);
  });

  it('порядок флоу: экран ветки — сразу после развилки, до узлов ветки', async () => {
    const g = await graph();
    const project = createProject();

    const main = screen('scr_main');

    main.onOpenCalls = [ createApiCall({ bpmnElementId: 'Start' }) ];
    project.screens = [ main, screen('scr_error') ];
    project.startScreenId = 'scr_main';

    const order = buildFlowOrder(project, g).map(item => `${ item.type }:${ item.id }`);

    expect(order.slice(0, 2)).toEqual([ 'screen:scr_main', 'node:Start' ]);
    expect(order.indexOf('screen:scr_error')).toBeGreaterThan(order.indexOf('node:Gw'));
    expect(order.indexOf('screen:scr_error')).toBeLessThan(order.indexOf('node:End_Error'));
  });

  it('проблемы: экран ветки удалён', async () => {
    const problems = findProblems(createProject(), await graph());

    expect(problems).toContainEqual(expect.objectContaining({
      level: 'error',
      target: { type: 'bpmn', elementId: 'F_err' }
    }));
  });
});
