# Boundary checks

Use only relevant questions. Derive concrete checks from the project's contracts, consumers and operating evidence, not a fixed technology list.

- **Trust:** who controls each input, who may act, and who can observe the result? Does the implementation enforce those boundaries, including on failure?
- **Compatibility:** which callers, versions, configurations and environments coexist? What happens while changing versions or rolling back?
- **State:** reconstruct reachable states and permitted transitions, even when implicit. Which events change state, and where are the rules enforced? Trace interruption, repetition, reordering or overlap to check for contradictory states, forbidden transitions and missing recovery. Who owns recovery, and what cannot be undone? For defects, show a minimal event sequence and its consequence.
- **State design:** can redundant state be removed? Where coupled fields or scattered rules obscure valid transitions, recommend the smallest change that makes states and transitions explicit. Show which invalid combination it prevents or which duplicated rule it eliminates. Leave simple, clear logic alone.
- **Capacity:** what bounds total work and resources as demand or failure patterns change? Is a local gain shifting cost or risk elsewhere?
- **Operation:** how would users or operators distinguish success, degradation and silent failure? What evidence would show recovery?

Trace material risks to reachable paths. Verify project-specific semantics against authoritative sources. Flag missing expertise or evidence rather than assuming behaviour.
