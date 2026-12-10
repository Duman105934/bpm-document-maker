import { useMemo } from 'react';

import { bpmnBridge } from '../bpmn/bpmnBridge';
import { useBpmnGraph } from '../bpmn/useBpmnGraph';
import { formatJson } from '../modeler/sm/util.js';

/**
 * Входные и выходные параметры, JSON запроса и ответа узла схемы, к которому привязан вызов.
 * Только чтение: источник правды — узел BPMN, на экране их не дублируем.
 */
export default function CallNodeData({ nodeId, empty }: { nodeId: string; empty?: string }) {
  const graph = useBpmnGraph();
  // граф меняется при каждой правке схемы — описание узла пересчитывается вместе с ним
  const doc = useMemo(() => bpmnBridge.getElementDoc(nodeId), [ graph, nodeId ]);

  if (!doc) {
    return null;
  }

  const routing = doc.fields.filter(field => [ 'controller', 'method', 'endpoint' ].includes(field.key));
  const exchange = doc.json.filter(item => item.role);
  const input = doc.parameters.filter(p => p.direction === 'in');
  const output = doc.parameters.filter(p => p.direction === 'out');

  if (!routing.length && !exchange.length && !doc.parameters.length) {
    return empty ? <p className="call-node-data__empty">{ empty }</p> : null;
  }

  return (
    <div className="call-node-data">
      { routing.length > 0 && (
        <dl className="call-node-data__fields">
          { routing.map(field => (
            <div key={ field.key }>
              <dt>{ field.label }</dt>
              <dd><code>{ field.value }</code></dd>
            </div>
          )) }
        </dl>
      ) }

      <ParamTable title="Входные параметры" params={ input } />
      <ParamTable title="Выходные параметры" params={ output } />

      { exchange.map(item => (
        <section key={ item.id }>
          <h4>{ item.name }</h4>
          <pre className="call-node-data__json">{ item.error ? item.body : formatJson(item.body) }</pre>
        </section>
      )) }
    </div>
  );
}

type Param = { name: string; location?: string; type: string; required: boolean; description: string };

function ParamTable({ title, params }: { title: string; params: Param[] }) {
  if (!params.length) {
    return null;
  }

  return (
    <section>
      <h4>{ title }</h4>
      <table className="call-node-data__table">
        <tbody>
          { params.map((p, index) => (
            <tr key={ index }>
              <td><code>{ p.name || '—' }</code>{ p.required ? ' *' : '' }</td>
              <td>{ [ p.location, p.type ].filter(Boolean).join(' · ') }</td>
              <td>{ p.description }</td>
            </tr>
          )) }
        </tbody>
      </table>
    </section>
  );
}
