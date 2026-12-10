#!/usr/bin/env node
/**
 * Проверка, что в git не попадают рабочие (корпоративные) данные.
 *
 *   node scripts/check-leaks.mjs          — файлы в индексе (перед коммитом)
 *   node scripts/check-leaks.mjs --all    — все отслеживаемые файлы (ревью, CI)
 *
 * Ищет:
 * - рабочие файлы: проекты .fmg, схемы .bpmn, скриншоты и выгрузки вне разрешённых папок;
 * - в тексте: e-mail, телефоны, внутренние IP, токены и ключи;
 * - слова из локального файла .leak-words (в git не попадает): по одному на строку —
 *   название компании и продуктов, домены, имена сервисов, коды процессов. Строка /…/ — регулярное выражение.
 *
 * Найдено — код выхода 1 и список «файл:строка». Ложное срабатывание в строке —
 * добавьте в неё комментарий leak-check:ignore.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const ALL = process.argv.includes('--all');

/** Рабочие файлы и где они всё же разрешены (пример схемы, шрифты, фикстуры тестов). */
const WORK_FILE = /\.(fmg|bpmn|png|jpe?g|webp|gif|pdf|svg|xlsx?|docx?)$/i;
const WORK_FILE_ALLOWED = /^(src\/resources\/|src\/assets\/|test\/fixtures\/)/;

/** Не текст или сторонний текст — содержимое не проверяем. */
const SKIP_CONTENT = /(^|\/)(package-lock\.json|LICENSE|NOTICE|THIRD-PARTY-NOTICES\.md|OFL\.txt)$|\.(ttf|woff2?|png|jpe?g|gif|webp|ico)$/i;

const PATTERNS = [
  { name: 'e-mail', re: /[\w.+-]+@[\w-]+\.[\w.-]+/g, allow: /noreply@|@anthropic\.com|@example\.(com|org)/i },
  // заглушки из одних нулей (+7 000 000 00 00) — не телефон
  { name: 'телефон', re: /(?:\+7|\b8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}\b/g, allow: /^(?:\+7|8)[\s()-]*[0\s()-]+$/ },
  { name: 'внутренний IP', re: /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})\b/g },
  { name: 'токен', re: /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}|\bBearer\s+[\w.-]{20,}/g },
  { name: 'ключ', re: /\b(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/gi }
];

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function loadWords() {
  if (!existsSync('.leak-words')) {
    return [];
  }

  return readFileSync('.leak-words', 'utf8')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .map(line => {
      const regex = /^\/(.+)\/([a-z]*)$/.exec(line);

      return { name: `слово из .leak-words «${ line }»`, re: regex ? new RegExp(regex[1], regex[2].includes('g') ? regex[2] : regex[2] + 'g') : new RegExp(escape(line), 'gi') };
    });
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Файлы для проверки: в индексе (добавленные и изменённые) или все отслеживаемые. */
function files() {
  const out = ALL ? git('ls-files', '-z') : git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z');

  return out.split('\0').filter(Boolean);
}

/** Строки для проверки: в индексе — только добавленные строки, иначе весь файл. */
function lines(file) {
  if (ALL) {
    return readFileSync(file, 'utf8').split(/\r?\n/).map((text, i) => ({ no: i + 1, text }));
  }

  const diff = git('diff', '--cached', '-U0', '--no-color', '--', file);
  const result = [];
  let no = 0;

  diff.split('\n').forEach(line => {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);

    if (hunk) {
      no = Number(hunk[1]);
    } else if (line.startsWith('+') && !line.startsWith('+++')) {
      result.push({ no: no++, text: line.slice(1) });
    }
  });

  return result;
}

const patterns = [ ...PATTERNS, ...loadWords() ];
const findings = [];

files().forEach(file => {
  if (WORK_FILE.test(file) && !WORK_FILE_ALLOWED.test(file)) {
    findings.push(`${ file }: рабочий файл (проект, схема, скриншот или выгрузка) — в git не кладём`);
    return;
  }

  if (SKIP_CONTENT.test(file) || !existsSync(file)) {
    return;
  }

  lines(file).forEach(({ no, text }) => {
    if (text.includes('leak-check:ignore')) {
      return;
    }

    patterns.forEach(({ name, re, allow }) => {
      for (const match of text.matchAll(re)) {
        if (!allow || !allow.test(match[0])) {
          findings.push(`${ file }:${ no }: ${ name }: ${ match[0].slice(0, 60) }`);
        }
      }
    });
  });
});

if (!existsSync('.leak-words')) {
  console.warn('check-leaks: нет файла .leak-words — проверяются только общие шаблоны. Создайте его со словами вашей компании.');
}

if (findings.length) {
  console.error(`check-leaks: похоже на рабочие данные (${ findings.length }):\n  ${ findings.join('\n  ') }`);
  console.error('Уберите их, замените на вымышленные или пометьте строку комментарием leak-check:ignore.');
  process.exit(1);
}

console.log(`check-leaks: OK (${ ALL ? 'все отслеживаемые файлы' : 'файлы в индексе' })`);
