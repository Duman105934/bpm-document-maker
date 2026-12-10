import { SelectEntry, TextFieldEntry } from '@bpmn-io/properties-panel';
import { useState } from '@bpmn-io/properties-panel/preact/hooks';

import { useService } from 'bpmn-js-properties-panel';

/** Значение пункта «свой вариант» — последней строки списка. */
const CUSTOM = '__custom__';

/**
 * Выпадающий список готовых значений атрибута moddle-элемента (тип, расположение параметра).
 * Последняя строка — «свой…»: под списком появляется поле, куда вводится любое значение.
 * Значение не из списка (например, из старой схемы) тоже показывается в этом поле.
 */
export default function PresetSelectEntry(props) {
  const { element, id, moddleElement, attr, label, hint, presets } = props;

  const commandStack = useService('commandStack');
  const debounce = useService('debounceInput');

  const value = moddleElement.get(attr) || '';
  const inList = presets.includes(value);

  // пользователь выбрал «свой…», но ещё ничего не ввёл — поле ввода не должно пропасть
  const [ customChosen, setCustomChosen ] = useState(false);
  const custom = customChosen || (!!value && !inList);

  const write = next => commandStack.execute('element.updateModdleProperties', {
    element,
    moddleElement,
    properties: { [attr]: next || undefined }
  });

  const select = SelectEntry({
    element: moddleElement,
    id,
    label,
    description: custom ? undefined : hint,
    getValue: () => (custom ? CUSTOM : value),
    setValue: next => {
      if (next === CUSTOM) {
        setCustomChosen(true);

        // значение из списка не переносим в «свой»: поле начинается пустым
        if (inList) {
          write('');
        }

        return;
      }

      setCustomChosen(false);
      write(next);
    },
    getOptions: () => [
      { value: '', label: '—' },
      ...presets.map(preset => ({ value: preset, label: preset })),
      { value: CUSTOM, label: 'свой…' }
    ]
  });

  if (!custom) {
    return select;
  }

  return [
    select,
    TextFieldEntry({
      element: moddleElement,
      id: `${ id }-custom`,
      label: `${ label }: свой`,
      description: hint,
      getValue: () => value,
      setValue: next => write(next),
      debounce
    })
  ];
}
