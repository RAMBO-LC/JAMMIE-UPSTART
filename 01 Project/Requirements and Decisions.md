# Requirements and Decisions

## Challenge requirements

As of 5 December 2026, checked items have a working local implementation. Full scenario rehearsal and submission acceptance are tracked separately.

- [x] Working enquiry assistant for one fictional adventure operator.
- [x] Answers based on that operator's own activities, slots, and rules.
- [ ] Does not promise unavailable slots and correctly says no when rules prohibit an activity.
- [x] Customer memory persists and updates as intent changes.
- [ ] Operator screen surfaces each enquiry, promises, open items, and follow-ups.
- [ ] Prepare for unexpected questions from a tester.
- [ ] Speak with at least two small-business booking workers/operators.
- [ ] Business case covers customer, AI/human boundary, pricing, first 20 operators, and risks.
- [ ] Produce a 30–45 second customer-facing adventure reel tagging `@bucketlistt`.

## Safety and data constraints
- [ ] Fictional operator, activities, availability, and sample data only.
- [ ] No real phone numbers or payment data.
- [ ] Label imagined product details as concepts.
- [ ] Obtain consent before recording any voice.
- [ ] Keep API keys out of frontend code.

## Team decisions
| Decision | State | Rationale / evidence |
|---|---|---|
| Company | Chosen: Bucketlistt | User selection |
| Buyer and users | Experience-business owner buys AI Desk. Travellers use Encore Guide, and operators answer escalations. | Team direction. Demand is awaiting interview evidence. |
| Demo scope | One primary experience per operator workspace. Rafting is the lead example. The storefront has two fictional operators and 15 listings. | A shared catalogue supports discovery, vendor selection and real inventory checks against fictional slots. |
| Implementation stack | HTML, CSS and JavaScript storefront and desk, Python API, SQLite, optional Firebase Authentication | Local guest and Firebase emulator previews. See [setup](../app/README.md). |
| Agent model | Deterministic rules and inventory with optional OpenClaw discovery | Hosted model, provider and cost ceiling remain open. |
| Pricing | Hypothesis of ₹1,000 per operator per month plus ₹100 per served customer | Define a billable customer, measure API usage and validate willingness to pay. |

## Risks to demonstrate handling
- Unsafe eligibility or age/weight question → answer only from explicit rules; otherwise hand off.
- Unavailable/cancelled slot → do not confirm; offer verified alternatives or human follow-up.
- Group size changes → update remembered party size and reconfirm availability.
- Unknown question → mark unresolved and create operator follow-up.
- Ambiguous customer identity → avoid merging records without a reliable fictional identifier.
