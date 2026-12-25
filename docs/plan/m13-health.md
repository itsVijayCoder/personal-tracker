# M13 Health and reminders

**Vision:** a few numbers, kept without effort, read without worry. It informs and never lectures.

**Builds:** measurements; BMI; the Health page; weight, waist, sleep and your own measures on Add; reminders; the weigh-in and reminder cards; the Health settings; health on the horizon and Home.
**Not here:** import from Apple or Android, medical advice of any kind.
**Branch:** `feat/m13-health`
**Read:** spec 4.6, 4.8 step 8, 4.3 "Health", "Each type answers a fixed question"; 4.2 the weigh-in and reminder rows; the prototype's Health page.
**Skills:** `data-visualization`, `better-writing`

## Contracts

```ts
// tables: measures, measurements, reminders. Grams, millimetres, minutes, hundredths of a unit.
export const bmi: (grams: number, heightMm: number) => number        // one decimal
export const bmiRange: (bmi: number, scale: "standard" | "asian") => "under" | "healthy" | "over" | "well-over"
export const weekAverages: (points, today) => WeekAverage[]
// registries used, none changed: EntryForm, DecisionRule, GlanceTile, SettingDefinition, horizon dots
```

## Tasks

#### 1. `feat(health): store measurements and work out BMI`
- **Tests:** 78.4 kg at 175 cm is 25.6; 18.5 and 25.0 belong to the upper range; 23 and 27.5 with the other scale; a missing height gives no BMI and asks for it; limits 20 to 400 kg, 30 to 250 cm, 24 hours; one value a day for weight, waist and sleep, and one a day **for each** measure of your own, held by two partial unique indexes, `(kind, date)` without a measure and `(measureId, date)` with one; a second value for the same day replaces the first, with Undo; water and steps on the same day do not touch each other.

#### 2. `feat(entry): add weight, waist, sleep and your own measures`
- The Health form on Add, with a stepper that starts from today's value if there is one, so that one more glass is one tap, and otherwise from the last, and the sentence each type answers with.
- **Tests:** weight answers with BMI and trend; a first value has no trend; sleep of 6 h 40 m is entered in two fields and kept as 400 minutes.

#### 3. `feat(health): show weight, waist and sleep over time`
- `/health`: trend, range bar, waist beside half the height, weekly sleep, own measures, edit and delete.
- **Tests:** gaps in the dates are gaps in the line; one point is a point; the note says that BMI cannot tell muscle from fat; no word of blame or praise.

#### 4. `feat(settings): choose what to measure and when`
- Height, own measures through `ListEditor`, weigh-in day, BMI ranges. First run step 8.
- **Tests:** removing a measure says how many numbers go with it, and Undo brings them back.

#### 5. `feat(timeline): remind you on the day`
- Reminders on Add, on the horizon and as a card; the weigh-in card after seven days, only if a weight was ever logged; the Health tile on Home.
- **Tests:** "Tomorrow" moves it by a day; done is undone; "Skip this week" is quiet for seven days; no weigh-in card when it is switched off.

#### 6. `test(health): follow a week`
- **Story:** log a week, change a value, add a measure of your own, answer both cards, and see Health on Home and on the horizon.

## Review focus

1. A value typed as 784 instead of 78.4 is within the limits: a large jump asks once (task 2).
2. Health values are hidden together with amounts when "Hide amounts" is on (task 3).
3. Changing the height changes BMI in the past as well, and says so (task 4).
4. Sleep belongs to the night before, also when entered after midnight (task 2).
5. A reminder in the past, found after a week away, is asked once and not seven times (task 5).

## Done when

- The area was added without editing Home, Add, Settings or the decision engine: only new files and one line in each registry. The pull request shows it.
- Health matches the prototype at both sizes, by day and night.
