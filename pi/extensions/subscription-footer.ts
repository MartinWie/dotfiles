import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';

const tokenCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export default function (pi: ExtensionAPI) {
  let refresh: (() => void) | undefined;
  const usagePage = 'https://chatgpt.com/settings/usage';
  let quotaFields: string[] | undefined;
  const codexPage = 'https://chatgpt.com/codex/settings/usage';
  const resetTime = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
  const windows = ['primary', 'secondary'] as const;
  type WindowData = { used_percent?: unknown; window_minutes?: unknown; limit_window_seconds?: unknown; reset_at?: unknown };
  let streamSeen = false, limitsSeen = false, plus = false;
  type Limits = Partial<Record<typeof windows[number], WindowData>>;
  let quotas: { used: number; reset: number; label: string }[] = [];
  let redraw: (() => void) | undefined;
  function update(limits: Limits) {
    const next = windows.flatMap(key => {
      const w = limits[key];
      const used = Number(w?.used_percent), reset = Number(w?.reset_at) * 1000;
      const seconds = w?.window_minutes != null ? Number(w.window_minutes) * 60 : Number(w?.limit_window_seconds);
      if (w?.used_percent == null || w.used_percent === '' || !Number.isFinite(used) || used < 0 || used > 100 ||
          !Number.isFinite(seconds) || seconds <= 0 || !(reset > Date.now() && reset < 8.64e15)) return [];
      const duration = seconds === 604800 ? 'Weekly' : seconds % 3600 === 0 ? `${seconds / 3600}h` : `${seconds / 60}m`;
      const time = seconds === 5 * 3600 ? clock : resetTime;
      return [{ used, reset, label: `${duration}: ${used}% used ${time.format(reset)}` }];
    });
    if (next.length) { quotas = next; redraw?.(); }
  }
  const current = () => quotas.filter(q => q.reset > Date.now());
  pi.on('model_select', () => {
    quotaFields = undefined;
    quotas = [];
    streamSeen = limitsSeen = plus = false;
  });
  pi.on('provider_stream_event', ({ provider, data }) => {
    if (provider !== 'openai-codex') return;
    streamSeen = true;
    const event = data as { type?: string; rate_limits?: Limits; plan_type?: string; metered_limit_name?: string; limit_name?: string; limit_id?: string };
    if (event?.type !== 'codex.rate_limits') return;
    limitsSeen = true;
    if (event.plan_type) plus = event.plan_type === 'plus';
    const bucket = event.metered_limit_name ?? event.limit_name ?? event.limit_id ?? 'codex';
    if (event.rate_limits && bucket === 'codex') update(event.rate_limits);
  });
  pi.on('after_provider_response', ({ headers }, ctx) => {
    if (!ctx.model || !['openai', 'openai-codex'].includes(ctx.model.provider) || !ctx.modelRegistry.isUsingOAuth(ctx.model)) return;
    if (ctx.model.provider === 'openai-codex') {
      const limits: Limits = {};
      for (const key of windows) {
        const prefix = `x-codex-${key}-`;
        limits[key] = { used_percent: headers[prefix + 'used-percent'], window_minutes: headers[prefix + 'window-minutes'], reset_at: headers[prefix + 'reset-at'] };
      }
      update(limits);
    }
    // Keep only field names, never credentials or raw response headers.
    quotaFields = Object.keys(headers).filter(k => /usage|subscription|quota|limit|reset/i.test(k)).slice(0, 20);
  });
  pi.registerCommand('plan-usage', {
    description: 'Show ChatGPT usage link and available quota field names',
    async handler(_args, ctx) {
      const fields = quotaFields === undefined ? 'No ChatGPT HTTP response observed yet.'
        : `Usage-related response fields: ${quotaFields.join(', ') || 'none'}`;
      const codex = ctx.model?.provider === 'openai-codex';
      const details = codex ? current().map(q => q.label).join('\n') : '';
      const status = limitsSeen ? 'Codex sent a quota event, but no current default quota window was available.'
        : streamSeen ? 'Codex stream received; no quota event received yet.' : 'No Codex stream observed yet.';
      const diagnostic = codex ? [status, quotaFields && fields].filter(Boolean).join('\n') : fields;
      ctx.ui.notify(`${codex ? codexPage : usagePage}\n${details || diagnostic}`, 'info');
    },
  });
  pi.on('agent_end', () => refresh?.());
  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') return;
    ctx.ui.setFooter((tui, theme, data) => {
      let dirty = false, revision = 0;
      const checkGit = async () => {
        const id = ++revision;
        const result = await pi.exec('git', ['--no-optional-locks', 'status', '--porcelain', '-uno'], { cwd: ctx.cwd, timeout: 2000 }).catch(() => undefined);
        if (id !== revision) return;
        dirty = result?.code === 0 && !!result.stdout.trim();
        tui.requestRender();
      };
      refresh = checkGit;
      redraw = () => tui.requestRender();
      void checkGit();
      const unsub = data.onBranchChange(checkGit);
      return {
        dispose() { ++revision; unsub(); if (refresh === checkGit) { refresh = undefined; redraw = undefined; } },
        invalidate() {},
        render(width) {
          const parts: string[] = [];
          const title = ctx.sessionManager.getSessionName()?.replace(/[\x00-\x1f\x7f]/g, ' ');
          if (title) parts.push(theme.fg('mdHeading', truncateToWidth(title, 48)));
          const model = ctx.model?.name || ctx.model?.id || 'Pi';
          parts.push(theme.fg('accent', `${model}(${pi.getThinkingLevel()})`));
          const statuses = data.getExtensionStatuses();
          const modeKey = 'permission-guard.mode';
          const mode = statuses.get(modeKey);
          if (mode) parts.push(mode);
          const usage = ctx.getContextUsage();
          const contextWindow = usage?.contextWindow ?? ctx.model?.contextWindow;
          if (contextWindow) {
            const used = usage?.tokens == null ? '?' : tokenCount.format(usage.tokens);
            const pct = usage?.percent;
            const color = pct == null ? 'dim' : pct >= 90 ? 'error' : pct >= 70 ? 'warning' : 'success';
            const ratio = `${used}/${tokenCount.format(contextWindow)}`;
            const label = pct == null ? ratio : `${ratio} (${Math.floor(pct)}%)`;
            parts.push(theme.fg('dim', 'ctx ') + theme.fg(color, label));
          }
          if (ctx.model?.provider === 'openai-codex' && ctx.modelRegistry.isUsingOAuth(ctx.model)) {
            if (plus) parts.push(theme.fg('accent', 'Plus'));
            const live = current();
            if (!live.length) parts.push(theme.fg('dim', 'Quota unavailable'));
            for (const q of live) parts.push(theme.fg(q.used >= 90 ? 'error' : q.used >= 70 ? 'warning' : 'success', q.label));
          } else if (ctx.model?.provider === 'openai' && ctx.modelRegistry.isUsingOAuth(ctx.model)) {
            parts.push(theme.fg('dim', `plan usage: ${usagePage}`));
          } else {
            let cost = 0;
            for (const e of ctx.sessionManager.getBranch()) {
              if (e.type === 'message' && e.message.role === 'assistant') cost += e.message.usage.cost.total;
            }
            parts.push(theme.fg('warning', `$${cost.toFixed(2)}`));
          }
          const branch = data.getGitBranch();
          if (branch) parts.push(theme.fg('success', branch + (dirty ? '*' : '')));
          for (const [key, status] of statuses) {
            if (key !== modeKey) parts.push(status);
          }
          const lines: string[] = [];
          let line = '';
          for (const part of parts.filter(Boolean)) {
            const next = truncateToWidth(part, width);
            if (line && visibleWidth(line) + 3 + visibleWidth(next) > width) { lines.push(line); line = ''; }
            line += (line ? theme.fg('dim', ' | ') : '') + next;
          }
          return [...lines, line];
        },
      };
    });
  });
}
