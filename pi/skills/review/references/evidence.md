# What counts as evidence

Before judging, enumerate material claims from the ticket, PR, diff and business invariants. Include implicit promises such as safe rollback, no change to other callers, and staging-only activation. For each, record expected outcome, trigger, check, source, actual result and gap. Define acceptance criteria before inspecting results; do not lower them after failure.

- **Measured:** observed quantity. Give source or reproducible command, revision, environment, unit, period, sample size, workload, result and variability. Compare like with like. Include failures, skips and outliers. Never infer successful execution from silence.
- **Reproduced:** concrete input and observed result, ideally identical regression check failing on base and passing on head. A test passing both is not evidence that it catches the regression. Distinguish a setup error from a failure of the intended assertion.
- **Proven:** deterministic code/config path with `path:line`, caller and applicable conditions. Cite the base for a regression. Static proof does not demonstrate production frequency.
- **Calculated:** show formula, units, denominator and sourced inputs. For change use (head − base) / base × 100%; if base is zero use absolute delta. Distinguish percentage points. Configuration limits are bounds, not actual traffic.
- **Estimated:** give sourced assumptions, range and sensitivity. Never describe a projection as a measurement or extrapolate production frequency from a synthetic sample.
- **Unknown:** state exactly what observation would settle it and who or what can provide it. Never fabricate numbers, confidence percentages, tool output or zero counts.

For fixes, judge both revisions against the outcome. Unchanged behaviour on the failing path stays open until disproved or resolved; distinguish an incomplete fix from a new regression.

**Required proof row — retries, backoff, queues or resilience:** run an isolated failure-and-recovery test or cite matching execution on the reviewed revision. Reproduce the observed pattern (timing, concurrency, error latency, duration), including correlated failures. When data is missing, label synthetic assumptions and keep representativeness open. Report attempts, distinct items exposed/exhausted, backlog peak, final completions, losses/duplicates and recovery time as applicable. A healthy benchmark, static trace or proposed test cannot fill this row. If execution is unavailable or unauthorized, mark it missing and name the smallest safe check.

Quantify relevant reach, not every possible metric: callers checked / identified and search scope, affected environments, records per operation, requests per interval, memory headroom, business units, duration and reversibility. Distinguish maximum exposure from observed impact. Cite evidence for important positive claims too. For closed sets give numerator and denominator; if inventory is incomplete say so. No line-coverage target substitutes for behaviour.

For deployment verification only with authorized evidence: match deployed revision, confirm the changed path actually ran and compare representative before/after windows, volumes, outcomes, errors, retries, restarts and adjacent regressions. State environment and observation period. Wrong build, no traffic or insufficient scale means not verifiable there. Never infer production success from staging. Keep customer data, secrets and raw logs out of reports.
