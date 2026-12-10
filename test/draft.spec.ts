// @vitest-environment node
// Blob из jsdom не клонируется в IndexedDB — нужен родной Blob Node.

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, delMany, get, keys, set } from 'idb-keyval';

import { clearDraft, draftSession, loadDraft, resetDraftSession, saveDraft } from '../src/io/draft';
import { createProject } from '../src/model/project';
import type { Project } from '../src/model/types';
import { draftChanged } from '../src/app/useDraftAutosave';
import { screen } from './fixtures';

// вкладка в node: sessionStorage и Web Locks; held — замки «живых» вкладок
const storage = new Map<string, string>();
const held = new Set<string>();

Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    clear: () => storage.clear()
  }
});

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    locks: {
      query: async () => ({ held: [ ...held ].map(name => ({ name })) }),
      request: async (name: string, _options: unknown, callback: (lock: unknown) => unknown) => {
        if (held.has(name)) {
          return callback(null);
        }

        held.add(name);
        callback({ name });
      }
    }
  }
});

function projectWithCover(name: string): Project {
  const project = createProject({ name });

  project.meta.coverAsset = { path: 'cover.png', mime: 'image/png', width: 10, height: 10 };
  project.screens.push(screen('s1'));

  return project;
}

async function text(blob: Blob | undefined) {
  return blob ? blob.text() : null;
}

describe('draft', () => {

  beforeEach(async () => {
    resetDraftSession();
    await clearDraft();
  });

  it('после открытия другого проекта с тем же путём картинки хранит новый Blob (A4)', async () => {
    const a = projectWithCover('A');

    await saveDraft({ project: a, bpmnXml: '<a/>', fileName: 'a.fmg', dirty: false }, new Map([
      [ 'cover.png', new Blob([ 'cover A' ]) ],
      [ 'screens/s1.png', new Blob([ 'screen A' ]) ]
    ]));

    // openProjectFile очищает черновик перед загрузкой другого проекта
    await clearDraft();

    const b = projectWithCover('B');

    await saveDraft({ project: b, bpmnXml: '<b/>', fileName: 'b.fmg', dirty: false }, new Map([
      [ 'cover.png', new Blob([ 'cover B' ]) ],
      [ 'screens/s1.png', new Blob([ 'screen B' ]) ]
    ]));

    const loaded = await loadDraft();

    expect(loaded?.draft.project.meta.name).toBe('B');
    expect(await text(loaded?.assets.get('cover.png'))).toBe('cover B');
    expect(await text(loaded?.assets.get('screens/s1.png'))).toBe('screen B');
  });

  it('дописывает картинки, которые удалила другая вкладка (A5)', async () => {
    const project = projectWithCover('X');
    const blobs = new Map([
      [ 'cover.png', new Blob([ 'cover' ]) ],
      [ 'screens/s1.png', new Blob([ 'screen' ]) ]
    ]);

    await saveDraft({ project, bpmnXml: '<x/>', fileName: null, dirty: true }, blobs);

    // другая вкладка: «Новый» — clearDraft в своём модуле, наш writtenAssets об этом не знает
    const db = createStore('bpm-document-maker', 'drafts');
    const sid = await draftSession();
    const assetKeys = (await keys(db)).map(String).filter(key => key.startsWith(`draft:${ sid }:asset:`));

    expect(assetKeys).toHaveLength(2);
    await delMany(assetKeys, db);

    await saveDraft({ project, bpmnXml: '<x/>', fileName: null, dirty: true }, blobs);

    const loaded = await loadDraft();

    expect([ ...(loaded?.assets.keys() ?? []) ].sort()).toEqual([ 'cover.png', 'screens/s1.png' ]);
  });

  it('удаляет картинки, на которые проект больше не ссылается', async () => {
    const project = projectWithCover('X');

    await saveDraft({ project, bpmnXml: '<x/>', fileName: null, dirty: true }, new Map([
      [ 'cover.png', new Blob([ 'cover' ]) ],
      [ 'screens/s1.png', new Blob([ 'screen' ]) ]
    ]));

    const next = structuredClone(project);

    next.meta.coverAsset = null;
    await saveDraft({ project: next, bpmnXml: '<x/>', fileName: null, dirty: true }, new Map());

    const db = createStore('bpm-document-maker', 'drafts');

    const sid = await draftSession();
    const own = (await keys(db)).map(String).filter(key => key.startsWith(`draft:${ sid }:`));

    expect(own.sort()).toEqual([ `draft:${ sid }:asset:screens/s1.png`, `draft:${ sid }:project` ]);
  });
});

