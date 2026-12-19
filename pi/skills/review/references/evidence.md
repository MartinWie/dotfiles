# Evidence rules

Define what would confirm or disprove each material claim before judging results. Include implicit obligations to existing users. Record the trigger, expected outcome, baseline, actual result, source and remaining gap. Do not weaken criteria after seeing results.

For fixes, compare both versions to the intended outcome. Unchanged behaviour can rule out a regression, not an incomplete fix. Keep relevant concerns open until resolved or disproved.

Match proof to the claim. When correctness depends on operating conditions, require an isolated run or matching execution evidence on the reviewed revision under representative conditions. For a failure or recovery claim, exercise the relevant failure through the final outcome. Preserve observed relationships between events. Label synthetic assumptions and missing coverage. A successful run outside those conditions cannot establish the claim. If unsafe or unavailable, record missing proof and the smallest decisive check.

Check comments in scope. What would a maintainer lose by deleting them? Flag obvious narration, unnecessary ticket history and stale or misleading claims. Preserve non-obvious rationale, constraints and required references. When a comment excuses a shortcut or promises a safeguard, check the contract, code and tests. Report any underlying defect and its fix, not just a wording change.

Distinguish:

- **Measured:** cite revision, source or command, environment, units, workload, period, sample size and variability as relevant. Compare like with like. Include failures, skips and outliers.
- **Reproduced:** give the input and observed outcome. Prefer the same discriminating check on both revisions. Separate setup errors from failed assertions.
- **Proven:** trace a reachable path or invariant with caller, conditions and `path:line`. Static reasoning does not establish frequency or runtime performance.
- **Calculated / estimated:** show sourced inputs, formula, units and denominator. Label assumptions, ranges and sensitivity. Distinguish limits from actual exposure and projections from observations.
- **Unknown:** state what would settle it. Silence, missing data and unexecuted tests are not successful results.

Quantify material impact and search coverage where supported. Cite positive claims too. For deployment claims require authorized evidence of the deployed revision, actual use of the changed path and comparable observations in that environment. Keep private records out of reports.
