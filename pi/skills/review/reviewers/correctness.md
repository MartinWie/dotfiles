# Correctness — read only, no delegation

Use `../references/evidence.md`. Reconstruct the intended outcome from primary sources. Which stated requirements are actually design choices? Could the proposed checks pass while the outcome fails?

Read the full diff and relevant surrounding code. Map each obligation to observable behaviour and meaningful assertions. Trace normal, boundary and failure paths. Look for implicit state machines introduced or extended by the change: do combinations of fields or the order of earlier events determine what can happen next? If so, apply both state and state design checks in `../references/domains.md`, even if current behaviour is correct. Check defaults, unintended changes and existing safeguards. Identify plausible wrong implementations the tests would accept and the smallest distinguishing check.

Return coverage, gaps and supported findings with trigger, expected versus actual result, citations, impact, contrary evidence and a minimal correction. No ship decision.
