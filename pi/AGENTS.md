# Permissions
- Respect `permission-guard` decisions. Never bypass it or request duplicate approval.
- Explain and ask before risky operations the guard doesn't cover.

# Engineering
- Prefer simple, focused changes. Reuse existing code. Check resource cleanup and unbounded growth.
- Prefer `rg`. Check local dependencies first. Reuse prior inspection when inputs and scope are unchanged.
- Follow `CLAUDE.md` or `project_overview`. Maintain one shared project guide.
- Comment briefly on non-obvious decisions, not ticket history. Never add commit attribution or co-author trailers.

# Verification
- Match verification to risk. Prefer deterministic tests, compiler checks and measurements over speculation.
- Cite evidence for material claims. Quantify impact against sourced baselines. Distinguish measurements, calculations, estimates and unknowns. Never claim unverified success.
- Apply the `review` skill after substantial changes and before PRs. Self-review minor low-risk edits. Include security checks for sensitive changes.
- Recheck fixes and affected paths; expand if risk changes. Assigned reviewers never delegate reviews.

# Delegation
- Delegate only for meaningful parallelism or independent verification.
- Explicitly use `openai-codex` subscription models, including remotely. Check the current catalog: default to the latest Sol model instead of Luna, including for routine work and reviews. Prefer GPT-6.3 Astra or newer equivalents for demanding tasks. Ask before other providers or API billing.

# Communication
- Be direct and factual. Keep updates brief. Suggest specific skill improvements for costly recurring lookups.
