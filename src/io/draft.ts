/**
 * Черновик в IndexedDB: последнее состояние проекта переживает перезагрузку вкладки.
 * У каждой вкладки свой черновик (сессия), поэтому в двух вкладках можно держать разные проекты.
 *
 *   draft:<sid>:project       — { project, bpmnXml, fileName, dirty, savedAt }
 *   draft:<sid>:asset:<path>  — Blob картинки (пишется один раз при появлении)
 *
 * id сессии хранится в sessionStorage вкладки: перезагрузка оставляет его, новая вкладка получает свой.
 * Живая вкладка держит Web Lock своей сессии. Отсюда:
 *   - копия вкладки (тот же sessionStorage, но замок занят) получает новую сессию с копией черновика;
 *   - новая вкладка подхватывает самый свежий черновик, который не держит ни одна вкладка
 *     (вкладку закрыли — её работа не теряется), иначе начинает с пустого.
 */

import { createStore, del, get, keys, set, delMany, type UseStore } from 'idb-keyval';

import { getAssetPaths } from '../model/project';
import type { Project } from '../model/types';

const SESSION_STORAGE_KEY = 'bpm-document-maker:draft-session';
const LOCK_PREFIX = 'bpm-document-maker:draft:';

/** Черновики до появления сессий. */
const LEGACY_PROJECT_KEY = 'draft:project';
const LEGACY_ASSET_PREFIX = 'draft:asset:';

/** Сколько чужих (не открытых ни в одной вкладке) черновиков хранить. */
const KEEP_FREE_SESSIONS = 5;
const FREE_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface Draft {
  project: Project;
  bpmnXml: string;
  fileName: string | null;
  dirty: boolean;
  savedAt: string;
}

let store: UseStore | null = null;

function db(): UseStore {
  if (!store) {
    store = createStore('bpm-document-maker', 'drafts');
  }

  return store;
}

const projectKey = (sid: string) => `draft:${ sid }:project`;
const assetPrefix = (sid: string) => `draft:${ sid }:asset:`;

/** id сессии из ключа черновика проекта; null — не ключ проекта. */
function sessionOfKey(key: string): string | null {
  const match = /^draft:(.+):project$/.exec(key);

  return match ? match[1] : null;
}

function newSessionId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// хранилища вкладки (в тестах и без разрешений их может не быть) ////////////////////

