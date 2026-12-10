import { useMemo } from 'react';

import { bpmnBridge } from '../bpmn/bpmnBridge';
import { describeNode } from '../bpmn/graph';
import { useBpmnGraph } from '../bpmn/useBpmnGraph';
import { formatJson, getJsonError } from '../modeler/sm/util.js';
import { HTTP_METHODS, type ApiCall, type HttpMethod } from '../model/types';
import { callRoute, callTitle, type CallNodes } from '../model/callView';
import { callData } from '../model/project';
import { forEachApiCall } from '../model/refs';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { fillCallFrom, pickCallNode, updateCall, type CallRef } from './actions';
import CallNodeData from './CallNodeData';
import { CommitInput, Field } from './fields';

/** Узлы, к которым имеет смысл привязать вызов: не объекты данных. */
const DATA_TYPES = new Set([ 'bpmn:DataObjectReference', 'bpmn:DataStoreReference' ]);

/** Форма вызова backend через API Gateway. */
export default function ApiCallForm({ call, callRef }: { call: ApiCall; callRef: CallRef }) {
  const graph = useBpmnGraph();
  const picking = useUiStore(s => s.picking);
  const set = (patch: Partial<ApiCall>) => updateCall(callRef, patch);

  const nodeOptions = useMemo(() => Array.from(graph.nodes.values())
    .filter(node => !DATA_TYPES.has(node.type))
    .map(node => ({ id: node.id, label: describeNode(node) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru')), [ graph ]);

  const nodeId = call.bpmnElementId || '';
  const nodeMissing = !!nodeId && !graph.nodes.has(nodeId);
  const nodeMethod = nodeId ? graph.nodes.get(nodeId)?.method : undefined;

  return (
    <div className="api-call-form">
      <CopyFromCall call={ call } callRef={ callRef } />

      <div className="api-call-row">
        <Field label="Метод">
          <select value={ call.method } onChange={ event => set({ method: event.target.value as HttpMethod | '' }) }>
            <option value="">{ nodeMethod ? `как в узле (${ nodeMethod })` : '—' }</option>
            { HTTP_METHODS.map(method => <option key={ method } value={ method }>{ method }</option>) }
          </select>
        </Field>

        <Field label="Внешний URL (gateway)">
          <CommitInput value={ call.gatewayUrl } placeholder="/api/v1/otp/send" onCommit={ gatewayUrl => set({ gatewayUrl }) } />
        </Field>
      </div>

      <Field
        label="Узел BPMN"
        hint={ nodeMissing ? '⚠ Узел не найден на схеме' : 'С какого узла схемы начинается обработка' }
      >
        <select
          className={ nodeMissing ? 'invalid' : undefined }
          value={ nodeId }
          onChange={ event => set({ bpmnElementId: event.target.value || undefined }) }
        >
          <option value="">—</option>
          { nodeMissing && <option value={ nodeId }>(нет на схеме) { nodeId }</option> }
          { nodeOptions.map(option => <option key={ option.id } value={ option.id }>{ option.label }</option>) }
        </select>
      </Field>

      <div className="inspector-actions">
        <button type="button" disabled={ picking } onClick={ () => pickCallNode(callRef) }>Выбрать на схеме</button>
        <button
          type="button"
          disabled={ !nodeId || nodeMissing }
          onClick={ () => useUiStore.getState().openBpmnElement(nodeId) }
        >Перейти к узлу</button>
      </div>

      { nodeId && !nodeMissing && (
        <div className="form-field inspector-field">
          <span>Данные узла</span>
          <CallNodeData
            nodeId={ nodeId }
            empty="У узла нет параметров и JSON. Заполните их на схеме: «Перейти к узлу»"
          />
        </div>
      ) }

      <LegacyCallData call={ call } callRef={ callRef } nodeId={ nodeMissing ? '' : nodeId } />
    </div>
  );
}

/** На вызове из старого проекта заполнены поля, которые теперь живут в узле схемы. */
function hasLegacyData(call: ApiCall, hasNode: boolean): boolean {
  // без узла название и описание вызова — единственные, это не повтор
  return !!((hasNode && (call.name || call.description.trim())) || call.service || call.serviceUrl ||
    call.requestJson.trim() || call.responseJson.trim());
}

/**
 * Название, описание, роутинг и JSON, заполненные на экране в старых версиях. Новые вызовы их
 * не заполняют — данные берутся из узла схемы. Совпадающие с узлом поля очищаются при открытии
 * проекта; здесь видны только оставшиеся: их можно перенести в узел API, поправить или очистить.
 */
function LegacyCallData({ call, callRef, nodeId }: { call: ApiCall; callRef: CallRef; nodeId: string }) {
  if (!hasLegacyData(call, !!nodeId)) {
    return null;
  }

  const set = (patch: Partial<ApiCall>) => updateCall(callRef, patch);
  const clear = { name: '', description: '', service: '', serviceUrl: '', requestJson: '', responseJson: '' };
  // название и описание в узел не переносятся: у узла свои
  const clearMoved = { name: '', service: '', serviceUrl: '', requestJson: '', responseJson: '' };

  const moveToNode = () => {
    const ui = useUiStore.getState();
    const result = bpmnBridge.moveCallDataToApiNode(nodeId, call);

    if (!result) {
      ui.showStatus('Перенести можно только в узел вида API — выберите его в «Узел BPMN»', 'warning');

      return;
    }

    if (result.kept.length) {
      // в узле уже другие значения: ничего не теряем, поля экрана остаются для сверки
      const moved = result.moved.length ? `Перенесено: ${ result.moved.join(', ') }. ` : '';

      ui.showStatus(`${ moved }В узле уже другое: ${ result.kept.join(', ') } — сверьте и очистите поля экрана вручную`, 'warning');

      return;
    }

    set(clearMoved);
    ui.showStatus(`Перенесено в узел: ${ result.moved.join(', ') }`, 'success');
  };

  return (
    <fieldset className="legacy-call-data">
      <legend>Дублирует узел BPMN — перенесите или очистите</legend>
      <p className="inspector-field-hint">
        Название, описание, сервис, URL и JSON описываются один раз — в узле на схеме, экран показывает их оттуда.
        Здесь остались значения, которые отличаются от узла.
      </p>

      { nodeId && call.name && (
        <Field label="Название" hint="Вместо него показывается название узла">
          <CommitInput value={ call.name } onCommit={ name => set({ name }) } />
        </Field>
      ) }

      { nodeId && call.description.trim() && (
        <Field label="Описание">
          <CommitInput multiline value={ call.description } onCommit={ description => set({ description }) } />
        </Field>
      ) }

      { call.service && (
        <Field label="Сервис">
          <CommitInput value={ call.service } onCommit={ service => set({ service }) } />
        </Field>
      ) }

      { call.serviceUrl && (
        <Field label="Внутренний URL сервиса">
          <CommitInput value={ call.serviceUrl } onCommit={ serviceUrl => set({ serviceUrl }) } />
        </Field>
      ) }

      { call.requestJson.trim() && (
        <JsonField label="JSON запроса" value={ call.requestJson } onCommit={ requestJson => set({ requestJson }) } />
      ) }
      { call.responseJson.trim() && (
        <JsonField label="JSON ответа" value={ call.responseJson } onCommit={ responseJson => set({ responseJson }) } />
      ) }

      <div className="inspector-actions">
        { (call.service || call.serviceUrl || call.requestJson.trim() || call.responseJson.trim()) && (
          <button type="button" disabled={ !nodeId } onClick={ moveToNode }>Перенести в узел</button>
        ) }
        <button type="button" onClick={ () => set(clear) }>Очистить</button>
      </div>
    </fieldset>
  );
}

/** Подпись источника в списке «Заполнить из вызова»: экраны, название, метод и URL. */
function sourceLabel(screens: string[], call: ApiCall, graph: CallNodes): string {
  const title = callTitle(call, graph);
  const route = callRoute(call, graph);

  return `${ screensLabel(screens) } · ${ title || 'без названия' }${ route && route !== title ? ` — ${ route }` : '' }`;
}

/** «Вход, Профиль (2)»: экраны по порядку, у повторов — число вызовов. */
function screensLabel(screens: string[]): string {
  const counts = new Map<string, number>();

  screens.forEach(name => counts.set(name || 'Без названия', (counts.get(name || 'Без названия') ?? 0) + 1));

  return Array.from(counts, ([ name, count ]) => (count > 1 ? `${ name } (${ count })` : name)).join(', ');
}

/**
 * Ключ содержимого вызова: одинаковый у вызовов, копирование из которых даёт один результат.
 * Ключи сортируются (порядок полей у объектов разный), пустые поля не учитываются (нет поля = '').
 */
function callDataKey(call: ApiCall): string {
  return JSON.stringify(Object.entries(callData(call))
    .filter(([ , value ]) => value !== undefined && value !== '')
    .sort(([ a ], [ b ]) => a.localeCompare(b)));
}

/** Вызов уже есть на другом экране — скопировать его данные сюда одним действием (Ctrl/⌘+Z отменит). */
function CopyFromCall({ call, callRef }: { call: ApiCall; callRef: CallRef }) {
  const project = useProjectStore(s => s.project);
  const graph = useBpmnGraph();

  const sources = useMemo(() => {
    // вызовы с одинаковыми данными — одна строка: копирование из любого даёт одно и то же
    const groups = new Map<string, { call: ApiCall; screens: string[] }>();
    const ownKey = callDataKey(call);

    if (project) {
      forEachApiCall(project, (other, screen) => {
        // пустые вызовы копировать нечего
        if (other.id === call.id || !(other.gatewayUrl || other.serviceUrl || other.bpmnElementId || other.requestJson)) {
          return;
        }

        const key = callDataKey(other);

        // данные уже такие же, как у этого вызова, — копировать нечего
        if (key === ownKey) {
          return;
        }

        const group = groups.get(key);

        if (group) {
          group.screens.push(screen.name);
        } else {
          groups.set(key, { call: other, screens: [ screen.name ] });
        }
      });
    }

    return Array.from(groups.values(), group => ({ call: group.call, label: sourceLabel(group.screens, group.call, graph) }));
  }, [ project, call, graph ]);

  if (!sources.length) {
    return null;
  }

  return (
    <Field label="Заполнить из вызова" hint="Скопирует метод, URL и узел BPMN (и поля, которые дублируют узел, если они есть)">
      <select
        value=""
        onChange={ event => {
          const source = sources.find(item => item.call.id === event.target.value);

          if (source) {
            fillCallFrom(callRef, source.call);
          }
        } }
      >
        <option value="">— выберите вызов —</option>
        { sources.map(item => <option key={ item.call.id } value={ item.call.id }>{ item.label }</option>) }
      </select>
    </Field>
  );
}

function JsonField({ label, value, onCommit }: { label: string; value: string; onCommit(value: string): void }) {
  return (
    <div className="form-field inspector-field">
      <span>{ label }</span>
      <CommitInput multiline monospace rows={ 4 } value={ value } placeholder="{ }" onCommit={ onCommit }>
        { (draft, commit) => {
          const error = getJsonError(draft);

          return (
            <div className="json-field-footer">
              <span className={ `inspector-field-hint ${ error ? 'inspector-field-hint--error' : '' }` }>
                { error ? `JSON некорректен: ${ error }` : '' }
              </span>
              <button
                type="button"
                className="field-inline-button"
                disabled={ !draft.trim() || !!error }
                onClick={ () => commit(formatJson(draft)) }
              >Форматировать</button>
            </div>
          );
        } }
      </CommitInput>
    </div>
  );
}
