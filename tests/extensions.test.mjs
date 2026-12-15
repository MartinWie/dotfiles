import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import compact from '../pi/extensions/auto-compact-200k.ts';
import watch from '../pi/extensions/corral-watch.ts';
import { registerBackground } from '../pi/extensions/permission-guard/background.ts';
import { setImmediate as tick } from 'node:timers/promises';

// Stub layout only. Exercise the real footer callbacks without Pi or an account.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== '@earendil-works/pi-tui') return next(name, context);
    return { shortCircuit: true, url: 'data:text/javascript,export const visibleWidth=s=>s.length,truncateToWidth=(s,n)=>s.slice(0,n)' };
  },
});
const { default: footer } = await import('../pi/extensions/subscription-footer.ts');
hooks.deregister();

function background() {
  const events = {}, tools = {}, calls = [], counts = [], messages = [], warnings = [];
  const ctx = { cwd: '/example', hasUI: true, isIdle: () => true, hasPendingMessages: () => false,
    ui: {notify: text => warnings.push(text)} };
  const pi = { on(name, fn) { events[name] = fn; }, getActiveTools: () => ['bash'], getSettings: () => ({}),
    events: {emit(name, {count}) { assert.equal(name, 'pi:background'); counts.push(count); }},
    registerTool(t) { tools[t.name] = t.execute; }, registerCommand(name, t) { tools[name] = t.handler; },
    sendMessage(m, o) { messages.push([m, o]); } };
  registerBackground(pi, async path => ({exec: (command, cwd, options) => new Promise((resolve, reject) => {
    calls.push({command, cwd, path, ...options, resolve, reject});
    options.signal.addEventListener('abort', () => reject(Error('aborted')), {once: true});
  })}));
  return { ctx, pi, calls, counts, messages, warnings, tools,
    start: args => tools.background_bash('', {command:'npm test', ...args}, undefined, undefined, ctx),
    emit: (name, data = {}) => events[name](data, ctx),
    ack() { events.message_start({message:{...messages.at(-1)[0], role:'custom'}}, ctx); },
  };
}

test('one background spinner lists running names only and stops on completion or reset', async () => {
  const loader = registerHooks({ resolve(name, context, next) {
    if (name !== '@earendil-works/pi-tui') return next(name, context);
    return {shortCircuit:true, url:'data:text/javascript,' + encodeURIComponent(`export class Loader {
      constructor(ui, fg, dim, text) { this.ui = ui; ui.started++; this.setMessage(text); }
      setMessage(text) { this.text = text; }
      setPaddingX(columns) { this.inset = ' '.repeat(columns); }
      render() { return ['', this.inset + '⠹ ' + this.text]; }
      stop() { this.ui.stopped++; }
    }`)};
  }});
  const f = background(), tui = {started:0, stopped:0};
  let widget;
  f.ctx.mode = 'tui'; f.ctx.isIdle = () => false;
  f.ctx.ui.setWidget = (key, make) => {
    assert.equal(key, 'background-jobs'); widget?.dispose(); widget = make?.(tui, {});
  };
  try {
    await f.start({command:'bash /tmp/build.sh --private'});
    await f.start({command:'npm run test -- --extra'});
    await f.start({command:'python3 scripts/check.py',name:'Check data'});
    assert.deepEqual(widget.render(100), ['   ⠹ Background: build.sh · npm test · Check data']);
    assert.equal(tui.started,1);
    f.calls[1].resolve({exitCode:0}); await tick();
    assert.deepEqual(widget.render(100), ['   ⠹ Background: build.sh · Check data']);
    f.calls[0].reject(Error('timeout:2')); f.calls[2].resolve({exitCode:1}); await tick();
    assert.equal(widget,undefined); assert.equal(tui.stopped,1);
    await f.start({command:'./next.sh --private',name:'bad\nname'});
    assert.deepEqual(widget.render(100), ['   ⠹ Background: next.sh']);
    await f.start({command:'bash build --private'});
    await f.start({command:'bash "scripts/my script.sh" --private'});
    await f.start({command:'python3 -u scripts/check.py --private'});
    await f.start({command:'"scripts/direct job.sh" --private'});
    assert.deepEqual(widget.render(100), ['   ⠹ Background: next.sh · build · my script.sh · check.py · direct job.sh']);
    f.emit('session_tree'); assert.equal(widget,undefined); assert.equal(tui.stopped,2);
  } finally { f.emit('session_shutdown'); loader.deregister(); }
});

