# Product Wedge — Saturday Promise Ledger

## Baseline most teams may build
A chat box that answers FAQs, plus a booking dashboard. That is easy to demo but does not show why an operator should trust it during a chaotic Saturday.

## Proposed differentiator
**Saturday Promise Ledger:** a live, customer-linked record of each claim or commitment, with its evidence, freshness, status, and human owner.

Examples:
- Availability answer points to a slot check and becomes stale if party size/date changes.
- Eligibility answer points to a specific operator rule.
- Weather/cancellation answer shows whether it came from policy, an operator update, or is still awaiting confirmation.
- A remembered trip preference shapes suggestions but is visibly marked as customer memory, not policy.
- An unknown or risky question becomes a follow-up with an owner and due time; the assistant does not fill the gap with a guess.

## Why it may matter
The operator can see what the customer has been told, what evidence supports it, what changed, and what still needs a person. It joins assistant, memory, safety, and operator workflow in one trust mechanism rather than treating them as separate demo features.

## Product loop
1. Capture the enquiry and relevant customer-stated intent.
2. Check explicit fictional rules and current fictional availability.
3. Draft a response with the source attached.
4. Mark the response as verified, provisional, or awaiting a human.
5. When date, party size, weather, or policy state changes, flag affected promises as stale and create follow-up.
6. Let the operator resolve, correct, or approve the item; retain a readable history in the demo.

## UI first slice
The working demo connects Encore Guide's saved vendor conversations, inventory checks and customer preferences with owned operator follow-ups in AI Desk. A per-promise record with its source, check time and stale status is a proposed addition. The team will use the operator interviews to decide which promises are worth tracking this way. [[Product Plan|Current build and release dependencies]]

## Second wedge: maintenance and vacancy (concept)
When a raft or harness goes out of service on a full day, operators today phone each group one by one. Encore shrinks the affected departures, drafts where each displaced group should go (later round, extra round, next day with room, or refund) and, once the operator approves, moves the bookings, messages travellers and starts refunds. This is the team's own addition and fits the ledger idea: each changed promise gets a recorded reason, a message and an owner. Implemented locally; see [[Product Plan|Product plan]]. **Hypothesis:** ask operators how often equipment downtime breaks a full day and which option they reach for first.

## Validation questions
- Do operators currently lose track of what staff promised across calls and chats?
- Which changes most often make a previous answer unsafe or wrong?
- Would a source/status/owner ledger save time or reduce disputes?
- What evidence would an operator need before trusting an AI-drafted answer?
- Is onboarding-style preference memory useful, and which fields are appropriate to retain?

## Evidence status
**Hypothesis, not validated differentiation.** Validate with at least two required small-business interviews and unexpected-question demo tests. Do not claim the idea is unique in the market until competitor research supports that claim.
