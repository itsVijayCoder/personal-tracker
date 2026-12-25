# M18 Typing one line

**Status: optional.** It starts only when the owner asks for it. Nothing depends on it.

**Vision:** `lunch 240` and done, for days when even three taps are too many. It recognises, shows what it recognised, and asks when it is not sure.

**Builds:** a tab on Add, off by default; the rules of the spec's table; words it learned.
**Branch:** `feat/m18-typed-line`
**Read:** spec 4.3 "Typing one line". The table there is the order of the rules.

## Contract

```ts
export interface EntryRule { id: string; order: number; match(line: Line, known: Known): Recognised | Question | null }
export const recognise: (text: string, known: Known) => Recognised | Question   // the same line always gives the same result
```

## Tasks

#### 1. `feat(entry): split a line into its parts`
- Amounts (`22k`, `1.5 lakh`), signs, dates, repeats, ways to pay, account names, words, units.
#### 2. `feat(entry): recognise a line by the first rule that fits`
- One file for each rule, 23 of them, and the 124 lines of the prototype as a table test. Dates and "it asks" as in the spec.
#### 3. `feat(entry): show what was recognised before saving`
- `EntryPreview`, the reason, other types as buttons, questions without a Save button, corrections that are remembered.
#### 4. `test(entry): type a week`

## Review focus

1. A number with a unit is never money. 2. A date ahead is never a payment made. 3. Two amounts always ask. 4. A learned word cannot turn a payment into an idea silently. 5. Pasted text of 10,000 characters answers at once.

## Done when

- The 124 lines give the expected result, and saving goes through the same use cases as the buttons.
