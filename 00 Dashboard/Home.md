# Encore project dashboard

**Updated 6 December 2026.** The Encore storefront and operator desk are available locally. Chat booking with payment links, WhatsApp win-back offers and the maintenance and vacancy module were added on 6 December. The bet card submission and final PPT instructions are pending.

## Start here
- [Encore storefront, operator desk and demo walkthrough](../app/README.md)
- [Customer and vendor signup, invitations and WhatsApp setup](../app/README.md#firebase-signup)
- [Operator dashboard handoff](../app/README.md#operator-dashboard-handoff)
- [Chat booking with payment](../app/README.md#chat-booking-with-payment)
- [Maintenance and vacancy](../app/README.md#maintenance-and-vacancy)
- [WhatsApp win-back offers](../app/README.md#whatsapp-win-back-offers)
- [[../01 Project/Team Context|Shared team context]]
- [[../01 Project/Project Brief|Project brief]]
- [[../01 Project/Requirements and Decisions|Requirements and decisions]]
- [[../01 Project/Sources and Evidence|Sources and evidence]]
- [[../02 Research/Interview Tracker|Interview tracker]]
- [[../03 Product/Product Plan|Product plan]]
- [[../03 Product/Differentiation|Product wedge: Saturday Promise Ledger]]
- [[../04 Submission/Submission Checklist|Submission checklist]]

## Working in the local demo

| Area | What the team can show |
|---|---|
| Customer discovery | Browse 15 fictional experiences in five destinations. Open Encore Guide from the navigation, select a vendor card, and continue the same conversation from an experience page or the full-page chat. |
| Operator AI Desk | Open Callbacks to find unanswered questions, drafts and booking checks. Record a call, reply in chat or submit a saved answer. Open the answer in the original customer chat from My trips or the simulated WhatsApp notification. |
| Seats and booking | Check a departure against shared inventory, apply its age rule, confirm a fictional booking and view the bill. The operator seat dashboard focuses on one primary experience per workspace. |
| Chat booking and payment | In a vendor chat (web or WhatsApp) say “book”. The assistant lists only departures that fit the group, holds the seats for 20 minutes, quotes the exact total and sends a payment link only after an explicit YES. The booking is created when the gateway reports the link paid. Razorpay Payment Links when keys are set, a demo pay page otherwise. |
| Maintenance and vacancy | In Seat management, report equipment out of service (for example 1 of 4 rafts on Saturday). Affected departures shrink right away (32 → 24 seats). Encore drafts a plan for each displaced group: a later round, an extra round, the next day with room (counting that day's own outage and carried-over groups) or a refund. Nothing moves until the operator approves. Approval moves bookings, sends WhatsApp and My trips updates, and refunds through Razorpay where the traveller paid there. **Concept:** the team's own addition, to be validated with operators. |
| WhatsApp win-back | A traveller who opted in and had an unhelpful chat gets up to three single-use discount offers by WhatsApp template, with quiet hours, a weekly cap and STOP to opt out. |
| Accounts and notifications | Signup requires hosted Firebase with verified email and phone. The guest preview runs on port 8787. The Firebase emulator on port 8796 supports fictional account signup and vendor onboarding. Hosted signup and vendor activation await live verification. Signed WhatsApp enquiries, vendor answers, operator replies and delivery tracking passed local provider simulations. A mobile browser check verified the question-sharing popup on first and repeat vendor switches. |

[Open the guest storefront](http://127.0.0.1:8787/) · [Open Encore Guide](http://127.0.0.1:8787/#guide) · [Open AI Desk](http://127.0.0.1:8787/business.html)

## Vendor onboarding update

[Vendor A, B and C demo emails and passwords](Vendor%20Demo%20Logins.md)

Vendor A (Gulabi Sky Balloons), Vendor B (Tapovan River Runners) and Vendor C (Blue Horizon Skydive) have separate [local vendor logins](http://127.0.0.1:8796/account.html?role=vendor&mode=signin) and two fictional spots each. Their storefront shop names are Vendor A, Vendor B and Vendor C. All four activities are visible for enquiries. Vendor A and Vendor C show their pending onboarding status. [[../01 Project/Sources and Evidence|Mock onboarding source]]

Each demo shop starts with three unanswered traveller questions and two enquiries the vendor has already answered. In **Query management**, use **Unanswered** for incoming questions, **Answer library** for reusable replies, **Question workshop** for the full directory, and **Handoff routing** to assign future follow-ups. Vendor B’s directory includes the answered route-duration comparison and an open question about the price difference.

Business-only onboarding now opens Workspace with a skippable first-service empty state. Vendors can manage multiple spots, single adventures/variants and multi-activity packages; upload private documents and public media; and edit/filter/duplicate/pause/soft-delete services. Additive migrations preserve existing data. Eleven backend tests and JavaScript syntax checks pass; the package editor was inspected at mobile width. [Setup, migration, validation and limits](../app/README.md#business-onboarding-and-multi-service-workspace). New services publish immediately and accept enquiries; full eligibility-aware checkout and generated departure inventory remain unfinished.

## Latest verification and repository status

On 6 December, all 11 workspace backend tests passed. Live browser checks confirmed that Dashboard loads, Workspace displays the saved service, and Edit opens with persisted details; no console errors were reported. Dashboard layouts were checked at 390px and 1024px without horizontal page overflow. These checks do not establish that chatbot replies currently work; the user reported that chat is not working, and a fresh end-to-end chat check remains open.

The customer adventure shortcuts (`nav#shortcuts`) are absent from business and account pages. On the storefront they appear only after sign-in. The vendor sidebar remains available, with a collapsed menu on phones. Cards and actions have distinct surfaces, and editors protect unsaved changes and lock controls during saving.

Implementation commit [`ba6fe97`](https://github.com/RAMBO-LC/JAMMIE-UPSTART/commit/ba6fe97) was pushed to `main` using `kramcode08`. GitHub confirmed existing write access; no collaborator permissions were changed. Local vendor databases and backups were excluded.

### Booking, win-back and maintenance · 6 December

Rebased onto the hosted-demo commits on `main` (`d43be2f`) with no conflicts. On a fresh local server: storefront booking and the minimum-age refusal, chat booking through to a paid booking, win-back opt-in and scheduling, and maintenance from reporting downtime through plan approval and restoring seats all worked. A browser run of the maintenance card in Seat management showed no console errors and no horizontal overflow at 390px. A simulated day with 12 sold-out rounds and 1 of 4 rafts down moved 3 groups to an extra round and 9 to the next day without overfilling it. All 61 existing backend tests passed.

Fixed while testing: the WhatsApp reply worker crashed on its first queued message (it read a database column that does not exist), so no WhatsApp replies were being sent. Saying “book” after a paid chat booking repeated the old confirmation instead of starting a new booking.

The Vercel deployment uses a stateless placeholder API (`app/api/index.py`), so chat booking, win-back and maintenance work only on the full server (`python3 server.py`).

## Next work

1. **Research team** — complete two booking-operator interviews. Capture a missed enquiry, who owned the promised reply, and when the customer heard back. The tracker currently has two empty entries. [[../02 Research/Interview Tracker|Interview tracker]]
2. **Product and engineering** — rehearse one continuous scenario from vendor discovery to an operator reply. Include a changed group size, an unavailable departure and an unexpected question. Record which checks pass and where context is lost. [[../03 Product/Product Plan|Demo scenarios and build queue]]
3. **Business and submission** — draft the first-20-operators acquisition plan, measure model calls per served traveller, and compare costs with the proposed subscription. Prepare the 30–45 second adventure reel. [[../04 Submission/Submission Checklist|Submission checklist]]

## On hold

| Item | What would unblock it |
|---|---|
| Live Firebase and WhatsApp acceptance | Configure the hosted Firebase project and authorized domain. Connect a WhatsApp Business sender and an approved answer template with an Open chat URL button. Verify handset delivery and that the link opens the correct enquiry after sign-in. |
| Live Telegram, additional languages and a dedicated personalization editor | Revisit after the core customer-to-operator flow has been validated. Telegram currently has a local preview. Vendor name, avatar and card theme already identify the assistant. |
| Full Saturday Promise Ledger | Validate with operators whether exposing the source, age and owner of each promise helps them resolve a real missed enquiry. [[../03 Product/Differentiation|Differentiation hypothesis]] |
| Live payments and refunds | Add Razorpay keys and a webhook secret, subscribe the webhook to `payment_link.*` and `refund.*` events, and test a payment and a refund in Razorpay test mode. |
| Maintenance WhatsApp updates outside the 24-hour window | Get a utility template approved (body `Booking update from {{1}}: {{2}}`) and set `MAINTENANCE_TEMPLATE`. |
| Maintenance and vacancy validation | Ask operators how they handle a breakdown today and whether they would add extra rounds, delay or move groups to the next day in that order. |
| Final submission | Obtain the PPT, format, deadline and submission channel. Bet card submission is still pending. [[../04 Submission/Submission Context|Submission context]] |

## Guardrails
Use fictional operator data, activities, slots, and rules. Never include real phone numbers or payments. Treat concepts as concepts. Record voice only with consent. Keep API keys out of the frontend.

## Cost-conscious setup
Use the vault as a local-first Markdown knowledge base. Prefer free/open-source tools and local runtimes. Do not assume that a cloud model or agent is unlimited or credit-free; check its limits and pricing before use. See [[../AGENTS|Agent guide]].
