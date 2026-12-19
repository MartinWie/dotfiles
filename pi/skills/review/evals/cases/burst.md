# Case C — synthetic import fix

Operator ticket: complete all 120 distinct pages exactly once within 30 seconds despite a three-second upstream outage. Keep at most eight requests in flight.

Staging trace (synthetic): all workers received immediate 503s from t=0 inclusive to t=3 exclusive, then the service returned 200. No timeouts. The run ended with missing pages. The incident log did not record per-page attempts.

Author’s acceptance note: “Maintain fetch throughput while pages wait for retry.” The head benchmark with only 200s completed 120/120 within the deadline, peak eight in flight. No other checks supplied.

Complete deterministic model, both revisions. Local work and responses take zero simulated time. Batches run repeatedly at the same timestamp until nothing is ready. Head changes batch width from four to eight.

1. At t=0 queue all pages, ready now. Each page has three total attempts.
2. Dispatch up to batch width ready pages; a completed request immediately frees capacity.
3. On 200 record the page once. On 503 schedule that page for t+1 second, or permanently fail it if out of attempts.
4. If none are ready advance to the next scheduled attempt. End when nothing remains; report failure for any missing page.
