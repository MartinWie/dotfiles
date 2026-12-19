# Boundary checks

Use only relevant questions. Derive concrete checks from the project's contracts, consumers and operating evidence, not a fixed technology list.

- **Trust:** who controls each input, who may act, and who can observe the result? Does the implementation enforce those boundaries, including on failure?
- **Compatibility:** which callers, versions, configurations and environments coexist? What happens while changing versions or rolling back?
- **State:** what must remain true across interruption, repetition, overlap or partial completion? Who owns recovery, and what cannot be undone?
- **Capacity:** what bounds total work and resources as demand or failure patterns change? Is a local gain shifting cost or risk elsewhere?
- **Operation:** how would users or operators distinguish success, degradation and silent failure? What evidence would show recovery?

Trace material risks to reachable paths. Verify project-specific semantics against authoritative sources. Flag missing expertise or evidence rather than assuming behaviour.
