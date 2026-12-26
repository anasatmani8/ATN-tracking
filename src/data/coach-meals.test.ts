import { addDays, zonedToInstant } from '@/domain/time';
import { savePrefs } from './prefs';
import { makeEnv } from './testkit';

const tz = 'Europe/Paris';
const today = '2026-11-19';
const ctx = { today, tz, now: zonedToInstant(today, '12:00', tz).ms };
const tomorrow = addDays(today, 1);
const item = (meal: string, food_id: string, qty: number, unit = 'g') => ({ meal, food_id, qty, unit });
const day = [item('Breakfast', 'f_oats', 100), item('Lunch', 'f_chicken_breast', 200), item('Lunch', 'f_rice_white', 300), item('Dinner', 'f_salmon', 200)];
const call = (over: object = {}) => ({ name: 'propose_meal_plan', input: { dates: [tomorrow, addDays(today, 2)], items: day, reason: 'Fits your goal.', ...over } });

describe('coach meal plans', () => {
  test('foods are found with ids and units; numbers stay hidden when the user hides them', async () => {
    const env = await makeEnv();
    const find = async () => (await env.coach.runRead('search_foods', { queries: ['oats', 'zzz'] }, ctx)) as { results: { query: string; foods: Record<string, unknown>[] }[] };
    const r = await find();
    expect(r.results[0].foods.find((f) => f.id === 'f_oats')).toMatchObject({ units: expect.arrayContaining(['g']), kcal: expect.any(Number) });
    expect(r.results[1].foods).toEqual([]);
    await savePrefs(env.store, { hideNutritionNumbers: true });
    expect((await find()).results[0].foods[0]).not.toHaveProperty('kcal');
    const p = await env.coach.propose('chat', null, call(), ctx);
    expect(p.ok && p.value.preview.changes.some((c) => c.field === 'plan_kcal')).toBe(false);
  });

  test('nothing is planned until Apply; undo removes it but keeps meals already logged', async () => {
    const env = await makeEnv();
    const p = await env.coach.propose('chat', null, call(), ctx);
    if (!p.ok) throw new Error(p.error);
    expect(p.value.preview.changes[0]).toMatchObject({ field: 'plan_days', to: `${tomorrow},${addDays(today, 2)}` });
    expect(await env.nutrition.listPlanned(today, addDays(today, 7))).toEqual([]);
    expect((await env.coach.apply(p.value.id, ctx)).ok).toBe(true);
    const planned = await env.nutrition.listPlanned(tomorrow, addDays(today, 2));
    expect(planned).toHaveLength(8);
    expect(await env.nutrition.listLogs(tomorrow)).toEqual([]);
    await env.nutrition.logPlanned(planned[0].id, ctx.now, tz);
    expect((await env.coach.undo(p.value.id, ctx)).ok).toBe(true);
    expect((await env.nutrition.listPlanned(tomorrow, addDays(today, 2))).map((m) => m.id)).toEqual([planned[0].id]);
  });

  test('refused: a starvation day, unknown foods or meals, wrong units, past dates, tracker off', async () => {
    const env = await makeEnv();
    const err = async (over: object) => { const r = await env.coach.propose('chat', null, call(over), ctx); return r.ok ? 'accepted' : r.error; };
    expect(await err({ items: [item('Breakfast', 'f_oats', 30), item('Lunch', 'f_broccoli', 200), item('Dinner', 'f_salmon', 100)] })).toMatch(/at least 1200 kcal/);
    expect(await err({ items: [item('Dinner', 'f_salmon', 100)] })).toBe('accepted');
    expect(await err({ items: [item('Dinner', 'f_nope', 100)] })).toMatch(/search_foods/);
    expect(await err({ items: [item('Brunch', 'f_oats', 100)] })).toMatch(/Breakfast, Lunch/);
    expect(await err({ items: [item('Lunch', 'f_oats', 100, 'ml')] })).toMatch(/measured in/);
    expect(await err({ dates: [addDays(today, -1)] })).toMatch(/dates must be/);
    expect(await err({ dates: [tomorrow, tomorrow] })).toMatch(/repeat/);
    await savePrefs(env.store, { trackers: { nutrition: false, water: true, sleep: true, body: false } });
    expect(await err({})).toMatch(/tracker off/);
  });
});
