# Adventure storefront and OkGhumo operator desk

From this directory, run `python3 server.py` and open [the customer storefront](http://127.0.0.1:8787/). The footer links to the [operator desk](http://127.0.0.1:8787/#operator). To use another port, pass it after the script name. Both views use the same local SQLite database. Opening index.html directly does not start the booking service.

## Demo walkthrough

1. Choose Rishikesh, then Ganga Whitewater Rafting. Pick a date and enter the group size and youngest age. Change from two guests to nine to see the availability check. Change the age to 14 to see the fictional minimum-age rule.
2. Open the booking desk. Try “check slots”, “4 people”, “remember that I prefer mornings”, or “show my bills”. Booking through chat opens the review form for an explicit confirmation.
3. Ask “Can the crew arrange a private pickup?” and select **Send to operator**. The experience, selected departure, group size and question travel together. The traveller can browse other activities while the operator checks.
4. In a second tab, open Operator desk → Enquiries. Write a reply and choose whether to clear the booking check. In My trips, select Refresh trips to read the reply. A cleared check still requires sufficient seats and an eligible group.
5. Confirm an eligible booking and open its bill in My trips. In the operator desk, cancel that departure. Refresh My trips to see the cancelled booking and its owned follow-up.

## Data and boundaries

One fictional operator offers eight sample experiences in five destinations. Prices, capacity, age limits and meeting points come from the demo fixtures. The server creates four upcoming dates on startup. Booking confirmation rechecks inventory, outstanding operator checks and age inside a single SQLite transaction. Operator replies, bookings and corrected preferences persist across server restarts. The chat uses local deterministic intent handling and saves its transcript in this browser. A new browser profile gets a separate synthetic traveller identity. No model calls or payments occur.

The operator console is deliberately accessible to local demo participants. Run on loopback only. To start with fresh fictional records, stop the server, move `.demo.sqlite3` to a backup filename, clear this origin’s browser storage, and restart.

The visual reference is the supplied Bucketlistt homepage capture from 5 December 2026. Destination and experience photography excerpts come from that capture. The header logo, hero image and category icons come from the public Bucketlistt homepage. These assets are included as local visual references for the team’s prototype. Production use would need independently cleared imagery and branding.

## Vendor assistants

Open [Business answer desk](http://127.0.0.1:8787/business.html) and select a fictional vendor. Publish or pause a question, its alternative phrasings and the approved reply. Each vendor has a separate library. An experience-specific reply takes precedence over a business-wide reply. Customer questions reaching the library appear with a frequency count and can be used to prepare a new answer.

On the storefront, ask “Will food be available?” and choose OkGhumo or Ridgeline Adventures. The marketplace passes the question to that business. Opening chat on an experience selects its vendor directly. A conservative local phrase matcher handles wording variants. Missing or ambiguous answers offer a human handoff. The workspace picker simulates business access on loopback and has no production authentication.
