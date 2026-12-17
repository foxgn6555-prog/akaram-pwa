import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
const dir = '/tmp/epgdata';
const pgs = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'pw', port: 54329, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] });
await pgs.initialise(); await pgs.start();
await pgs.createDatabase('akram');  // UTF8 كالإنتاج (Supabase) — SQL_ASCII يُفسد translate/regex العربية
const c = new pg.Client({ host: '127.0.0.1', port: 54329, user: 'postgres', password: 'pw', database: 'akram' });
await c.connect();
const run = async (label, sql) => { try { await c.query(sql); } catch (e) { console.error('FAIL', label, e.message, e.detail ? '['+e.detail+']' : '', (e.where||'').split('\n').slice(0,3).join(' / '), e.position ? 'pos '+e.position : ''); process.exitCode = 1; await c.end(); await pgs.stop(); process.exit(1); } };
await run('roles', `do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if; end $$;`);
await run('appschema', 'create schema if not exists app; create extension if not exists pgcrypto;');
await run('mock', fs.readFileSync('tests/db/supabase-mock.sql', 'utf8'));
// 00291: حارس التكرار معطّل افتراضياً في الاختبارات (تستدعي الدوال نفسها بالمعاملات نفسها تباعاً) — اختبارات الحارس تفعّله صراحةً
await run('dedup-off', "select set_config('app.dedup_window_seconds', '0', false)");
// 00380: MIGRATIONS_DIR=gps-warehouse/supabase/migrations لاختبار مستودع GPS (المشروع الثاني)
const migDir = process.env.MIGRATIONS_DIR || 'supabase/migrations';
const files = fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort();
for (const f of files) await run(f, fs.readFileSync(migDir + '/' + f, 'utf8'));
console.log('migrations ok:', files.length);
// أوامر psql الوصفية ليست SQL؛ تُحذف عند التشغيل عبر pg.
const stripMeta = (sql) => sql.split('\n').filter((l) => !/^\\(set|echo|timing)\b/.test(l)).join('\n');
// تضمين ملفات psql النسبية يحافظ على دلالات \\ir عند استخدام مشغل pg المضمّن.
const inlineIncludes = (sql, sourcePath, stack = [path.resolve(sourcePath)]) =>
  sql.split('\n').map((line) => {
    const match = line.match(/^\s*\\ir\s+(.+?)\s*$/);
    if (!match) return line;
    const includeName = match[1].trim().replace(/^(['\"])(.*)\1$/, '$2');
    const includePath = path.resolve(path.dirname(path.resolve(sourcePath)), includeName);
    if (stack.includes(includePath)) throw new Error(`cyclic \\ir include: ${[...stack, includePath].join(' -> ')}`);
    const included = stripMeta(fs.readFileSync(includePath, 'utf8'));
    return inlineIncludes(included, includePath, [...stack, includePath]);
  }).join('\n');
// تبعية صريحة: سطر `-- depends: tests/db/x-test.sql` في رأس الاختبار يُشغَّل قبله (مرة واحدة)
const done = new Set();
const runTest = async (t) => {
  if (done.has(t)) return; done.add(t);
  const source = stripMeta(fs.readFileSync(t, 'utf8'));
  for (const m of source.matchAll(/^-- depends: (\S+)/gm)) await runTest(m[1]);
  const sql = inlineIncludes(source, t);
  await run(t, sql); console.log('test ok:', t);
};
for (const t of process.argv.slice(2)) await runTest(t);
await c.end(); await pgs.stop();
