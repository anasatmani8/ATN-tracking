// Runs the AI coach on this computer, for testing in Expo Go without a Supabase project.
//   npm run phone:coach          coach server + Expo (scan the QR code as usual; extra flags go to Expo)
//   npm run coach:check          one real request to the AI service, then exit
//   ... -- --server-only         coach server without Expo
// It is the same request handler as the Supabase function. The key is read from .env.coach.local and
// never leaves this process; the app only gets a random token that is valid until this command stops.
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCoachHandler, hashUserId } from '../supabase/functions/_shared/coach/handler.ts';
import { KI_CONNECT_URL, providerFromEnv } from '../supabase/functions/_shared/coach/providers/from-env.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env.coach.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = (k: string) => (process.env[k] ?? '').trim();
const args = process.argv.slice(2);
const fail = (msg: string): never => { console.error(`\n${msg}\n`); process.exit(1); };

const timeoutMs = Number(env('COACH_TIMEOUT_MS')) || 60_000;
const provider = providerFromEnv(env, timeoutMs)
  ?? fail('The coach has no AI key yet. Copy .env.coach.example to .env.coach.local and fill in KI_API_KEY (and KI_MODEL).');

/** Universities change the KI:connect models from time to time; show what this key may use. */
async function availableModels(): Promise<string> {
  if (provider.id !== 'kiconnect') return '';
  try {
    const res = await fetch(`${env('KI_BASE_URL') || KI_CONNECT_URL}/models`, { headers: { Authorization: `Bearer ${env('KI_API_KEY')}` }, signal: AbortSignal.timeout(10_000) });
    const ids = ((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
    return ids.length ? `\nModels you can set as KI_MODEL: ${ids.join(', ')}` : '';
  } catch {
    return '';
  }
}

if (args.includes('--check')) {
  try {
    const r = await provider.turn({ history: [], input: { type: 'user', text: 'Look up my profile, then greet me in one short sentence.', context: '' }, appNote: null, userHash: 'check' });
    console.log(`${provider.id} / ${provider.model}: connected. ${r.toolCalls.length ? 'It can use the coach tools.' : 'It answered, but did not use a coach tool: plans and changes may not work with this model.'}`);
    process.exit(0);
  } catch (e) {
    const code = (e as { code?: string }).code ?? 'unknown';
    const detail = code === 'not_configured' ? `\n${(e as Error).message}${await availableModels()}` : '';
    const hint: Record<string, string> = {
      not_configured: 'The service rejected the key or the model.', rate_limited: 'The service is busy or your quota is used up. Try again later.',
      timeout: 'No answer in time. Try again.', invalid_request: 'The service refused the request. Check KI_MODEL.',
    };
    fail(`${provider.id} / ${provider.model}: ${hint[code] ?? 'The service could not be reached. Check KI_BASE_URL, KI_MODEL and your connection (some services need the university network or VPN).'}${detail}`);
  }
}

const token = randomBytes(24).toString('hex');
const limits = { perMinute: Number(env('COACH_PER_MINUTE')) || 20, perDay: Number(env('COACH_PER_DAY')) || 300 };
const recent: number[] = [];
let today = 0;

const handle = createCoachHandler({
  provider, limits, timeoutMs,
  hashUser: (id) => hashUserId(id, token),
  async authenticate(req) {
    const given = Buffer.from(req.headers.get('Authorization') ?? '');
    const expected = Buffer.from(`Bearer ${token}`);
    return given.length === expected.length && timingSafeEqual(given, expected) ? { id: 'local' } : null;
  },
  async consume() {
    const now = Date.now();
    while (recent.length && recent[0] < now - 60_000) recent.shift();
    if (recent.length >= limits.perMinute || today >= limits.perDay) return { allowed: false, retryAfterSec: today >= limits.perDay ? 3600 : 60, remainingToday: Math.max(0, limits.perDay - today) };
    recent.push(now);
    today += 1;
    return { allowed: true, retryAfterSec: 0, remainingToday: limits.perDay - today };
  },
  async recordTokens() {},
  log: (event, detail) => console.log(`[coach] ${event} ${JSON.stringify(detail)}${detail.code === 'not_configured' ? '  -> run "npm run coach:check" to see why' : ''}`),
});

const MAX_BODY = 400_000;
const server = createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > MAX_BODY) { res.writeHead(413).end(); return; }
      chunks.push(c as Buffer);
    }
    const out = await handle(new Request(`http://localhost${req.url}`, {
      method: req.method, headers: { authorization: req.headers.authorization ?? '' },
      body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(out.status, { ...Object.fromEntries(out.headers), 'Cross-Origin-Resource-Policy': 'cross-origin' });
    res.end(await out.text());
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

const port = Number(env('COACH_DEV_PORT')) || 8787;
server.on('error', (e: NodeJS.ErrnoException) => fail(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Is the coach already running? Or set COACH_DEV_PORT.` : `Coach server: ${e.message}`));
server.listen(port, '0.0.0.0', () => {
  console.log(`Coach ready on port ${port}, using ${provider.id} / ${provider.model}.`);
  if (args.includes('--server-only')) {
    console.log(`EXPO_PUBLIC_COACH_DEV_PORT=${port}\nEXPO_PUBLIC_COACH_DEV_TOKEN=${token}`);
    return;
  }
  // Expo gets the token, never the key.
  const childEnv: NodeJS.ProcessEnv = { ...process.env, EXPO_PUBLIC_COACH_DEV_PORT: String(port), EXPO_PUBLIC_COACH_DEV_TOKEN: token };
  for (const k of ['KI_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY']) delete childEnv[k];
  const cli = createRequire(join(root, 'package.json')).resolve('expo/bin/cli');
  const expo = spawn(process.execPath, [cli, 'start', ...(args.length ? args : ['--go', '--lan'])], { cwd: root, stdio: 'inherit', env: childEnv });
  expo.on('exit', (code) => process.exit(code ?? 0));
  process.on('SIGINT', () => undefined); // Expo handles Ctrl+C; this process ends with it
});
