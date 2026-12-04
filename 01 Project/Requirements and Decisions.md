# Requirements and Decisions

## Challenge requirements
- [ ] Working enquiry assistant for one fictional adventure operator.
- [ ] Answers based on that operator's own activities, slots, and rules.
- [ ] Does not promise unavailable slots and correctly says no when rules prohibit an activity.
- [ ] Customer memory persists and updates as intent changes.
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
| Primary user | Open | Validate through interviews |
| Adventure/operator | Open | Choose narrow, demonstrable rules |
| Implementation stack | Open | Prefer free/local; avoid unverified metered APIs |
| Agent model | Open | No verified unlimited/credit-free model chosen |
| Pricing | Open | Validate before making a claim |

## Risks to demonstrate handling
- Unsafe eligibility or age/weight question → answer only from explicit rules; otherwise hand off.
- Unavailable/cancelled slot → do not confirm; offer verified alternatives or human follow-up.
- Group size changes → update remembered party size and reconfirm availability.
- Unknown question → mark unresolved and create operator follow-up.
- Ambiguous customer identity → avoid merging records without a reliable fictional identifier.
