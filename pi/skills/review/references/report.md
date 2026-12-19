# One report, two decisions

Lead with confirmed findings by consequence. Keep small clean reviews short. No mandatory nits or separate reviewer transcripts. Group redundant comments into one non-blocking cleanup note with locations. Judge underlying defects by consequence.

- **Findings:** `ID · Must fix | Should fix · title · path:line`. Give trigger, expected versus actual outcome, impact, evidence, defence checked, smallest correction and regression check. Must fix means a demonstrated material defect or contractual failure. Should fix means a substantiated smaller issue. Separate unrelated defects and unresolved concerns. Explain material rejections.
- **Scope:** target, baseline, local changes, review round, tier and reason. State independent passes completed/planned and coverage limits.
- **Proof:** `claim | baseline → result | evidence and source | status`. Include missing checks, executed pass/fail/skip counts, operational trade-offs and limits where relevant. Report production status separately.
- **Decision:** evaluate each axis in order. Name the next decisive action and any required human check.

**Code:** `FIX REQUIRED` for a confirmed blocker; `INCONCLUSIVE` for an unresolved material correctness question; otherwise `PASS`.

**Verification:** `FAILED` if a required outcome is contradicted; `NOT VERIFIED` if none is established; `PARTIAL` if any required proof or pass is missing; otherwise `VERIFIED` within scope. A clean diff is not verification or approval.
