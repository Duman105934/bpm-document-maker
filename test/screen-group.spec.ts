import { beforeEach, describe, expect, it } from 'vitest';

import { moveScreens } from '../src/prototype/actions';
import { createProject } from '../src/model/project';
import { useProjectStore } from '../src/store/projectStore';
import { useUiStore } from '../src/store/uiStore';
import { screen } from './fixtures';

describe('группа экранов', () => {

  beforeEach(() => {
    const project = createProject({ name: 'P' });

    project.screens.push(screen('a'), screen('b'), screen('c'));
    useProjectStore.getState().loadProject(project, { fileName: null });
    useUiStore.getState().select(null);
  });

  it('selectScreens: два и больше — группа без одиночного выбора, один — обычный выбор', () => {
    const ui = useUiStore.getState();

    ui.selectScreens([ 'a', 'b', 'a' ]);
    expect(useUiStore.getState()).toMatchObject({ selection: null, screenGroup: [ 'a', 'b' ] });

    ui.selectScreens([ 'c' ]);
    expect(useUiStore.getState()).toMatchObject({ selection: { type: 'screen', screenId: 'c' }, screenGroup: [] });
  });

  it('select снимает группу', () => {
    useUiStore.getState().selectScreens([ 'a', 'b' ]);
    useUiStore.getState().select({ type: 'screen', screenId: 'c' });

    expect(useUiStore.getState().screenGroup).toEqual([]);
  });

  it('moveScreens сдвигает несколько экранов одним изменением', () => {
    const before = useProjectStore.getState().project;

    moveScreens([ { id: 'a', position: { x: 10.4, y: 20 } }, { id: 'b', position: { x: 500, y: 0.6 } } ]);

    const screens = useProjectStore.getState().project!.screens;

    expect(screens[0].position).toEqual({ x: 10, y: 20 });
    expect(screens[1].position).toEqual({ x: 500, y: 1 });
    expect(useProjectStore.getState().project).not.toBe(before);
  });
});
