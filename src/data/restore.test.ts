import { zonedToInstant } from '@/domain/time';
import { buildExport } from './export';
import { DEFAULT_PREFS, loadPrefs, savePrefs } from './prefs';
import { parseBackup, previewRestore, restoreBackup } from './restore';
import { SCHEMA_VERSION } from './schema';
import { makeEnv, type Env } from './testkit';
import { seedDemo } from './demo';

const TZ = 'Europe/Paris';
const TODAY = '2026-11-19';
const NOW = zonedToInstant(TODAY, '12:00', TZ).ms;
const opts = { today: TODAY, settings: true };

/** A phone in real use: plans, workouts, meals, sleep, settings, and a coach log. */
async function usedPhone() {
  const env = await makeEnv();
  await seedDemo(env, TODAY, TZ);
  await savePrefs(env.store, { onboarded: true, weightUnit: 'lb', targets: { ...DEFAULT_PREFS.targets, waterMl: 2400 }, coachConsent: { at: NOW, provider: 'anthropic' } });
  await env.coach.propose('insight', null, { name: 'propose_set_targets', input: { water_ml: 2600, sleep_min: null, kcal: null, protein_g: null, reason: 'r' } }, { today: TODAY, tz: TZ, now: NOW });
  return env;
}
const file = async (env: Env) => JSON.stringify(await buildExport(env.db, NOW), null, 2);
const code = async (p: () => unknown) => { try { await p(); } catch (e) { return (e as { code?: string }).code; } return 'no error'; };

describe('restore from backup', () => {
  test('a new phone ends up with exactly what was exported, and records still work', async () => {
    const old = await usedPhone();
    const fresh = await makeEnv();
    const bundle = parseBackup(await file(old));
    const preview = await previewRestore(fresh.store, bundle, TODAY);
    expect(preview.kept).toBe(0);
    expect(preview.added.sessions).toBeGreaterThan(3);
    expect((await buildExport(fresh.db, NOW)).tables.sessions).toEqual([]); // looking changes nothing
    expect(await restoreBackup(fresh.store, bundle, opts)).toEqual(preview);

    const [a, b] = [await buildExport(old.db, NOW), await buildExport(fresh.db, NOW)];
    for (const t of Object.keys(a.tables).filter((x) => x !== 'prefs')) expect({ t, rows: b.tables[t] }).toEqual({ t, rows: a.tables[t] });
    expect(await loadPrefs(fresh.store)).toEqual({ ...(await loadPrefs(old.store)), coachConsent: null });
    expect(await fresh.training.historySets()).toEqual(await old.training.historySets());
    expect((await fresh.training.listPrograms()).filter((p) => p.active)).toHaveLength(1);
  });

  test('restoring twice adds nothing, and entries edited since the backup are kept', async () => {
    const env = await usedPhone();
    const bundle = parseBackup(await file(env));
    await savePrefs(env.store, { weightUnit: 'kg' });
    const [w] = await env.db.all<{ id: string }>('SELECT id FROM water_logs LIMIT 1');
    await env.store.patch('water_logs', w.id, { amount_ml: 999 });
    const r = await restoreBackup(env.store, bundle, { today: TODAY, settings: false });
    expect(r.total).toBe(0);
    expect((await env.store.get<{ amount_ml: number }>('water_logs', w.id))?.amount_ml).toBe(999);
    expect((await loadPrefs(env.store)).weightUnit).toBe('kg');
  });

  test('a deleted entry comes back on a local-only phone but stays deleted in an account', async () => {
    for (const sync of [false, true]) {
      const env = await makeEnv({ sync });
      const id = await env.recovery.addWater(500, TODAY, NOW, TZ);
      const bundle = parseBackup(await file(env));
      await env.recovery.removeWater(id);
      const r = await restoreBackup(env.store, bundle, opts);
      expect(r.total).toBe(sync ? 0 : 1);
      expect(await env.recovery.listWater(TODAY)).toHaveLength(sync ? 0 : 1);
    }
  });

  test('in an account, restored entries are queued for upload', async () => {
    const old = await makeEnv();
    const id = await old.recovery.addWater(500, TODAY, NOW, TZ);
    const env = await makeEnv({ sync: true });
    await restoreBackup(env.store, parseBackup(await file(old)), opts);
    expect(await env.db.all(`SELECT tbl, row_id, kind, base_rev FROM outbox WHERE tbl = 'water_logs'`)).toEqual([{ tbl: 'water_logs', row_id: id, kind: 'upsert', base_rev: 0 }]);
  });

  test('the plan and the workout in progress on this phone stay in charge', async () => {
    const old = await usedPhone();
    await old.training.startSession({}, NOW, TZ);
    const bundle = parseBackup(await file(old));
    const env = await makeEnv();
    const mine = await env.training.createFromTemplate('tpl_fb2');
    await env.training.activateProgram(mine, [1, 3, 5], TODAY);
    const running = await env.training.startSession({}, NOW, TZ);
    const before = await env.training.listScheduled(TODAY, '2027-01-31');
    expect(before.length).toBeGreaterThan(5);
    await restoreBackup(env.store, bundle, opts);
    expect((await env.training.listPrograms()).filter((p) => p.active).map((p) => p.id)).toEqual([mine]);
    expect((await env.training.listScheduled(TODAY, '2027-01-31')).filter((s) => s.status === 'planned')).toEqual(before.filter((s) => s.status === 'planned'));
    expect(await env.db.all(`SELECT id FROM sessions WHERE status = 'active'`)).toEqual([{ id: running }]);
  });

  test('files that are not a readable backup are refused, and a damaged one changes nothing', async () => {
    const env = await makeEnv();
    const good = JSON.parse(await file(await usedPhone()));
    expect(await code(() => parseBackup('hello'))).toBe('backup_invalid');
    expect(await code(() => parseBackup('{"format":"other"}'))).toBe('backup_invalid');
    expect(await code(() => parseBackup(JSON.stringify({ ...good, schemaVersion: SCHEMA_VERSION + 1 })))).toBe('backup_newer');
    expect(await code(() => parseBackup(JSON.stringify({ ...good, tables: { water_logs: [{ id: 'x', amount_ml: { a: 1 } }] } })))).toBe('backup_damaged');
    // Readable, but one row lacks a required column: everything before it is rolled back.
    const broken = { ...good, tables: { ...good.tables, checkins: [{ id: 'c1' }] } };
    expect(await code(() => restoreBackup(env.store, parseBackup(JSON.stringify(broken)), opts))).toBe('backup_damaged');
    expect(await env.db.all('SELECT id FROM sessions')).toEqual([]);
    expect(await loadPrefs(env.store)).toEqual(DEFAULT_PREFS);
  });

  test('settings with an unknown name or the wrong shape are ignored', async () => {
    const env = await makeEnv();
    const b = await buildExport(env.db, NOW);
    b.tables.prefs = [{ id: 'trackers', value: '"oops"' }, { id: 'mealSlots', value: '{}' }, { id: 'nope', value: '1' }, { id: 'weightUnit', value: '"lb"' }];
    await restoreBackup(env.store, parseBackup(JSON.stringify(b)), opts);
    expect(await loadPrefs(env.store)).toEqual({ ...DEFAULT_PREFS, weightUnit: 'lb' });
  });
});
