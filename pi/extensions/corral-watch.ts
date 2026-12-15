import { homedir } from 'node:os';
import { join } from 'node:path';

const binary = join(homedir(), '.local/bin/corral');
const states = new Set(['done', 'needs_input', 'needs_permission', 'error', 'exited', 'closed']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export default function (pi) {
  const parent = process.env.CORRAL_SESSION?.toLowerCase();
  if (!parent || !uuid.test(parent)) return;
  const watches = new Map();
  const stop = () => {
    for (const controller of watches.values()) controller.abort();
    watches.clear();
  };
  pi.on('session_shutdown', stop);
  pi.on('session_tree', stop);
  pi.registerTool({
    name: 'corral_watch', label: 'Watch Corral child',
    description: 'Watch one direct child once, in the background, for completion or needed input. Returns immediately after checking ownership. No approval or child output is injected.',
    promptSnippet: 'Wake this Pi session when one of its Corral children finishes or needs input.',
    parameters: {type: 'object', properties: {id: {type: 'string'}}, required: ['id'], additionalProperties: false},
    async execute(_call, {id}, _signal, _update, ctx) {
      if (typeof id !== 'string' || !(/^[a-f0-9]{8}$/i.test(id) || uuid.test(id))) throw Error('Use an eight-character Corral ID or a full UUID.');
      id = id.toLowerCase();
      const key = id.slice(0, 8);
      if (watches.has(key)) throw Error('Already watching that ID.');
      if (watches.size >= 8) throw Error('At most eight active watches per session.');
      const controller = new AbortController();
      watches.set(key, controller);
      const run = (args, timeout) => pi.exec(binary, args, {signal: controller.signal, timeout, maxBuffer: 128 * 1024});
      const clear = () => { if (watches.get(key) === controller) watches.delete(key); };
      try {
        const result = await run(['status', id, '--json'], 10000);
        const s = JSON.parse(result.stdout).session;
        if (controller.signal.aborted || result.code !== 0 || s?.parent !== parent || !uuid.test(s.id) || !s.id.startsWith(id)) throw Error('Not an open child of this Corral session.');
        const wake = (state) => {
          if (controller.signal.aborted) return;
          pi.sendMessage({customType: 'corral-watch', display: true, content: `Corral child ${s.id}: ${state}.`}, {triggerTurn: true, deliverAs: 'followUp'});
        };
        if (states.has(s.state)) {
          clear();
          return {content: [{type: 'text', text: `Already ${s.state}: ${s.id}.`}], details: {id: s.id, state: s.state}};
        }
        // A current Corral hook takes over scheduling and reports the parent busy.
        // Older hooks leave the native follow-up fallback in place.
        const job = {id: s.id, controller, ctx, notify: wake, full: false};
        pi.events.emit('corral:watch', job);
        if (job.full) throw Error('At most eight active or pending Corral watches per session.');
        void (async () => {
          let state = 'watch ended without a status; check Corral';
          try {
            const result = await run(['wait', s.id, '--json', '--timeout', '3600'], 3610000);
            const answer = JSON.parse(result.stdout);
            if (answer.timeout) state = 'watch timed out';
            else if (answer.ok && answer.session?.id === s.id && states.has(answer.session.state)) state = answer.session.state;
          } catch { /* Report a failed wait without trusting its output. */ }
          finally { clear(); }
          job.notify(state);
        })().catch(() => {});
        return {content: [{type: 'text', text: `Watching ${s.id} for the next hour. You may finish this turn.`}], details: {id: s.id}};
      } catch (error) { clear(); throw error; }
    },
  });
}
