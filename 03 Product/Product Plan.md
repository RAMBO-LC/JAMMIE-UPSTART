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

The [local demo and setup guide](../app/README.md) connects the customer storefront and operator desk through shared SQLite inventory. Travellers can filter eight fictional experiences, check dates and rules, confirm a demo booking and view the itemised bill. Unanswered questions retain their trip context and owner. Operators can reply, clear a booking check, correct customer memory or cancel a departure. The chat currently uses deterministic intents. Operator interviews and scenario testing remain pending.

The local concept now includes two fictional vendor assistants. The marketplace routes a question to the selected business. Its operator manages reusable answers, alternative phrasings and experience-specific exceptions in the business answer desk. Customer questions that reach a vendor library are grouped by wording and experience.
