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
| Demo scope | One vendor account owns multiple spots and single/package services. Legacy seat management still uses one primary experience. The seeded storefront has two fictional operators and 15 listings, alongside vendor-authored services. | A shared catalogue supports discovery, vendor selection and real inventory checks against fictional slots. |
| Implementation stack | HTML, CSS and JavaScript storefront and desk, Python API, SQLite, optional Firebase Authentication | Local guest and Firebase emulator previews. See [setup](../app/README.md). |
| Agent model | Deterministic rules and inventory with optional OpenClaw discovery | Hosted model, provider and cost ceiling remain open. |
| Online payment | Razorpay Payment Links, created only after the traveller's explicit YES; booking confirmed by signed webhook. A demo pay page stands in when no keys are set. No stored cards or mandates. | Keeps card data off Encore. Live keys and test-mode acceptance pending. |
| Equipment downtime | Capacity drops in proportion to units down. Encore suggests a later round, an extra round, the next day or a refund for each displaced group, and the operator approves before anything changes. | Team's own concept from the rafting example (1 of 4 rafts down on a sold-out Saturday). Plan order to be validated with operators. |
| Pricing | Hypothesis of ₹1,000 per operator per month plus ₹100 per served customer | Define a billable customer, measure API usage and validate willingness to pay. |

## Risks to demonstrate handling
- Unsafe eligibility or age/weight question → answer only from explicit rules; otherwise hand off.
- Unavailable/cancelled slot → do not confirm; offer verified alternatives or human follow-up.
- Group size changes → update remembered party size and reconfirm availability.
- Unknown question → mark unresolved and create operator follow-up.
- Ambiguous customer identity → avoid merging records without a reliable fictional identifier.


## Vendor workspace acceptance · 6 December 2026

- Implemented: business-only registration; skippable first-service prompt; multiple spots, singles and packages; separate lists; pre-filled editing; server-side ownership; incomplete drafts; submission validation; soft deletion and booking snapshots.
- Publishing decision: no admin review exists, so Submit publishes immediately. No payout mechanism exists; bank details are not collected.
- Navigation decision: customer adventure shortcuts only on the signed-in storefront, never on vendor business or account pages. Vendor module navigation remains available.
- Verified: 11 backend tests passed, live workspace and editor loaded without console errors, responsive checks at 390px/1024px, and unsaved-edit cancellation preserved input.
- Pending: full fresh-account logout/login and physical-phone acceptance; current chatbot reply diagnosis; complete eligibility-aware checkout and generated departure inventory. Earlier assistant walkthroughs are historical evidence, not confirmation of current chat health.
- Delivery: implementation commit `ba6fe97` pushed to `main`; repository write access already existed for `kramcode08`.


## Booking, win-back and maintenance acceptance · 6 December 2026

- Implemented: chat booking with seat holds and payment links; WhatsApp win-back offers; maintenance and vacancy with operator-approved reallocation, WhatsApp and My trips updates, and Razorpay refunds.
- Verified locally: end-to-end API runs of each feature on a fresh server, a browser run of the maintenance card, and all 61 existing backend tests.
- Fixed: WhatsApp reply worker crash on the first queued message; repeat “book” after a paid chat booking.
- Pending: Razorpay test-mode payment and refund, an approved WhatsApp utility template for maintenance updates, operator validation of the maintenance plan order, and the push to `main` once the Claude GitHub app is installed on the repository.