function readSessionStorage(): string | null {
  try {
    return globalThis.sessionStorage?.getItem(SESSION_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeSessionStorage(sid: string) {
  try {
    globalThis.sessionStorage?.setItem(SESSION_STORAGE_KEY, sid);
  } catch {
    // без sessionStorage перезагрузка вкладки подхватит свободный черновик — тот же самый
  }
}

function locks(): LockManager | null {
  return (globalThis.navigator as Navigator | undefined)?.locks ?? null;
}

async function heldSessions(): Promise<Set<string>> {
  const manager = locks();

  if (!manager) {
    return new Set();
  }

  const state = await manager.query();

  return new Set((state.held ?? [])
    .map(lock => lock.name ?? '')
    .filter(name => name.startsWith(LOCK_PREFIX))
    .map(name => name.slice(LOCK_PREFIX.length)));
}

/** Занять замок сессии до закрытия вкладки. @returns false — его держит другая вкладка */
function holdSession(sid: string): Promise<boolean> {
  const manager = locks();

  if (!manager) {
    return Promise.resolve(true);
  }

  return new Promise(resolve => {
    manager.request(LOCK_PREFIX + sid, { ifAvailable: true }, lock => {
      resolve(!!lock);

      // замок отпускается только вместе с вкладкой
      return lock ? new Promise<void>(() => {}) : undefined;
    }).catch(() => resolve(true));
  });
}

// сессия ////////////////////

let sessionPromise: Promise<string> | null = null;

/** id черновика этой вкладки; первый вызов выбирает сессию (см. описание модуля). */
export function draftSession(): Promise<string> {
  if (!sessionPromise) {
    sessionPromise = startSession().catch(error => {
      console.warn('Сессия черновика', error);

      return newSessionId();
    });
  }

  return sessionPromise;
}

/** Для тестов: следующий вызов выберет сессию заново. */
export function resetDraftSession() {
  sessionPromise = null;
  writtenAssets.clear();
}

async function startSession(): Promise<string> {
  await migrateLegacy();

  const held = await heldSessions();
  const stored = readSessionStorage();
  let sid: string | null = null;

  if (stored && !held.has(stored) && await holdSession(stored)) {
    // перезагрузка вкладки
    sid = stored;
  } else if (stored) {
    // копия вкладки: тот же проект, но дальше — свой черновик
    sid = newSessionId();
    await copySession(stored, sid);
    await holdSession(sid);
  } else {
    // новая вкладка — самый свежий черновик, который никто не держит
    for (const candidate of await freeSessions(held)) {
      if (await holdSession(candidate.sid)) {
        sid = candidate.sid;
        break;
      }
    }

    if (!sid) {
      sid = newSessionId();
      await holdSession(sid);
    }
  }

  writeSessionStorage(sid);
  await pruneFreeSessions(sid);

  return sid;
}

/** Черновики, которые не держит ни одна вкладка, — от свежих к старым. */
async function freeSessions(held: Set<string>): Promise<Array<{ sid: string; savedAt: number }>> {
  const all = (await keys(db())).map(String);
  const result: Array<{ sid: string; savedAt: number }> = [];

  for (const key of all) {
    const sid = sessionOfKey(key);

    if (sid && !held.has(sid)) {
      const draft = await get<Draft>(key, db());

      result.push({ sid, savedAt: Date.parse(draft?.savedAt ?? '') || 0 });
    }
  }

  return result.sort((a, b) => b.savedAt - a.savedAt);
}

async function pruneFreeSessions(own: string) {
  const held = await heldSessions();

  held.add(own);

  const now = Date.now();
  const stale = (await freeSessions(held))
    .filter((session, index) => index >= KEEP_FREE_SESSIONS || now - session.savedAt > FREE_SESSION_TTL_MS);

  for (const session of stale) {
    await deleteSession(session.sid);
  }
}

async function sessionKeys(sid: string): Promise<string[]> {
  const prefix = assetPrefix(sid);

  return (await keys(db())).map(String).filter(key => key === projectKey(sid) || key.startsWith(prefix));
}

async function deleteSession(sid: string) {
  const all = await sessionKeys(sid);

  if (all.length) {
    await delMany(all, db());
  }
}

async function copySession(from: string, to: string) {
  for (const key of await sessionKeys(from)) {
    const value = await get(key, db());

    if (value !== undefined) {
      await set(key.replace(`draft:${ from }:`, `draft:${ to }:`), value, db());
    }
  }
}

/** Черновик без сессии (до этой версии) становится свободной сессией. */
async function migrateLegacy() {
  const all = (await keys(db())).map(String);
  const legacy = all.filter(key => key === LEGACY_PROJECT_KEY || key.startsWith(LEGACY_ASSET_PREFIX));

  if (!legacy.length) {
    return;
  }

  if (all.includes(LEGACY_PROJECT_KEY)) {
    const sid = 'legacy' + newSessionId();

    for (const key of legacy) {
      const value = await get(key, db());
      const target = key === LEGACY_PROJECT_KEY
        ? projectKey(sid)
        : assetPrefix(sid) + key.slice(LEGACY_ASSET_PREFIX.length);

      await set(target, value, db());
    }
  }

  await delMany(legacy, db());
}

// черновик вкладки ////////////////////

/**
 * Пути картинок, уже записанных в черновик в этой сессии. Только подсказка:
 * ключи могли удалить, поэтому перед записью наличие сверяется с базой.
 */
const writtenAssets = new Set<string>();

export async function saveDraft(draft: Omit<Draft, 'savedAt'>, assets: Map<string, Blob>): Promise<void> {
  const sid = await draftSession();
  const prefix = assetPrefix(sid);
  const needed = new Set(getAssetPaths(draft.project));
  const present = new Set(await sessionKeys(sid));

  for (const path of needed) {
    if (writtenAssets.has(path) && present.has(prefix + path)) {
      continue;
    }

    const blob = assets.get(path);

    if (blob) {
      await set(prefix + path, blob, db());
      writtenAssets.add(path);
    }
  }

  await set(projectKey(sid), { ...draft, savedAt: new Date().toISOString() }, db());

  // картинки, на которые проект больше не ссылается
  const stale = [ ...present ]
    .filter(key => key.startsWith(prefix) && !needed.has(key.slice(prefix.length)));

  if (stale.length) {
    await delMany(stale, db());
    stale.forEach(key => writtenAssets.delete(key.slice(prefix.length)));
  }
}

/** Картинку заменили под тем же путём — перезаписать при следующем сохранении. */
export function invalidateDraftAsset(path: string) {
  writtenAssets.delete(path);
}

export async function loadDraft(): Promise<{ draft: Draft; assets: Map<string, Blob> } | null> {
  const sid = await draftSession();
  const draft = await get<Draft>(projectKey(sid), db());

  if (!draft || !draft.project) {
    return null;
  }

  const assets = new Map<string, Blob>();

  for (const path of getAssetPaths(draft.project)) {
    const blob = await get<Blob>(assetPrefix(sid) + path, db());

    if (blob) {
      assets.set(path, blob);
      writtenAssets.add(path);
    }
  }

  return { draft, assets };
}

/** Очистить черновик этой вкладки; черновики других вкладок не трогаются. */
export async function clearDraft(): Promise<void> {
  await deleteSession(await draftSession());
  writtenAssets.clear();
}

export async function deleteDraftProject(): Promise<void> {
  await del(projectKey(await draftSession()), db());
}
