# Encore storefront and operator desk

From this directory, run `python3 server.py` and open [the customer storefront](http://127.0.0.1:8787/). The footer links to the [operator dashboard](http://127.0.0.1:8787/business.html). To use another port, pass it after the script name. Both views use the same local SQLite database. Opening index.html directly does not start the booking service.

## Demo walkthrough

1. Choose Rishikesh, then Ganga Whitewater Rafting. Pick a date and enter the group size and youngest age. Change from two guests to nine to see the availability check. Change the age to 14 to see the fictional minimum-age rule.
2. Open the booking desk. Try “check slots”, “4 people”, “remember that I prefer mornings”, or “show my bills”. Booking through chat opens the review form for an explicit confirmation.
3. Ask “Can the crew arrange a private pickup?”. The desk opens an owned follow-up immediately. The experience, selected departure, group size and question travel together. The traveller can browse other activities while the operator checks.
4. In a second tab, open AI desk → Follow-ups. Write a reply and choose whether to clear the booking check. The reply appears in the open vendor conversation and My trips. A cleared check still requires sufficient seats and an eligible group.
5. Confirm an eligible booking and open its bill in My trips. In the operator desk, cancel that departure. Refresh My trips to see the cancelled booking and its owned follow-up.

## Encore Guide and experience discovery

Open [Encore Guide](http://127.0.0.1:8787/#guide) from the navigation. Ask “Find a trek”, choose Landour Forest Trek and select **Check slots**. Ask “Find rafting” in the Encore Guide thread to compare the two rafting vendors. Use **Your conversations** to return to a vendor. From a listing, **Ask about this experience** opens its assistant and **Full chat** continues the same thread in the dedicated tab.

The [experience directory](http://127.0.0.1:8787/#explore) also includes heritage walking, birdwatching, photography and cycling. Each listing has its own structured rules, vendor and departures in the shared catalogue. The four new Wikimedia landscape images are resized WebP copies. Their detail pages credit the photographers and link to the original files and licenses. See the [source register](../01%20Project/Sources%20and%20Evidence.md).

## Data and boundaries

Five fictional operators share a catalogue of 19 sample experiences in five destinations. Prices, capacity, age limits and meeting points come from the demo fixtures. The server creates four upcoming dates on startup. Booking confirmation rechecks inventory, outstanding operator checks and age inside a single SQLite transaction. Operator replies, bookings and corrected preferences persist across server restarts. The server stores transcripts and current enquiry details by traveller and vendor. In the Encore chat, try “tomorrow instead” and “and for 7 people?” to recheck the current activity. Changing from camping to “rafting only” starts fresh trip details. Refresh to resume the conversation. “Clear chat memory” clears that conversation and its saved trip details. Bookings and operator enquiries remain in My trips. “Ask a previous question” lets the traveller choose the exact question to send to another vendor. Guest mode uses a browser-specific synthetic identity. Firebase mode uses a verified account across browsers. Availability and eligibility use deterministic checks. The configured Groq model (`openai/gpt-oss-120b` by default) interprets discovery requests and vendor replies. Encore is no longer local-only for AI: chat messages and the trip/catalogue context sent with them go to Groq, so use mock data only. Bookings are fictional.

Guest demo mode opens the OkGhumo operator console on loopback. Use Firebase mode to exercise customer and vendor access controls. To start with fresh fictional records, stop the server, move `.demo.sqlite3` to a backup filename, clear this origin’s browser storage, and restart.

The visual reference is the supplied Bucketlistt homepage capture from 5 December 2026. Destination and experience photography excerpts come from that capture. The hero photograph comes from the public Bucketlistt homepage. The Encore storefront uses the earlier Bucketlistt layout with a photo category bar, full-width photo banner and destination rail. Orange accents and cream surfaces carry the Encore palette. The storefront, account pages and operator dashboard share the same category bar. Select a photo or label to open its experience listings. These assets are included as local visual references for the team’s prototype. Production use would need independently cleared imagery and branding.

## Groq vendor assistants and Encore Guide

Splash Bungy (bungee), River Rocks Adventure (rafting and camping) and Why Not Fly (paragliding) use explicitly **mock** catalogues. Their rates, weight limits, inclusions, seats and rules are demonstration fixtures. Choose a listing in Encore Guide and select **Talk to their bot**. Try “rate kya hai?”, “ab 4 log”, “my weight is 72 kg” and “change my booking”.

Chat messages and the current trip/catalogue context sent with them are transmitted to Groq's OpenAI-compatible API (`https://api.groq.com/openai/v1`). Use **mock data only** — never enter real customer names, phone numbers, medical details or payment info. The server reads `GROQ_API_KEY` from the environment or the git-ignored `app/.env` file, and never sends it to the browser. Configure these environment variables on the **Encore server**:

| Setting | Default |
|---|---|
| `GROQ_API_KEY` | Required for live Groq calls (set in `app/.env` or environment). When unset, the server falls back to offline rules. |
| `ENCORE_GROQ_ENDPOINT` | `https://api.groq.com/openai/v1`. An empty value selects offline rules. |
| `ENCORE_GROQ_MODEL` | `openai/gpt-oss-120b`. Any available Groq chat model supporting strict JSON Schema output. |
| `ENCORE_GROQ_TIMEOUT` | 25 seconds, configurable from 0.1 to 30. |

Start `python3 server.py` from `app/`. Vendor replies and Encore Guide discovery use strict JSON Schema with an 800-token completion limit (`reasoning_effort: "low"` for `openai/gpt-oss` models). Each request contains one question and the facts for that turn. Missing API key, HTTP 429 rate limits, timeouts or invalid answers fall back automatically to server rules or a human follow-up.

The existing `vendor-answer` response now includes `decision` with `intent`, `answer`, `facts_used`, `escalate` and `reason`, plus `source` (`model` or `rules`) and `fallback` (`true` when a model call was attempted and fell back). Only relevant vendor facts and the current question enter the prompt. The server accepts complete approved statements, re-reads inventory after inference, and owns all mutations. Medical, weather, refund, dispute, exception and transfer requests go to staff. Group size, stated weight and saved preferences are keyed by traveller and vendor. A traveller may explicitly re-ask a previous question at another vendor. The new vendor receives only the selected text.

Booking requires the traveller to confirm on the review form. For weight-limited mock experiences the form requires one weight per guest. Capacity, sales state, holds, age and any applicable weight rule are rechecked in the booking transaction.

Run `python3 -m unittest -v test_vendor_assistant` from `app/` for isolated SQLite/HTTP regression and simulated-runner cases. No external API key or network access is needed for this suite.

In the guide or a vendor chat, try **Akshay Kumar meme**, **3 Idiots ka meme bhejo**, **Baburao GIF**, or **filmy meme dikhao**. New reactions use credited GIPHY clips with original Hinglish captions. The chat adds a topic-specific emoji to simple price, food, duration and meeting-point answers. A short joke and occasional matching film reaction follow the verified facts. Operational and human-review replies use plain text. Animation needs internet access. The caption and source remain available if a clip fails to load, and reduced-motion mode displays the caption. Earlier messages keep their local illustrated GIFs.

Run `python3 app/tests/live_vendor_api.py` from the repository root to check the 36 supplied queries and 6 supplemental cases through the storefront API against Groq (paced to respect rate limits). The harness uses temporary mock inventory and checks all five operator dashboards. A fixture that requires an unpublished policy can fail while the assistant correctly assigns it to staff.

## Vendor assistants

Open [Business answer desk](http://127.0.0.1:8787/business.html) to open the single OkGhumo operator workspace. Publish or pause a question, its alternative phrasings and the approved reply. Each vendor has a separate library. An experience-specific reply takes precedence over a business-wide reply. Customer questions reaching the library appear with a frequency count and can be used to prepare a new answer.

On the storefront, ask “Will food be available?” and choose OkGhumo or Ridgeline Adventures. The marketplace passes the question to that business. Opening chat on an experience selects its vendor directly. A conservative local phrase matcher handles wording variants. Missing or ambiguous answers create an owned follow-up. Firebase mode limits dashboard access to the signed-in operator’s assigned workspace.

## Operator dashboard handoff

Open [Operator dashboard](http://127.0.0.1:8787/business.html). Run from the local server so the dashboard and storefront share the same database.

| Module | Operator workflow | Customer effect |
|---|---|---|
| AI desk | Review traveller reports, publish scoped answers, and handle follow-ups. | Customers see the selected vendor’s assistant in chat and receive its approved responses. |
| Seat management | See booked and vacant seats by date for the single rafting experience. Edit total capacity or cancel a departure. | The assistant reads fresh inventory on each seat enquiry. Cancellation removes the departure from availability and creates follow-ups for affected bookings. |

**Unanswered** shows questions with no currently matching published answer. **History** retains the counts of matched and unmatched responses. **Follow-ups** shows individual requests sent to the operator and affected bookings after cancellation. A private reply reaches My trips. Publishing a reusable answer can close a library gap while the individual follow-up stays visible until handled.

### Implementation map

- `business.html`, `business.css`, `business.js` own the two-module dashboard.
- `vendor_desk.py` owns per-vendor profiles and answer coverage. `vendor-answer` records outcome counts. Earlier counts without recorded outcomes display as unknown.
- `server.py` owns the SQLite departure, confirmed booking, and follow-up records. The operator reads scoped inventory through `vendor-desk` and writes via `set-capacity` and `cancel-slot`. Capacity cannot fall below confirmed seats. Booking confirmation rechecks inventory in a write transaction.
- `app.js` displays vendor identity, routes availability to inventory, and asks for a concrete departure when it cannot resolve a date or time. Extra seats on a confirmed booking can be sent to the operator for review.

### Demo walkthrough for the next builder

1. Open Business rules, publish the rafting meeting point, then ask “meeting point” in chat on the rafting experience.
2. Ask a novel question. Check Unanswered. Find the automatically created ticket in Follow-ups. Publish a reusable answer, then verify the question moves out of Unanswered. Reply privately and view it in My trips.
3. Edit capacity on the selected rafting departure and ask “How many seats are left?” again. Confirm a demo booking, ask about adding seats, and check the operator follow-up. Cancel the departure and check its status and affected booking.

Dashboard shows callback requests with pending work first, queue totals, and frequent unanswered questions. Report groups recorded questions by demo traveller. Expand a traveller for the transcript, current outcome, next action and links to reply or prepare a reusable answer. Search the wording, filter by resolution, or download the visible rows as CSV. A booking hold keeps the enquiry open until the operator clears it. Existing Conversations bookmarks open Report. Older traffic remains in aggregate History. Callbacks supports search, status filters, customer replies, and clearing a booking hold.

Business rules publishes the minimum age and meeting point used by the storefront. Channels controls whether the operator’s published library replies automatically. Handoff & alerts assigns an owner to future follow-ups and shows outstanding enquiries. Alerts are local dashboard items. Restart the Python server after upgrading to apply the additive SQLite migration.

Dashboard shows business-wide cumulative chatbot activity above the rafting work queue. Customers are distinct demo browser identities that sent a message. Total queries combines historical answer-library hits with newly recorded built-in enquiries. Answered without a human counts direct automated answers at the time of asking. Greetings and handoff confirmations do not increase query volume. A clarification or offered handoff counts as a query only. Earlier built-in messages and visitors without a recorded identity cannot be reconstructed.

In Channels, enable WhatsApp or Telegram and save. On the rafting storefront, choose the demo channel in chat before asking. Automated answers and resolved operator replies enter the local outbox. The open customer storefront displays a simulated notification. For live operator-resolution messages, configure the WhatsApp worker below. Telegram and instant chatbot replies use the local preview.

Question workshop collects missing reusable answers by frequency and proposes local experience-based prompts for operator approval. Personal safety decisions, disputes, exceptions and booking changes go to Callbacks. A generic question can become a published answer while its original traveller still awaits a personal reply.

### Dashboard switches

Workspace controls and Channels share the same saved settings for library replies and each messaging channel. Open Workspace controls under Run to manage workshop suggestions. Turning off suggestions preserves incoming questions. The answer editor publishes or pauses individual answers when saved. Seat management can pause sales for one departure and resume them later. Existing bookings keep their seats. The server checks sales status again during confirmation.

### Protected gateway mode

The default command starts the fictional loopback demo. A deployment behind an authenticated HTTPS gateway can set `AIDEX_MODE=gateway`, `AIDEX_DB` to a writable persistent SQLite file, and `AIDEX_GATEWAY_KEY` to a high-entropy shared secret of at least 32 characters. Restart the service after configuration. Use a separate database from the demo.

The gateway must authenticate operator sessions, establish a stable pseudonymous traveller session, strip incoming client-supplied identity headers, and inject `X-Aidex-Gateway-Key`, `X-Aidex-Visitor` and, for authorized operators only, `X-Aidex-Operator` (the assigned vendor ID). Serve both UI and API on the same origin. Keep the backend private. Protected mode rejects untrusted requests, scopes operator actions to the assigned vendor, derives customer identity from the gateway and disables the legacy all-business view. The local prototype uses fictional inventory and browser-originated chat telemetry. Public release requires an actual gateway, managed process, backups and verified delivery integrations.

Operators can add a custom business rule under **Business rules**, or a custom question and approved reply under **Query management**. Each entry supports alternative question wordings, experience scope, and a publish switch. Published rules supply policy text for matching enquiries. Eligibility and seat checks still use the structured rules and inventory.

Open Encore on the customer storefront, ask “I want to do bungee jumping”, pick a vendor card and ask “What slots are available?” Cards show the vendor, bot name, avatar, and listing. Operators edit the card under Workspace controls.

Encore Guide and the vendor assistants use the same Groq endpoint and model settings above. Guide searches return catalogue categories. Vendor chats use the selected operator’s approved facts and live inventory. Replies show the model ID when the server accepts Groq’s result. Literal category search and vendor rules also work offline or on fallback.

## Firebase signup

Create an account with email and password, verify the email link, and link a mobile number with an SMS code. Returning travellers sign in with email and password. Open the storefront and operator dashboard at the same site address and port in the same browser profile to share a sign-in. Account creation grants customer access. On the Vendor signup tab the verified user activates their assigned workspace with a single-use invitation issued for the same email address. Invitations expire after 48 hours. A trusted administrator issues one from the app directory using the same database as the server, for example `AIDEX_DB=/path/to/workspace.sqlite3 python3 operator_access.py ridge operator@example.test`. Existing Firebase `operator_vendor` claims are also supported. The backend verifies Firebase ID tokens, checks revocation, and derives the traveller identity from the UID. Signing out clears the storefront's browser cache. Selecting WhatsApp on an enquiry is a separate choice.

For a reproducible local run, use Python 3.11 or later, Node.js 22 and the Firebase CLI. From the app directory run the following in one terminal.

```sh
npx firebase-tools@14 emulators:start --only auth --project demo-encore --config firebase.json
```

In a second terminal in the app directory run:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements-firebase.txt
AIDEX_MODE=firebase AIDEX_DB="${TMPDIR:-/tmp}/encore-account-demo.sqlite3" \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIREBASE_PROJECT_ID=demo-encore \
FIREBASE_WEB_API_KEY=demo-key FIREBASE_AUTH_DOMAIN=demo-encore.firebaseapp.com \
FIREBASE_APP_ID=1:123:web:demo .venv/bin/python server.py 8796
```

For an evaluator walkthrough, open http://127.0.0.1:8796/account.html?role=vendor and create an account with a fictional email and password. Select Open OkGhumo workspace, then Open my dashboard. The storefront on port 8796 shares the session. The loopback emulator skips email and SMS verification. Accounts last for the emulator session unless you configure emulator export/import.

To share the evaluator on the same Wi-Fi, leave the emulator and app on port 8796 running. From the app directory run `python3 evaluator_lan.py "$(ipconfig getifaddr en0)"` on macOS. Open `http://<Wi-Fi-IP>:8796/account.html?role=vendor` on the evaluator’s device. Use fictional credentials on this HTTP demo. Stop the LAN process to stop sharing.

For a hosted project, enable Email/Password and Phone under Authentication, authorize the site domain, configure allowed SMS regions and review Firebase SMS billing. Set the four Firebase web configuration variables above from that project. Remove `FIREBASE_AUTH_EMULATOR_HOST` and provide server-side Application Default Credentials for the same project with access to read Auth users. Use a separate private database and an HTTPS deployment. Only the public web app settings reach the browser. [Firebase phone authentication](https://firebase.google.com/docs/auth/web/phone-auth)

For the Mac launcher, put the hosted project settings, `AIDEX_DB` and a path to the private Admin credential (`GOOGLE_APPLICATION_CREDENTIALS`) in the git-ignored `app/.env.live`. Use shell variable assignments and the app's `.venv` with `requirements-firebase.txt` installed. Double-click **Open Customer Website.command** to open the account-enabled server on port 8797. With default settings and no private file the launcher opens the guest storefront on 8787.

## Vendor conversations and WhatsApp

Each selected vendor gets its own saved conversation. Rafting results show each experience, its operator, the per-guest price and a **Talk to their bot** button. Selecting it opens the vendor conversation in the same popup. **Back to options** returns to the comparison. In another vendor’s conversation, expand **Ask a previous question** to pick a saved traveller message by source vendor. Only the question the traveller picks is sent for a fresh answer. Unknown vendor questions create a ticket with an owner and an end-of-day deadline in India. The operator can answer in Callbacks. The active dashboard picks up new follow-ups automatically. Resolution updates the original conversation, My trips and the operator report. Open customer views refresh automatically. Repeating a resolution with the same answer leaves a single resolution and delivery job.

For WhatsApp operator replies, enable WhatsApp in the operator's Channels tab. Set `AIDEX_WHATSAPP_ENABLED=1` on the protected application after configuring the sender. In Firebase mode the linked mobile number is the recipient. Emulator accounts only receive local previews. In authenticated gateway mode the gateway must independently verify the number, strip incoming `X-Aidex-Verified-WhatsApp` headers and supply its own verified international digits. The customer must select WhatsApp as the reply destination. Phone verification alone does not subscribe a traveller.

Run `python3 whatsapp_worker.py` under a supervisor, with the same `AIDEX_DB`, a server-side `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION`, and `WHATSAPP_RESOLUTION_TEMPLATE`. Set `WHATSAPP_TEMPLATE_LANGUAGE` to the approved locale (default `en_US`). The approved utility template must take four positional body parameters in order: business name, trip context, original question, operator answer. One resolved ticket creates one outbound job.

For inbound customer chat, map the configured sender to one vendor with `WHATSAPP_INBOUND_VENDOR=okghumo` or `ridge` on the server and enable WhatsApp in that vendor’s Channels tab. Expose `/webhooks/whatsapp` over HTTPS to Meta and subscribe to the WhatsApp Business Account’s `messages` field. Signed inbound texts can receive a published vendor answer or create an owned dashboard follow-up. The worker sends direct replies within 24 hours of the original inbound text. Late replies are marked expired. Only website-initiated updates require the approved template. Incoming chats use a separate WhatsApp identity from website accounts. Set `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` and the same sender ID on the web server. Only that route needs to bypass an existing identity gateway. Provider acceptance, sent, delivered, read and failed are separate states. Check jobs marked review or stuck sending against the provider before manually retrying. Customer replies remain available in My trips if external delivery fails. [Meta webhook setup](https://developers.facebook.com/docs/graph-api/webhooks/getting-started)
