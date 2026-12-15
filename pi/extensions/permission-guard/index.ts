import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { commandRisk, fileRisk, type Decision } from './evaluator.ts';
import { registerBackground } from './background.ts';

const modes = ['Auto', 'Plan', 'Ask'] as const;
type Mode = typeof modes[number];
const statusKey = 'permission-guard.mode';
const inspectionTools = new Set(['read', 'ls', 'find', 'grep']);

export default function permissionGuard(pi: ExtensionAPI) {
  let mode: Mode = 'Auto';
  let yolo = false, inheritedYolo = false;
  let revision = 0;
  function show(ctx: ExtensionContext) {
    // Invalidate pending confirmations even when switching back to the same mode.
    revision++;
    if (!ctx.hasUI) return;
    pi.events?.emit('pi:permission-mode', {mode: yolo ? 'YOLO' : mode});
    if (yolo) return ctx.ui.setStatus(statusKey, ctx.ui.theme.fg('error', 'YOLO'));
    const color = mode === 'Auto' ? 'success' : mode === 'Plan' ? 'accent' : 'warning';
    ctx.ui.setStatus(statusKey, ctx.ui.theme.fg(color, mode));
  }
  pi.on('session_start', (event, ctx) => {
    // A launcher may supply a one-time default, never override an existing conversation.
    const entries = ctx.sessionManager.getEntries();
    const last = entries.findLast(e => e.type === 'custom' && e.customType === statusKey);
    if (event.reason === 'startup' && ctx.mode === 'tui' && ctx.hasUI && !last && !entries.some(e => e.type === 'message')) {
      const request: {mode?: unknown} = {};
      pi.events?.emit('pi:delegation-default', request);
      const initial = [...modes, 'YOLO' as const].find(m => m === request.mode);
      if (initial && initial !== 'Auto') {
        select(ctx, initial, true);
        return;
      }
    }
    const saved = last?.type === 'custom' ? last.data : undefined;
    mode = modes.find(m => m === saved) ?? 'Auto';
    // Forks copy custom entries. Only restore YOLO in the original interactive session.
    yolo = ctx.hasUI && !!saved && typeof saved === 'object' && 'mode' in saved && saved.mode === 'YOLO' &&
      'sessionId' in saved && typeof saved.sessionId === 'string' && saved.sessionId === ctx.sessionManager.getSessionId();
    inheritedYolo = yolo && !!saved && typeof saved === 'object' && 'inherited' in saved && saved.inherited === true;
    show(ctx);
  });
  function select(ctx: ExtensionContext, next: Mode | 'YOLO', inherited = false) {
    try {
      pi.appendEntry(statusKey, next === 'YOLO' ? { mode: next, sessionId: ctx.sessionManager.getSessionId(), ...(inherited && {inherited}) } : next);
    } catch {
      ctx.ui.notify(`Couldn't save permissions. Still in ${yolo ? 'YOLO' : mode} mode.`, 'error');
      return;
    }
    const leavingYolo = yolo;
    yolo = next === 'YOLO';
    inheritedYolo = yolo && inherited;
    mode = next === 'YOLO' ? 'Auto' : next;
    show(ctx);
    if (yolo) ctx.ui.notify('YOLO: elevated Bash runs without approval until you switch modes in this session. Publishing and high-risk commands ask first.', 'warning');
    else if (leavingYolo) ctx.ui.notify('Back to Auto.', 'info');
    else if (!ctx.isIdle()) ctx.ui.notify('New permissions apply to future tool calls. Planning instructions refresh on your next prompt.', 'info');
  }
  pi.registerCommand('yolo', {
    description: 'Toggle session YOLO from Auto: allow elevated Bash, ask for publishing and high risk, block critical risk',
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) return;
      if (!yolo && (mode !== 'Auto' || !ctx.isIdle())) {
        ctx.ui.notify('Switch to Auto and wait for idle before enabling YOLO.', 'warning');
        return;
      }
      select(ctx, yolo ? 'Auto' : 'YOLO');
    },
  });
  pi.registerShortcut('shift+tab', {
    description: 'Cycle permissions: Auto → Plan → Ask → YOLO',
    handler: async ctx => {
      if (!ctx.hasUI) return;
      select(ctx, yolo ? 'Auto' : modes[modes.indexOf(mode) + 1] ?? 'YOLO');
    },
  });
  pi.on('before_agent_start', event => {
    if (mode === 'Plan') event.systemPromptOptions.promptGuidelines.push(
      'Plan mode: inspect only with read, ls, find or grep where available. Do not execute commands, delegate or make changes. Return a plan instead.',
    );
  });
  pi.on('tool_call', async (event, ctx) => {
    const block = (reason: string) => ({ block: true as const, reason: `Permission guard: ${reason}` });
    try {
      const { toolName } = event;
      if (inspectionTools.has(toolName)) return;
      if (mode === 'Plan') return block('Plan mode: inspection only. The user can switch modes with Shift+Tab.');
      const input = event.input as Record<string, unknown>;
      let action: string, decision: Decision;
      const bash = toolName === 'bash' || toolName === 'background_bash';
      if (toolName === 'background_result') return;
      if (bash || toolName === 'powershell') {
        action = String(input.command ?? '');
        if (!action.trim()) return block('Empty command');
        decision = bash ? commandRisk(action, ctx.cwd, !inheritedYolo) : { risk: 'elevated', reason: 'PowerShell command' };
      } else if (toolName === 'write' || toolName === 'edit') {
        action = String(input.path ?? input.file_path ?? '');
        decision = fileRisk(action, ctx.cwd, yolo);
      } else if (toolName === 'corral_watch' || (mode === 'Auto' && toolName === 'corral_spawn_watch')) return;
      else if (toolName === 'corral_spawn_watch') {
        action = `${input.cwd ?? ctx.cwd}: ${input.prompt ?? ''}`;
        decision = { risk: 'elevated', reason: 'Delegate to a separate agent session' };
      } else {
        action = 'Review the tool arguments in the transcript before approving.';
        decision = { risk: 'elevated', reason: 'Custom tool effects not verified' };
      }

      const { risk, reason } = decision;
      if (risk === 'safe' || (risk === 'normal' && mode === 'Auto')) return;
      if (risk === 'critical') return block(reason);
      if (yolo && bash && risk === 'elevated') {
        if (!ctx.hasUI || ctx.signal?.aborted) return block('YOLO unavailable');
        return;
      }
      if (!ctx.hasUI || ctx.signal?.aborted) return block(`${reason}; approval unavailable`);
      const title = `${risk === 'high' ? '⚠ High risk' : risk === 'confirm' ? 'Publish' : risk === 'normal' ? 'Ask mode' : 'Elevated risk'} — ${reason}`;
      const display = (s: string) => JSON.stringify(s).replace(/[\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}`);
      const requestedRevision = revision;
      const ok = await ctx.ui.confirm(title, `Directory: ${display(ctx.cwd)}\n${toolName}: ${display(action)}\n\nAllow once?`, { signal: ctx.signal });
      if (ok !== true || ctx.signal?.aborted || revision !== requestedRevision) return block('Not approved or mode changed');
    } catch { return block('Unable to evaluate or confirm action'); }
  });
  registerBackground(pi);
}
