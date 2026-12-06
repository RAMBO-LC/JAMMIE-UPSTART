# The solution

Updated 5 December 2026

We are building an enquiry desk for businesses that sell bookable experiences. A rafting owner is one example. During a departure, the owner may be fitting life jackets when another customer asks, “Will food be available?” The owner should be able to answer that question once and decide exactly which trips the answer covers. The next traveller should get the right answer while the owner carries on with the group.

## One marketplace, an assistant for each business

Bucketlistt helps travellers discover experiences and routes business questions. If a traveller asks about food on the homepage, the marketplace asks which business they mean and forwards the original question. Opening chat on an experience page selects its vendor directly.

**Concept example from the demo.** OkGhumo offers packed snacks at basecamp and excludes a full meal. Ridgeline Adventures asks guests to bring their own food. Both can answer “Will food be available?” accurately because each business controls its own answer library. An answer written for one experience takes precedence over that business’s general answer.

## How an operator settles a question

1. **Publish an answer.** In the business dashboard, the operator enters a question, alternative ways customers ask it, the approved reply and the experiences it applies to. They can edit or pause it when arrangements change.
2. **Answer during the conversation.** The vendor assistant uses a matching published reply. Slot and booking questions use the departure inventory and eligibility rules. A saved reply cannot reserve a seat.
3. **Hand off an exception.** “Can you arrange a meal for someone with a severe allergy?” needs a separate decision. If the library has no clear match, the traveller can send the question and trip details to the operator, continue browsing and read the reply later in **My trips**. The demo pauses booking for that experience while the operator reviews the submitted question.
4. **Decide what to reuse.** The dashboard shows questions reaching the library and how often each wording occurs. The operator can reply privately to one traveller or publish a general answer for future customers. A one-off arrangement stays specific to that enquiry unless the operator deliberately publishes reusable guidance.

## What carries across conversations

Customer memory retains the selected experience and stated preferences. When the traveller changes the group size or departure, the booking flow checks capacity again. At confirmation it checks seats, minimum age and outstanding booking checks. The operator can see the enquiry, its context, their reply and any booking check still awaiting a decision.

## Demo scope and success measure

The local prototype has two fictional vendors, separate answer libraries, a marketplace router and a shared booking service. Chat matches approved wording variants using local rules. Vendor workspaces are selectable for demonstration. Operator interviews and validation of time saved are still pending.

The proposed end-of-day success measure is simple: at 8 pm on Saturday, the owner can tell which questions customers got answered, which commitments still need a decision and who is waiting. For the demo, ask the same food question of both vendors, then ask the allergy question and follow it through to the operator’s reply.

[Business answer dashboard](http://127.0.0.1:8787/business.html) · [Customer storefront](http://127.0.0.1:8787/) · [Setup and demo walkthrough](../app/README.md)
