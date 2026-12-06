# Product Plan

## Demo operator
**Concept.** The intended buyer is an experience-business owner. The main operator walkthrough uses a fictional rafting business in Rishikesh. A second fictional business makes vendor discovery and switching conversations demonstrable.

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

The [local demo and setup guide](../app/README.md) connects the customer storefront and operator desk through shared SQLite inventory. Travellers can filter 15 fictional experiences across five destinations, check dates and rules, confirm a demo booking and view the itemised bill. Unanswered questions retain their trip context and owner. Operators can reply, clear a booking check, correct customer memory or cancel a departure. Rules and inventory are deterministic. OpenClaw is optional for discovery. Two operator interviews and a full team rehearsal remain pending.

The local concept now includes two fictional vendor assistants. The marketplace routes a question to the selected business. Its operator manages reusable answers, alternative phrasings and experience-specific exceptions in the business answer desk. Customer questions that reach a vendor library are grouped by wording and experience.

### Customer discovery and chat · 5 December 2026

**Implemented locally.** The six additions are Landour Forest Trek, Amer Courtyard Heritage Walk, Nakki Lake Birdwatching Walk, Tehri Lake Photography Walk, Nahargarh Ridge Cycle Ride and Shivpuri Rafting Run. Each has an assigned vendor, price, age rule, meeting point and scheduled demo seats. The two rafting listings demonstrate how one activity query can lead to different vendor assistants.

The **Encore Guide** navigation tab opens a full-page conversation workspace. A traveller can start with “Find a trek”, select Landour Forest Trek and ask for departures. **Full chat** expands a conversation from an experience page. Both views share the active vendor, selected experience, history and operator replies. The floating chat remains available while browsing.

**Walkthrough recorded 5 December 2026.** In Chrome with an isolated guest database, the directory showed 15 cards. Opening Landour Forest Trek, checking seats in the floating chat, and selecting **Full chat** retained the vendor and its departure answer. “Find a trek” returned the Landour vendor card. Reloading retained the vendor and its meeting-point answer. The Guide tab and message composer were accessible at desktop width and at 375 pixels, with no horizontal page overflow. Hosted account and live channel acceptance remain separate.

“Find rafting” returned separate OkGhumo and Ridgeline cards. The Shivpuri booking form blocked a 14-year-old under its minimum age of 16 and confirmed an eligible fictional booking. Opening the protected Guide while signed out preserved `/#guide` as the return destination on the Firebase signup screen.

### Build queue and release dependencies

| State | Work item | Completion signal |
|---|---|---|
| Next · demo | Rehearse a customer changing the group size or departure before a vendor follow-up. | Capture the inventory recheck, original question, operator reply and customer-visible outcome in one run. |
| Next · evidence | Collect two anonymized operator accounts and record current handling time, missed replies and willingness to pay where disclosed. | Link notes and consent boundaries in the interview tracker. Tie pricing and launch assumptions to what operators actually said. |
| Proposed · after interviews | Add a visible source and check time to specific seat or policy answers, then mark an earlier check stale after a relevant change. | An operator can identify which promise needs a fresh check and who owns it during a demo. Full ledger scope depends on research. |
| On hold · live providers | Hosted Firebase acceptance and live WhatsApp delivery. | Verify a hosted login and invitation, then obtain provider confirmation of an opted-in template delivery for a resolved enquiry. |
| Deferred · product | A dedicated language/personalization editor, live Telegram delivery and automatic changes to confirmed bookings. | Revisit after operator feedback. Existing vendor card styling, local Telegram previews and human-reviewed amendments remain usable. |

## Vendor workspace delivery · 6 December 2026

