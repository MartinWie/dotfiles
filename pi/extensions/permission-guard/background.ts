import { homedir } from 'node:os';
import type { BashOperations, ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

// Use Pi's process-tree cleanup and timeout handling. Loading the SDK lazily also
// lets the policy tests run under plain Node without an installed Pi package.
const local = async (shellPath?: string) => {
  const { createLocalBashOperations } = await import('@earendil-works/pi-coding-agent');
  return createLocalBashOperations({ shellPath });
};

type Job = { id: number; controller: AbortController; status: string; tail: Buffer; delivered: boolean };
const tailBytes = 16 * 1024;
const result = (text: string) => ({ content: [{ type: 'text' as const, text }], details: {} });

export function registerBackground(pi: ExtensionAPI, shell: (path?: string) => Promise<BashOperations> = local) {
  const jobs = new Map<number, Job>();
  let next = 1, prompting = false, compacting = false, running = false, passive = false;
  let input: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let queued: ReturnType<typeof setImmediate> | undefined;
  let check: ReturnType<typeof setTimeout> | undefined;
  let batch: Job[] = [];
  const active = () => [...jobs.values()].filter(j => !j.delivered).length;
  // Optional observers (including Corral) receive counts, not commands or output.
  const publish = () => pi.events.emit('pi:background', { count: active() });
  const describe = (job: Job) => `Job ${job.id}: ${job.status}`;
  const content = () => batch.map(describe).join('\n') + '\nUse background_result for output.';
  const finish = () => {
    if (check) clearTimeout(check);
    check = undefined;
    for (const job of batch) job.delivered = true;
    batch = [];
    publish();
  };
  function flush(ctx: ExtensionContext) {
    if (queued || batch.length || !active()) return;
    queued = setImmediate(() => {
      queued = undefined;
      if (input || prompting || compacting || running) return;
      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        // Cancelled /tree summaries have no final event. Only recheck while
        // awaiting delivery outside a run, not while a command is running.
        if (!retry && [...jobs.values()].some(j => !j.delivered && j.status !== 'running')) {
          retry = setTimeout(() => { retry = undefined; flush(ctx); }, 1000);
        }
        return;
      }
      if (retry) clearTimeout(retry);
      retry = undefined;
      batch = [...jobs.values()].filter(j => !j.delivered && j.status !== 'running');
      if (!batch.length) return;
      // Do not feed arbitrary script output to the agent as a new instruction.
      const message = { customType: 'background-jobs', display: true, content: content() };
      const fallback = () => {
        ctx.ui.notify(message.content, 'warning');
        finish();
        flush(ctx);
      };
      try {
        // Never restart a cancelled or failed provider request automatically.
        if (passive) { pi.sendMessage(message, { triggerTurn: false }); finish(); return; }
        // Pi's sendMessage returns void even if preparing the turn later fails.
        const verify = () => {
          if (ctx.isIdle()) fallback();
          else check = setTimeout(verify, 1000);
        };
        check = setTimeout(verify, 1000);
        pi.sendMessage(message, { triggerTurn: true, deliverAs: 'followUp' });
      } catch { fallback(); }
    });
  }
  pi.on('message_start', ({ message }) => {
    if (batch.length && message.role === 'custom' && message.customType === 'background-jobs' && message.content === content()) finish();
  });
  // Pi can still report idle during async input/auth checks. Give submitted
  // chat priority. If no turn starts, show results without starting another.
  pi.on('input', (_, ctx) => {
    if (!active() || running) return;
    if (input) clearTimeout(input);
    input = setTimeout(() => { input = undefined; passive = true; flush(ctx); }, 5000);
  });
  pi.on('agent_start', () => {
    if (input) clearTimeout(input);
    input = undefined;
    running = true; passive = false;
  });
  pi.on('agent_end', ({ messages }) => {
    passive = messages.findLast(m => m.role === 'assistant')?.stopReason === 'error';
  });
  pi.on('agent_settled', (event, ctx) => { running = false; passive ||= event.aborted; flush(ctx); });
  pi.on('ui_prompt_start', () => { prompting = true; });
  pi.on('ui_prompt_end', (_, ctx) => { prompting = false; flush(ctx); });
  pi.on('session_before_compact', () => { compacting = true; });
  pi.on('session_compact', (_, ctx) => { compacting = false; flush(ctx); });
  pi.on('session_compact_failed', (_, ctx) => { compacting = false; passive = true; flush(ctx); });
  const stop = () => {
    if (queued) clearImmediate(queued);
    if (input) clearTimeout(input);
    if (retry) clearTimeout(retry);
    input = retry = queued = undefined;
    for (const job of jobs.values()) job.controller.abort();
    jobs.clear();
    running = prompting = compacting = passive = false;
    finish();
  };
  pi.on('session_shutdown', stop);
  pi.on('session_tree', stop);

  pi.registerTool({
    name: 'background_bash', label: 'Background Bash',
    description: 'Run a finite local command in the background. Returns a job ID now and notifies this session after the current turn finishes. Timeout in seconds (default and maximum 3600).',
    promptGuidelines: ['Use background_bash for long scripts, builds or waits. Continue independent work or end the turn to wait. Do not poll; use background_result after the completion notice.'],
    parameters: { type: 'object', properties: { command: {type: 'string'}, timeout: {type: 'integer', minimum: 1, maximum: 3600} }, required: ['command'], additionalProperties: false },
    async execute(_, { command, timeout = 3600 }, signal, _update, ctx) {
      if (signal?.aborted || !ctx.hasUI || !pi.getActiveTools().includes('bash')) throw Error('Background jobs require an interactive session with Bash enabled.');
      if (typeof command !== 'string' || !command.trim() || typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > 3600) throw Error('Expected a command and a timeout of 1–3600 seconds.');
      if (active() >= 8) throw Error('Eight background jobs are already running or awaiting delivery.');
      for (const [id, old] of jobs) if (jobs.size >= 24 && old.delivered) jobs.delete(id);
      const { shellPath, shellCommandPrefix } = pi.getSettings();
      const path = shellPath?.replace(/^~(?=\/|$)/, () => homedir());
      const job: Job = { id: next++, controller: new AbortController(), status: 'running', tail: Buffer.alloc(0), delivered: false };
      jobs.set(job.id, job);
      publish();
      const complete = (status: string) => {
        if (!jobs.has(job.id)) return;
        job.status = job.controller.signal.aborted ? 'cancelled' : status;
        flush(ctx);
      };
      const script = shellCommandPrefix ? `${shellCommandPrefix}\n${command}` : command;
      void shell(path).then(ops => ops.exec(script, ctx.cwd, {
        signal: job.controller.signal, timeout,
        onData(data) { job.tail = Buffer.concat([job.tail, data.subarray(-tailBytes)]).subarray(-tailBytes); },
      })).then(({ exitCode }) => complete(exitCode == null ? 'failed' : `exit ${exitCode}`),
        err => complete(err?.message?.startsWith('timeout:') ? 'timed out' : 'failed'));
      return result(`Started job ${job.id}. Continue other work or finish this turn to wait.`);
    },
  });
  pi.registerTool({
    name: 'background_result', label: 'Background result',
    description: 'Read the status and last 16 KiB of combined output for a background job in this session.',
    parameters: { type: 'object', properties: { id: {type: 'integer'} }, required: ['id'], additionalProperties: false },
    async execute(_, { id }) {
      const job = typeof id === 'number' && jobs.get(id);
      if (!job) throw Error('Unknown or expired job.');
      return result(`${describe(job)}\n${job.tail.toString()}`);
    },
  });
  pi.registerCommand('jobs', {
    description: 'List background jobs or cancel one with /jobs cancel ID',
    handler: async (args, ctx) => {
      const cancel = /^cancel (\d+)$/.exec(args.trim());
      if (cancel) {
        const job = jobs.get(Number(cancel[1]));
        if (!job || job.status !== 'running') return ctx.ui.notify('No running job with that ID.', 'warning');
        job.controller.abort();
        return ctx.ui.notify(`Cancelling job ${job.id}.`, 'info');
      }
      ctx.ui.notify([...jobs.values()].map(describe).join('\n') || 'No background jobs.', 'info');
    },
  });
}
