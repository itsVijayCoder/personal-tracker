# M9 Home and first run

**Vision:** one glance. The figure, the line, and at most one question. Drag to look ahead. The sky says how you stand before you have read a word.

**Builds:** Home in one request; the horizon; "How?"; the decision stack with its first three cards; Coming up, At a glance, Added today; the rest of the first run.
**Not here:** cards of later areas; the settings that reorder Home (M12).
**Branch:** `feat/m09-home`
**Read:** spec 4.1, 4.2, 4.8, 3 "Home, in order"; design system "The sky", "Motion", "Gestures"; the prototype's Home on phone and desktop. Drag it until you know how it feels.
**Skills:** `apple-design`, `emil-design-eng`, `animate`, `better-accessibility`, `performance`

## Contracts

```ts
// modules/decisions/domain
export interface DecisionRule {
  area: Area
  find(facts: Facts, about: { today: DateKey; write: (amount: Paise) => string }): readonly DecisionCard[]
}
export interface DecisionCard { key: string; area: Area; due: DateKey; title: string; text: string
  yes: Choice; no: Choice }                       // yes is the white button, right swipe
export type Choice = { label: string } & ({ does: Act } | { opens: Opening })
export const act: (contract, input, said) => Act  // a write of any module
export const notYet: (key, days, today) => Choice // quiet for some days
export const findCards: (home: Home, write) => readonly DecisionCard[]  // in order

// GET /api/home -> { snapshot: MoneySnapshot, putOff, addedToday, glance }
// The browser finds the cards in it, as it works out the figure, so both always agree.

// GET /api/access/state -> missing: "pin" | "codes" | MoneyStep | null
export type MoneyStep = "accounts" | "income" | "usual" | "bills"  // steps 4 to 7
// POST /api/access/set-up/money, one of these. Each says that its step is done, and the last starts tracking.
{ step: "accounts" } | { step: "income"; cushion } | { step: "usual"; payAccountId } | { step: "bills" }

// components/patterns
<Horizon title days value onChange guide hint isHintShown>figure and words</Horizon>
// a day: { amount, withAwaited, sky, name, label?, dots? }
<SwipeCard> <DecisionStack title questions onAnswer /> <GlanceTiles> <GlanceTile …/>
```

## Tasks

### 1. `feat(timeline): send everything Home needs in one request`

- `GET /api/home` and `useHome`; the figure is calculated in the browser from the snapshot.
- **Tests:** two batches at most; `safeToSpend` of the snapshot equals the one from full history for 300 random histories; it is the only request Home makes.

### 2. `feat(ui): draw the horizon and drag through it`

- Stepped line, dots, zero line, marker with its glow, the sky blended in OKLCH by `horizonSky`.
- Follows the finger exactly, snaps to a day with the spring, one day for each arrow key, Home and End for the ends. Moves only `transform` and one colour variable while dragging.
- **Tests:** a slider for a screen reader, "Tuesday 29 December, ₹18,400"; dragging down scrolls the page instead; values from −₹5,000 to ₹9,00,000 stay inside; reduced motion jumps; no frame over 16 ms in a recorded drag with the processor slowed four times.

### 3. `feat(timeline): show Home with its figure and the days ahead`

- The figure with its sentence, day view, "Back to today", "Drag to look ahead" until the first drag, Coming up, Added today, the Money tile, the sky, two columns on desktop. All five states.
- **Tests:** moving to a day shows that day's projected balance and only its rows; each caption of spec sections 4.1 and 5: about ₹1,238 a day, short on Tuesday, short once your card is paid, salary not in yet, next 30 days.

### 4. `feat(timeline): explain the figure line by line`

- "How?" from `lines`: each account, income before the lowest day, bills, each card on its own line, cushion.
- **Test:** the lines on screen add up to the figure on screen, for each mode, and for a shortfall, where the last line says what is missing.

### 5. `feat(decisions): answer a question with one swipe`

- `decisions` table, the engine, the answers, `DecisionStack` with springs: 120 px including momentum, the name fading in, the next card rising, springing back when a sheet is needed, Undo for 4 seconds from the side it left.
- Rules: Income not confirmed (after seven days "Skip this one"), Card bill ready for each card, Bill still waiting.
- **Tests:** each rule's `find` on the day before, the day and the day after; keys and buttons do what swipes do; an answer on another device removes the card here; an undone answer brings the card back; two answers in a second both count.

### 6. `feat(settings): set up money in five minutes`

- First run steps 4 to 7 on the frame from M4: accounts, cushion and payday, usual card, bills and subscriptions. Every step but the bank balance can be skipped. It resumes where it stopped, on any device. Finishing it sets the day tracking started, which the usual day and the first month's comparison need.
- "Enter what you have right now. No need to add what you already spent today."
- **Tests:** the shortest way needs one figure and gives a sensible Home; a card asks for its bill already issued; stopping after step 4 and opening on another device goes on at step 5.

### 7. `test(timeline): walk from nothing to the first answer`

- **Story:** set up, a figure that matches a sum in the test, drag to payday, open "How?", confirm a late salary, confirm a card bill, undo, add an expense and see the figure move before the answer arrives. At both sizes, by day and night, with axe.

## Review focus

1. Safe to spend and the sky never disagree, also at exactly ₹0 and with no cushion (task 3).
2. A figure appears only when it is known: no flash of ₹0 while loading or after unlocking (task 3).
3. The day changes while Home is open or the phone wakes up the next morning (task 1).
4. A swipe that starts on the horizon or while scrolling never answers a card (tasks 2 and 5).
5. Text at 200% and a sum of ten digits: figure and sentence do not overlap (task 3).

## Done when

- Home matches the prototype side by side at 390 and 1100, by day and night, clear, tight and short.
- Home is usable within 2 seconds on a simulated mid-range phone on 4G, and its first load is under 300 KB.
- Adding a fourth card needs one new file and one line.