**Implemented and pushed to main:** business-only onboarding, multiple spots, single adventures with variants, packages with at least two items, draft/publish/pause/duplicate/soft-delete actions, business details, and media/private document uploads. Additive migrations preserve legacy records and booking snapshots. See [implementation and limits](../app/README.md#business-onboarding-and-multi-service-workspace).

Dashboard UX now separates cards and controls, collapses navigation on phones, protects unsaved edits, and locks forms during saving. Customer category shortcuts appear only on the signed-in storefront. Eleven backend tests passed; live checks confirmed workspace loading and pre-filled editing. Chatbot replies remain a reported issue requiring a separate end-to-end investigation.

Next engineering work: diagnose current chat replies; verify fresh vendor logout/login and onboarding on physical phones; generate dated departures from recurring availability; complete variant/package eligibility-aware checkout. New services currently publish for discovery and enquiries, with automatic booking confirmation blocked.

## Chat booking, win-back and maintenance · 6 December 2026

**Implemented locally; push pending GitHub app access.** Details and settings are in the [app README](../app/README.md#chat-booking-with-payment).

- **Chat booking with payment.** The assistant collects group size, youngest age and weights where needed, offers only departures that fit, holds the seats, and sends a payment link only after an explicit YES. A booking exists only after the gateway reports payment, after a fresh seat check. If the departure filled up meanwhile, the operator gets a refund-or-rebook callback. Expired holds free their seats and cancel their unpaid links.
- **WhatsApp win-back.** Opted-in travellers who had an unhelpful chat get up to three single-use discount offers over about a week, by approved template, with quiet hours and STOP handling. The operator sees each sequence and coupon.
- **Maintenance and vacancy (concept, the team's own addition).** When equipment breaks, the operator reports how many units are down and for how long. Each affected departure keeps (units − down) ÷ units of its seats. Unpaid holds give way first, then the latest bookings are bumped as whole groups. The suggested plan tries a later round the same day, then an extra round the operator can run, then the next day with room, then a refund. Same-day options are allocated before next-day seats, so next-day room counts that day's own outage and groups already carried over. The operator reviews and approves the plan before any booking moves, message goes out or refund starts. Travellers get a WhatsApp update and a My trips update. Refunds go through Razorpay with an idempotency key where the traveller paid there; otherwise the operator gets a manual-refund callback.

**Validation.** On 6 December the three features were exercised end to end on a fresh local server and the maintenance card in a browser. All 61 existing backend tests passed. Two bugs found during testing were fixed: the WhatsApp reply worker crashed on its first queued message, and “book” after a paid chat booking did not start a new booking. Live Razorpay and WhatsApp template delivery still need provider setup and test-mode acceptance. Operators have not yet confirmed the maintenance plan order.

## Operator dashboard scope

The sidebar has two modules. **AI desk** includes the approved answer library, unanswered queue, callback alerts, and question directory. Callbacks and Query management use the full content area. Departure inventory is available through **Seat management**. **Seat management** shows booked and vacant seats by date for Ganga Whitewater Rafting, the legacy primary experience in the seat dashboard. Workspace manages multiple services. The storefront retains its larger demo catalogue. It supports capacity edits and departure cancellation.

Use a shared departure record for both the dashboard and chat. Clarify uncertain timing before quoting availability. An extra-seat request on an existing booking checks live capacity and can go to the operator for review. A library gap can be filled by publishing an answer, while a pending traveller still needs their own reply.

The [operator dashboard handoff](../app/README.md#operator-dashboard-handoff) identifies the files, request actions, and demo walkthrough. The local chat uses deterministic intent and phrase matching. Firebase mode supports verified accounts and vendor-scoped access. Hosted Firebase acceptance, a production model choice and automatic booking amendments remain open.

## AI Desk answer policy

AI Desk is the primary product. The operator preloads routine and unusual questions, approved replies, and alternate wording. The marketplace identifies the experience and routes to its operator’s assistant. The assistant uses the operator’s approved answer when it covers the question, including when a traveller phrases it differently.

| Source | What the assistant may answer | Rafting example |
|---|---|---|
| General knowledge | Stable definitions and general explanations that do not claim anything about this operator, its departures, or a traveller’s suitability | “What is a dry bag?” |
| Approved operator content | Business-specific inclusions, meeting instructions, policies, and clearly documented rules with the right scope | “Is lunch included in my rafting trip?” |
| Booking or inventory service | Current seats, departure status, and booking details. A confirmation requires an explicit successful booking action. | “Are there two more seats on my 9 am departure?” |
| Operator decision | Missing or conflicting information, safety exceptions, medical suitability, disputes, special arrangements, and booking amendments | “Can you make an exception for my child?” |

For mixed questions, answer the supported part and identify what still needs checking. Ask a focused clarification when the experience, departure, group size, or booking is ambiguous. When an operator decision is needed, offer a tracked follow-up. Show the operator the question and its context, and give the traveller a place to check for the reply.

Track two kinds of work in AI Desk:

- **Unanswered** tracks recurring questions without a matching approved response. Record the wording, experience, frequency, and why it could not be answered. Publishing an applicable answer closes the gap for future conversations.
- **Callbacks** tracks individual customer requests with an owner and status. A private reply resolves that traveller’s question. The operator can separately approve a reusable answer.

Future LLM implementation should interpret intent and paraphrases, retrieve relevant operator-approved content, and phrase grounded responses. Availability, eligibility, and booking outcomes remain controlled by explicit data and rules. General answers should leave the unanswered queue free for operator-specific gaps. The current demo uses local deterministic intent handling and phrase matching.

### Operator tab workflows implemented in the local demo

The vendor workspace keeps individual answer-library exchanges and gives the operator a queue of open and resolved callbacks. Published age and meeting-point changes feed back into the customer experience. The channel control switches between approved library replies and operator follow-up. Each submitted follow-up inherits the configured queue owner.

The operator overview measures distinct chatbot visitors, total enquiries, and enquiries answered automatically. Each repeated enquiry counts toward volume. Automation counts the reply outcome when asked, so publishing an answer later does not retroactively resolve a missed enquiry. A direct reply is a proxy for resolution, without a customer satisfaction signal.

Dashboard combines business-wide chatbot totals with the callback queue. Callbacks shows unanswered questions, saved drafts, cancelled-departure follow-ups and booking checks. The vendor can reply by text in the customer chat, record a call outcome or finish a pending answer. Customers can share their linked number for a call about one enquiry.

### Operator review and reply delivery

For signed-in customer enquiries, each submitted answer or changed answer queues an email with a link to that enquiry. Channels shows relay status. Live delivery requires a verified account email and a configured SMTP sender.

Submitting a vendor answer updates the original customer conversation even if a booking check is still open. Drafts stay private. The operator owns the booking check until they explicitly clear it. Publishing a reusable FAQ affects future enquiries.

The four Query management tabs are **Unanswered**, **Answer library**, **Question workshop**, and **Handoff routing**. Handoff routing sets the owner for new follow-ups. Question workshop groups saved and incoming questions by wording and experience. The directory shows published and paused answers, private traveller replies and outstanding enquiries. Suggested prompts appear separately below the directory. Suggestions use local rules and require an operator-authored answer. Channels supports opted-in WhatsApp and Telegram delivery simulations, with a durable local outbox and customer-side notification preview. Live messaging requires provider connections and recipient verification.

Operators can pause library replies, workshop prompts, individual answer publication, each simulated reply channel, and departure sales. A paused departure keeps existing bookings and blocks new confirmations. Required eligibility checks and outstanding booking holds stay enforced. Protected gateway mode binds operator actions to an assigned vendor and traveller data to the gateway session. Live identity and messaging services require deployment configuration.

Operators can add a custom business rule under **Business rules**, or a custom question and approved reply under **Query management**. Each entry supports alternative question wordings, experience scope, and a publish switch. Published rules supply policy text for matching enquiries. Eligibility and seat checks still use the structured rules and inventory.

Encore is the customer-facing marketplace assistant. An activity enquiry lists matching experiences with their vendor and personalized assistant name. Selecting a listing carries its experience into the vendor chat for policy and seat questions.
Vendor cards now display the operator’s saved theme, avatar and bot name. The local OpenClaw discovery agent classifies the activity, while the storefront supplies listings and checks the selected departure inventory.


### Account, vendor conversation and resolution handoff

The account-enabled storefront links an email/password identity and verified mobile number through Firebase Authentication. The server keys traveller records to the verified UID. Vendors use a separate signup path, verify both contacts and redeem an email-bound invitation for one business. Existing operator claims also scope dashboard access. The login phone number is eligible for a WhatsApp update only when the traveller selects that channel for the enquiry.

The Encore storefront uses the earlier Bucketlistt layout with activity shortcuts, a full-width banner and a destination rail ahead of featured experiences. Its palette uses orange and warm cream. Both views share the verified account in the same browser profile on the same origin. Hosted vendor access requires an invitation. The local evaluator flow uses an emulator email/password account and offers the fictional OkGhumo workspace. The storefront, signup and operator dashboard share a top bar of circular category photos. Each opens its category’s experience listings. Its wordmark uses Climate Crisis at YEAR 1979. Encore Guide opens a saved conversation for each selected vendor. Switching vendors, including a return visit, offers the traveller a preview of their last question and a choice to copy it. The receiving vendor checks its own slots and rules. Unanswered questions are owned by the operator and carry a same-day follow-up deadline in India. A submitted answer appears in the traveller’s vendor conversation and My trips. For opted-in WhatsApp enquiries the worker uses an approved template naming the vendor. Its Open chat button takes the customer to that enquiry on the website, through sign-in when needed. Signed status events update the Channels view.

**Validation status.** Local browser checks exercised linked email and phone verification, returning login, customer/operator isolation, saved vendor tabs, copying a question and an operator resolution. A simulated provider exercised the WhatsApp worker, duplicate prevention and webhook status reporting. Live acceptance requires a configured Firebase project, authorized domain, WhatsApp Business sender and approved template. Operator response times still require operational validation. See [setup and demo instructions](../app/README.md#firebase-signup).

On 5 December 2026 a mobile-browser check covered accepting and declining the transfer, both vendors answering the same food question differently, a dashboard reply and persistence after reload. The local OpenClaw gateway classified an indirect whitewater enquiry as rafting. Signed synthetic WhatsApp events exercised inbound replies, duplicate suppression and operator handoff with a simulated sender. Hosted signup and delivery to a real handset still need provider configuration.

### Experience rules

Operators can publish an age range, a health policy, required equipment and a meeting point per experience. The storefront shows the approved wording. When an upper age limit exists, group bookings require the oldest guest’s age as well as the youngest’s. The booking service rechecks both limits before confirmation. Individual medical eligibility questions belong with the operator.

For the demo, single and package listings share a one-page manual form with four fields: name, price per guest, availability and policy. Both publish as enquiry listings. The operator dashboard and traveller chat retain their separate AI Desk functions.

Encore recommendation cards open the selected listing. Its embedded chat uses the owning operator’s bot profile, answer library and departure inventory.
