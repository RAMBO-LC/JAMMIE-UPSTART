# Product Plan

## Demo operator
**Concept — fictional rafting operator in Rishikesh.** No real business, contact details, bookings, or payments.

## Product wedge
See [[Differentiation]] for the proposed **Saturday Promise Ledger**: evidence, freshness, status, and owner attached to each customer-facing claim. This is a hypothesis to validate.

## Thin vertical slice
1. Customer asks about an activity/date/group.
2. Assistant checks a small explicit fictional catalog, availability table, and eligibility rules.
3. Assistant answers only supported questions; uncertain policy/safety/availability becomes a human follow-up.
4. Customer changes date or party size; the memory record updates visibly.
5. Operator dashboard lists conversation, current intent, confirmed facts, unresolved question, and next action.

## Demo scenarios
- Out-of-hours missed enquiry creates a callback item.
- Three enquiries arrive while staff are busy; queue remains visible.
- A 14-year-old asks about bungee; assistant follows the fictional rule and refuses/escalates correctly.
- Party size changes from 6 to 9; recheck availability before making a promise.
- A river/weather cancellation invalidates the slot; assistant offers only verified alternatives and marks affected customers for follow-up.
- Repeat customer returns; assistant recalls and updates preferences.

## Architecture and cost
- Preferred direction: static/local demo with deterministic rules/data first; optional model only for phrasing or intent extraction after cost and privacy review.
- Do not select a supposedly unlimited hosted model without checking terms, quotas, and credit implications.
- No keys in browser code. Any required secret belongs in a local/server-side environment and should not be committed.

## Build status
Frontend first slice started in `app/` as dependency-light HTML/CSS/JS. It uses fictional data and includes a queue, conversation, customer memory, promise statuses, and human follow-up. Interaction is currently a visual prototype; navigation and new-enquiry actions are not fully implemented. Update when the PPT clarifies submission needs and the team chooses a stack.
