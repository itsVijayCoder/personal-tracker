# M14 Ideas and documents

**Vision:** nothing good is forgotten and nothing important expires. Both stay out of the way until their day.

**Builds:** ideas in three stages that come back by themselves; documents with their dates; their cards, tiles, forms and places on the horizon.
**Not here:** files, photos or scans.
**Branch:** `feat/m14-ideas-and-documents`
**Read:** spec 3, 4.2 "Idea returns" and "Document ending", 4.3; the prototype's Ideas and Documents.
**Skills:** `better-ui`, `better-writing`

## Tasks

#### 1. `feat(ideas): keep ideas and let them come back`
- Table `ideas`; `/ideas` with In progress, Next and Parked; effort and impact; move, edit, delete; the form on Add.
- **Tests:** a new idea is parked for 14 days; moving it out of Parked clears the date; an idea of 2,000 characters is refused with a reason, one of 200 is readable at 360.

#### 2. `feat(documents): know what expires and when`
- Table `documents`; `/documents`, soonest first; "ends in 12 days"; the form on Add; Documents in the menu on phones and in the side navigation on desktop.
- **Tests:** expired ones are first and say since when; a renewal offers one year on, and 29 February becomes 28 February.

#### 3. `feat(decisions): bring ideas and documents back in time`
- Rules: Idea returns, Document ending at 30, 12 and 3 days, and each day once expired.
- **Tests:** each threshold is its own question, and answering one never hides the next; a document added five days before it ends asks at 3 and not at 30; "Mark renewed" asks for the date and moves everything.

#### 4. `feat(timeline): put all four areas on one line`
- Dots and rows on the horizon, tiles on Home, "Which areas show" for all of them.

#### 5. `test(ideas): follow an idea and a passport`
- **Story:** park an idea, meet it 14 days later, start it, finish it; add a car insurance, find when it ends from Home, renew it. Then switch both areas off and on.

## Review focus

1. Ten documents ending in the same week: the stack stays usable, the most urgent first (task 3).
2. An idea with a link shows it as text that can be opened safely, only `https`, in a new tab (task 1).
3. Hidden areas ask no questions and show no dots (task 4).
4. A document that ends today is "today", not "in 0 days" (task 2).
5. Undo of "Mark renewed" brings back the old date and its question (task 3).

## Done when

- All four areas appear on Home, the horizon and Add, each through its registry.
- Both pages match the prototype at both sizes, by day and night.
