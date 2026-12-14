import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

const THRESHOLD = 200_000;

export default function (pi: ExtensionAPI) {
  pi.on('agent_settled', async (event, ctx) => {
    // ctx.compact() aborts active work, so only call it once the run has settled.
    if (event.aborted || !ctx.isIdle() || ctx.hasPendingMessages()) return;

    const usage = ctx.getContextUsage();
    if (!usage || usage.contextWindow <= THRESHOLD || usage.tokens == null || usage.tokens < THRESHOLD) return;

    await new Promise<void>((resolve) => {
      ctx.compact({
        onComplete: () => resolve(),
        onError: (error) => {
          resolve();
          if (ctx.hasUI) ctx.ui.notify(`200K auto-compaction: ${error.message}`, 'warning');
        },
      });
    });
  });
}
