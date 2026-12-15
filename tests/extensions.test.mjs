import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import compact from '../pi/extensions/auto-compact-200k.ts';
import watch from '../pi/extensions/corral-watch.ts';

// Stub layout only. Exercise the real footer callbacks without Pi or an account.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== '@earendil-works/pi-tui') return next(name, context);
    return { shortCircuit: true, url: 'data:text/javascript,export const visibleWidth=s=>s.length,truncateToWidth=(s,n)=>s.slice(0,n)' };
  },
});
const { default: footer } = await import('../pi/extensions/subscription-footer.ts');
hooks.deregister();

test('existing child watch respects hook capacity, handoff and legacy fallback', async () => {
  const parent = '11111111-2222-3333-4444-555555555555', id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const original = process.env.CORRAL_SESSION;
  let tool, mode = 'full', waits = 0;
  const messages = [];
  try {
    process.env.CORRAL_SESSION = parent;
    watch({on() {}, registerTool(t) { tool = t; },
      events: {emit(name, job) {
        assert.equal(name, 'corral:watch');
        if (mode === 'full') job.full = true;
        if (mode === 'handoff') job.notify = state => messages.push(state);
      }},
      async exec(_, [op]) {
        if (op === 'wait') waits++;
        return {code: 0, stdout: JSON.stringify({ok:true, session:{parent, id, state: op === 'wait' ? 'done' : 'working'}})};
      },
      sendMessage(m) { messages.push(m.content); },
    });
  } finally {
    if (original === undefined) delete process.env.CORRAL_SESSION;
    else process.env.CORRAL_SESSION = original;
  }
  await assert.rejects(tool.execute('', {id}), /eight/);
  assert.equal(waits, 0);
  for (mode of ['handoff', 'legacy']) await tool.execute('', {id});
  assert.deepEqual(messages, ['done', `Corral child ${id}: done.`]);
});

test('compaction waits for 200K, sufficient context, and idle without queued work', async () => {
  let settled, calls = 0;
  compact({ on(name, fn) { assert.equal(name, 'agent_settled'); settled = fn; } });
  const run = (tokens, contextWindow = 272000, idle = true, pending = false, aborted = false) => settled({ aborted }, {
    isIdle: () => idle, hasPendingMessages: () => pending, getContextUsage: () => ({ tokens, contextWindow }),
    compact({ onComplete }) { calls++; onComplete(); },
  });
  await run(199999);
  await run(null);
  await run(200000, 200000);
  await run(200000, 272000, false);
  await run(200000, 272000, true, true);
  await run(200000, 272000, true, false, true);
  assert.equal(calls, 0);
  await run(200000);
  assert.equal(calls, 1);
});

test('Codex footer uses current windows and forgets them on model change', () => {
  const events = {};
  footer({ on: (name, fn) => { events[name] = fn; }, registerCommand() {}, getThinkingLevel: () => 'medium', exec: async () => ({ code: 1 }) });
  let view;
  const ctx = { mode: 'tui', model: { provider: 'openai-codex' }, modelRegistry: { isUsingOAuth: () => true },
    getContextUsage: () => ({}), sessionManager: { getSessionName() {} }, ui: { setFooter(make) {
      view = make({ requestRender() {} }, { fg: (_, text) => text }, {
        onBranchChange: () => () => {}, getGitBranch() {}, getExtensionStatuses: () => new Map([['permission-guard.mode', 'Auto']]),
      });
    } } };
  events.session_start({}, ctx);
  const render = () => view.render(200).join(' ');
  assert.match(render(), /Quota unavailable/);
  assert.doesNotMatch(render(), /OAuth|Plus/);
  const reset_at = Math.floor(Date.now() / 1000) + 3600;
  const data = { type: 'codex.rate_limits', plan_type: 'plus', rate_limits: {
    primary: { window_minutes: 300, used_percent: 8, reset_at }, secondary: { window_minutes: 10080, used_percent: 22, reset_at },
  } };
  events.provider_stream_event({ provider: 'openai-codex', data });
  assert.match(render(), /Auto.*5h: 8% \d\d:\d\d.*Weekly: 22% [A-Z][a-z]{2} \d\d:\d\d/);
  assert.doesNotMatch(render(), /OAuth|↻|Plus|\bused\b/);
  events.model_select();
  assert.match(render(), /Quota unavailable/);
  events.after_provider_response({ headers: { 'x-codex-primary-window-minutes': '60', 'x-codex-primary-used-percent': '15', 'x-codex-primary-reset-at': String(reset_at) } }, ctx);
  assert.match(render(), /1h: 15% [A-Z][a-z]{2} \d\d:\d\d/);
  ctx.model.provider = 'openai';
  events.model_select();
  assert.match(render(), /plan usage: https:\/\/chatgpt\.com\/settings\/usage/);
  assert.doesNotMatch(render(), /OAuth|↻|Plus/);
  view.dispose();
});