describe('черновики вкладок', () => {

  const db = () => createStore('bpm-document-maker', 'drafts');

  beforeEach(async () => {
    await delMany((await keys(db())).map(String), db());
    sessionStorage.clear();
    held.clear();
    resetDraftSession();
  });

  async function save(name: string) {
    await saveDraft({ project: projectWithCover(name), bpmnXml: '<x/>', fileName: `${ name }.fmg`, dirty: false }, new Map([
      [ 'cover.png', new Blob([ name ]) ]
    ]));
  }

  it('после перезагрузки вкладка открывает свой проект, а не последний сохранённый', async () => {
    // вкладка A
    await save('A');
    const a = sessionStorage.getItem('bpm-document-maker:draft-session');

    // вкладка B: свой sessionStorage, сохраняет позже
    sessionStorage.clear();
    resetDraftSession();
    await save('B');
    const b = sessionStorage.getItem('bpm-document-maker:draft-session');

    expect(b).not.toBe(a);

    // перезагрузка вкладки A: её замок отпущен
    held.delete(`bpm-document-maker:draft:${ a }`);
    sessionStorage.setItem('bpm-document-maker:draft-session', a!);
    resetDraftSession();

    const loaded = await loadDraft();

    expect(loaded?.draft.project.meta.name).toBe('A');
    expect(await text(loaded?.assets.get('cover.png'))).toBe('A');
  });

  it('копия вкладки получает свою сессию с тем же проектом', async () => {
    await save('A');
    const a = sessionStorage.getItem('bpm-document-maker:draft-session');

    // тот же sessionStorage, замок A занят
    resetDraftSession();

    const loaded = await loadDraft();

    expect(loaded?.draft.project.meta.name).toBe('A');
    expect(sessionStorage.getItem('bpm-document-maker:draft-session')).not.toBe(a);
  });

  it('новая вкладка подхватывает черновик закрытой вкладки', async () => {
    await save('A');

    // вкладку закрыли
    held.clear();
    sessionStorage.clear();
    resetDraftSession();

    expect((await loadDraft())?.draft.project.meta.name).toBe('A');
  });

  it('очистка черновика не трогает другие вкладки', async () => {
    await save('A');
    const a = sessionStorage.getItem('bpm-document-maker:draft-session')!;

    sessionStorage.setItem('bpm-document-maker:draft-session', 'other');
    resetDraftSession();
    await clearDraft();

    expect(await get(`draft:${ a }:project`, db())).toBeTruthy();
  });

  it('черновик прежней версии переносится в сессию и открывается в новой вкладке', async () => {
    await set('draft:project', { project: projectWithCover('Old'), bpmnXml: '', fileName: null, dirty: true, savedAt: new Date().toISOString() }, db());
    await set('draft:asset:cover.png', new Blob([ 'old' ]), db());

    const loaded = await loadDraft();

    expect(loaded?.draft.project.meta.name).toBe('Old');
    expect(await text(loaded?.assets.get('cover.png'))).toBe('old');
    expect((await keys(db())).map(String).filter(key => key.startsWith('draft:project') || key.startsWith('draft:asset:'))).toEqual([]);
  });
});

describe('draftChanged (A8)', () => {

  const base = { project: null, dirty: true, fileName: null, bpmnRevision: 1 };

  it('реагирует на новую ревизию схемы в уже изменённом проекте', () => {
    expect(draftChanged({ ...base, bpmnRevision: 2 }, base)).toBe(true);
  });

  it('без изменений — нет записи', () => {
    expect(draftChanged({ ...base }, base)).toBe(false);
  });
});
