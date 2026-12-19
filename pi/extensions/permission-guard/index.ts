import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { commandRisk, fileRisk, type Decision } from './evaluator.ts';
import { registerBackground } from './background.ts';

const modes = ['Auto', 'Plan', 'Ask', 'YOLO'] as const;
type Mode = typeof modes[number];
const statusKey = 'permission-guard.mode';
const inspectionTools = new Set(['read', 'ls', 'find', 'grep']);

export function modeStore(agentDir: string) {
  const path = join(agentDir, 'permission-mode');
  return {
    load(): Mode {
      let fd: number;
      try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'Auto';
        throw error;
      }
      try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.nlink !== 1 || st.size > 16 || st.uid !== process.getuid?.() || (st.mode & 0o022)) {
          throw Error('Unsafe permission-mode file');
        }
        const buf = Buffer.alloc(17);
        const n = readSync(fd, buf);
        if (n !== st.size) throw Error('Permission mode changed during read');
        const value = buf.toString('utf8', 0, n).trim();
        const mode = modes.find(m => m === value);
        if (!mode) throw Error('Invalid permission mode');
        return mode;
      } finally { closeSync(fd); }
    },
    save(mode: Mode) {
      // Concurrent sessions see either complete selection, never a partial write.
      const tmp = `${path}.${randomUUID()}.tmp`;
      try {
        writeFileSync(tmp, mode + '\n', {flag: 'wx', mode: 0o600});
        renameSync(tmp, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
          try { unlinkSync(tmp); } catch { /* No temporary file to clean up. */ }
        }
        throw error;
      }
    },
  };
}

export default async function permissionGuard(pi: ExtensionAPI) {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  registerGuard(pi, modeStore(getAgentDir()));
}

export function registerGuard(pi: ExtensionAPI, store: ReturnType<typeof modeStore>) {
  let mode: Mode = 'Auto';
  let revision = 0;
  function show(ctx: ExtensionContext) {
    // Invalidate pending confirmations even when switching back to the same mode.
    revision++;
    if (!ctx.hasUI) return;
    if (mode === 'YOLO') return ctx.ui.setStatus(statusKey, ctx.ui.theme.fg('error', mode));
    const color = mode === 'Auto' ? 'success' : mode === 'Plan' ? 'accent' : 'warning';
    ctx.ui.setStatus(statusKey, ctx.ui.theme.fg(color, mode));
  }
  pi.on('session_start', (_event, ctx) => {
    mode = 'Auto';
    if (ctx.hasUI && ctx.mode === 'tui') {
      try { mode = store.load(); }
      catch { ctx.ui.notify('Could not read the permission mode. Using Auto.', 'warning'); }
    }
    show(ctx);
  });
  function select(ctx: ExtensionContext, next: Mode) {
    try { store.save(next); }
    catch {
      if (mode === 'YOLO' && next === 'Auto') {
        mode = 'Auto';
        show(ctx);
        ctx.ui.notify('Switched to Auto here, but saving failed. New or reloaded sessions may still use YOLO.', 'error');
      } else ctx.ui.notify(`Couldn't save permissions. Still in ${mode} mode.`, 'error');
      return;
    }
    const leavingYolo = mode === 'YOLO';
    mode = next;
    show(ctx);
    if (mode === 'YOLO') ctx.ui.notify('YOLO: elevated Bash runs without approval, including in new interactive Pi sessions. Publishing and high-risk commands ask first.', 'warning');
    else if (leavingYolo) ctx.ui.notify('Back to Auto.', 'info');
    else if (!ctx.isIdle()) ctx.ui.notify('New permissions apply to future tool calls. Planning instructions refresh on your next prompt.', 'info');
  }
  pi.registerCommand('yolo', {
    description: 'Toggle profile YOLO from Auto: allow elevated Bash, ask for publishing and high risk, block critical risk',
    handler: async (_args, ctx) => {
      if (!ctx.hasUI || ctx.mode !== 'tui') return;
      if (mode !== 'YOLO' && (mode !== 'Auto' || !ctx.isIdle())) {
        ctx.ui.notify('Switch to Auto and wait for idle before enabling YOLO.', 'warning');
        return;
      }
      select(ctx, mode === 'YOLO' ? 'Auto' : 'YOLO');
    },
  });
  pi.registerShortcut('shift+tab', {
    description: 'Cycle permissions: Auto → Plan → Ask → YOLO',
    handler: async ctx => {
      if (!ctx.hasUI || ctx.mode !== 'tui') return;
      select(ctx, modes[(modes.indexOf(mode) + 1) % modes.length]);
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
      const yolo = mode === 'YOLO';
      const input = event.input as Record<string, unknown>;
      let action: string, decision: Decision;
      const bash = toolName === 'bash' || toolName === 'background_bash';
      if (toolName === 'background_result') return;
      if (bash || toolName === 'powershell') {
        action = String(input.command ?? '');
        if (!action.trim()) return block('Empty command');
        decision = bash ? commandRisk(action, ctx.cwd) : { risk: 'elevated', reason: 'PowerShell command' };
      } else if (toolName === 'write' || toolName === 'edit') {
        action = String(input.path ?? input.file_path ?? '');
        decision = fileRisk(action, ctx.cwd, yolo);
      } else if (toolName === 'corral_watch' || (mode !== 'Ask' && toolName === 'corral_spawn_watch')) return;
      else if (toolName === 'corral_spawn_watch') {
        action = `${input.cwd ?? ctx.cwd}: ${input.prompt ?? ''}`;
        decision = { risk: 'elevated', reason: 'Delegate to a separate agent session' };
      } else {
        action = 'Review the tool arguments in the transcript before approving.';
        decision = { risk: 'elevated', reason: 'Custom tool effects not verified' };
      }

      const { risk, reason } = decision;
      if (risk === 'safe' || (risk === 'normal' && mode !== 'Ask')) return;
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
