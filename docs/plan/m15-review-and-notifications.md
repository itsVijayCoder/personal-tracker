# M15 Sunday review and notifications

**Vision:** two minutes a week keep every figure honest. Between Sundays the phone speaks only when there is something to decide, and never says what.

**Builds:** the review in four steps; web push; the notices of the scheduled job; the Reminders settings.
**Not here:** email, messages, any notice with an amount or a name in it.
**Branch:** `feat/m15-review-and-notifications`
**Read:** spec 4.7, 4.11 Reminders, 6 "Scheduled job" and "Notifications"; the prototype's review.
**Skills:** `workers-best-practices`, `security`
**New package:** one small library that signs and encrypts web push with Web Crypto on Workers. Compare the two or three that exist by size, tests and last release, and record the choice in ADR 0006.

## Tasks

#### 1. `feat(review): keep a review that can be left and resumed`
- Table `reviews`; steps, saving each on its own; resuming on the same day.
- **Tests:** leaving after step 2 resumes at step 3 on another device; a new day starts a new review; finishing twice is one review.

#### 2. `feat(review): check the week in four steps`
- Money (spending against last week, each account and card checked with the parts from M10, a rough count for each tracked subscription), Weight, Ideas, Next seven days. "Step 1 of 4", Back, the last line on what changed, and "Save a copy of your data" on the first review of a month.
- **Tests:** each step can be skipped; one idea moves to In progress and the others to Next; the last line names what changed and nothing else; an area that is switched off has no step.

#### 3. `feat(settings): allow notifications when they can work`
- Table `push_subscriptions`; the service worker's push part; permission only from a tap; the explanation for iPhone; the Reminders group; a test notice.
- **Tests:** without support or permission the page says what to do; signing out removes the device's subscription; an address that answers 404 or 410 is removed.

#### 4. `feat(server): speak up at most once a day`
- Jobs: new decisions and bills ahead from 9:00, the evening nudge, Sunday from 18:00, quiet hours.
- **Tests, with a moved clock:** two runs send one notice; the record is written before sending, so a crash sends none and not two; no nudge on a day with an entry; a bill in 3 days joins the same notice; quiet hours never block the time you chose; the text never holds an amount, a name or a weight.

#### 5. `test(review): spend two minutes on a Sunday`
- **Story:** a full review with a balance that was wrong, a subscription count, a weight and an idea; then a notice received by a local push receiver opens the locked app on the right page after unlocking.

## Review focus

1. A notice opened after the question was answered elsewhere shows Home and no error (task 5).
2. The push service is slow or down: the other jobs still finish inside the limits (task 4).
3. Two devices get one notice each, and the count of notices a day is for the person (task 4).
4. The review on a Sunday that is also the first day of the month and payday (task 2).
5. The vendor's push address is personal data and is in no log (task 3).

## Done when

- A review of six accounts takes under two minutes in the story by counted actions.
- The scheduled job stays under 5 ms of processor time with ten years of data, measured.
- What a real phone must still show is a short list in `docs/runbooks/phone-check.md`.