test('standalone jobs finish during foreground work and produce one non-steering follow-up', async () => {
  const f = background(); f.ctx.isIdle = () => false;
  await f.start(); await f.start({timeout:4});
  assert.equal(f.calls[1].timeout, 4); assert.deepEqual(f.counts, [1,2]);
  f.calls[0].onData(Buffer.from('private' + 'x'.repeat(17000) + 'tail'));
  f.calls[0].resolve({exitCode:0}); f.calls[1].resolve({exitCode:2}); await tick(); await tick();
  assert.equal(f.messages.length, 0);
  f.ctx.isIdle = () => true; f.emit('session_before_compact'); f.emit('agent_settled',{aborted:false}); await tick();
  assert.equal(f.messages.length, 0);
  f.emit('ui_prompt_start'); f.emit('session_compact'); await tick(); assert.equal(f.messages.length,0);
  f.emit('ui_prompt_end'); await tick();
  assert.equal(f.messages.length, 1);
  const [[message, options]] = f.messages;
  assert.match(message.content, /Job 1: exit 0\nJob 2: exit 2/); assert.doesNotMatch(message.content, /private|tail/);
  assert.deepEqual(options, {triggerTurn:true, deliverAs:'followUp'});
  f.ack(); assert.equal(f.counts.at(-1),0);
  const text = (await f.tools.background_result('', {id:1})).content[0].text;
  assert.ok(text.endsWith('tail') && text.length < 16500 && !text.includes('private'));
});

test('shell settings are respected and submitted chat wins during preflight', async () => {
  const f = background();
  f.pi.getSettings = () => ({shellPath:'/bin/bash', shellCommandPrefix:'set -e'});
  await f.start(); assert.equal(f.calls[0].path, '/bin/bash'); assert.equal(f.calls[0].command, 'set -e\nnpm test');
  f.emit('input'); f.calls[0].resolve({exitCode:0}); await tick(); await tick();
  assert.equal(f.messages.length, 0);
  f.emit('agent_start'); f.emit('agent_settled',{aborted:false}); await tick();
  assert.equal(f.messages[0][1].triggerTurn, true); f.ack();
});

test('slow input preflight gets a passive notice, never a competing turn', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const f = background(); await f.start(); f.emit('input');
  f.calls[0].resolve({exitCode:0}); await tick(); await tick();
  t.mock.timers.tick(4999); await tick(); assert.equal(f.messages.length, 0);
  t.mock.timers.tick(1); await tick(); assert.deepEqual(f.messages[0][1], {triggerTurn:false});
  f.emit('agent_start'); f.emit('agent_settled', {aborted:false}); await tick();
  assert.equal(f.messages.length, 1); assert.equal(f.counts.at(-1), 0);
});

test('idle recheck delivers after cancelled tree summary without another event', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const f = background(); f.ctx.isIdle = () => false;
  await f.start(); f.calls[0].resolve({exitCode:0}); await tick(); await tick();
  assert.equal(f.messages.length, 0); f.ctx.isIdle = () => true;
  t.mock.timers.tick(1001); await tick(); assert.equal(f.messages.length,1); f.ack();
});

test('errors and Escape do not cause a provider retry; shutdown cancels running work', async () => {
  for (const aborted of [false,true]) {
    const f = background(); await f.start(); await f.start();
    f.emit('agent_end',{messages:[{role:'assistant',stopReason: aborted ? 'aborted' : 'error'}]});
    f.emit('agent_settled',{aborted}); f.calls[0].reject(Error('timeout:5')); await tick(); await tick();
    assert.match(f.messages[0][0].content, /timed out/); assert.equal(f.messages[0][1].triggerTurn, false);
    f.emit('session_shutdown'); await tick(); assert.ok(f.calls[1].signal.aborted);
    assert.equal(f.messages.length, 1); assert.equal(f.counts.at(-1), 0);
  }
});

test('standalone job limits, disabled Bash, user cancellation and tree changes', async () => {
  const f = background();
  await assert.rejects(f.start({timeout:3601}), /timeout/);
  f.pi.getActiveTools = () => []; await assert.rejects(f.start(), /Bash enabled/);
  f.pi.getActiveTools = () => ['bash'];
  for(let i=0;i<8;i++) await f.start();
  await assert.rejects(f.start(), /Eight/);
  await f.tools.jobs('cancel 2', f.ctx); await tick(); await tick();
  assert.match(f.messages[0][0].content, /Job 2: cancelled/); f.ack();
  f.emit('session_tree'); await tick();
  assert.ok(f.calls.every(c => c.signal.aborted)); assert.equal(f.messages.length,1);
  await assert.rejects(f.tools.background_result('', {id:1}), /expired/);
});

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
