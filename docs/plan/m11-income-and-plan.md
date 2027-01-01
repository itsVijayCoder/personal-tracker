# M11 Income and Plan

**Vision:** from knowing to steering. What comes in, where it goes, and what happens if you change something, all without a spreadsheet.

**Builds:** the Income and Plan tabs; budgets; goals; lent and borrowed; loans with the extra-payment slider; subscriptions judged by use; the remaining money cards.
**Not here:** the settings that turn these on and off (M12).
**Branch:** `feat/m11-income-and-plan`
**Read:** spec 4.4, 4.5, 4.10 "Income", "Plan", "Budgets start empty"; 5 "Budgets", "Goals", "Lent and borrowed", "Loan balance"; 4.2, the five money cards; the prototype's Income and Plan.
**Skills:** `data-visualization`, `superpowers:test-driven-development`

## Contracts

```ts
// tables: goals, goal_corrections. New columns that point to them: transactions.goalId, items.goalId
// One plain sum: opening, entries and corrections. Below nothing the goal holds nothing and is `short`.
export const heldIn: (goal, facts) => { holds: Paise; short: Paise }
export const setAsideFor: (facts) => { free: Paise; over: Paise }
// The one check, on the state after the whole change: what is stored with it, or the question.
export const keepGoals: (before: GoalFacts, after: GoalFacts, answer) => { steps; emptied; asks: GoalsQuestion | null }
// use cases: saveGoal, endGoal, reopenGoal, correctGoals, saveBudget, settlePerson, saveLoanPlan, moveToLoan
// Every money use case takes `fromGoals`. Without an answer that fits, it is refused with the code `goals`
// and the question. The browser asks, and sends the same change again with the answer.
```

## Tasks

### Part 1

#### 1. `feat(money): show what came in and where it went`
- `/money/income`: received, six pairs of bars, expected, where it goes.
- **Tests:** the parts and "not spent yet" add up to the income; a part at or below zero is left out of the bar and stays in the list; spending more than came in is said, with the amount; expected income is never in a balance.

#### 2. `feat(money): lay out what is planned`
- `/money/plan`: safe to spend as one bar, coming up, subscriptions with cost for each use, then the parts of the next tasks.
- **Tests:** the bar's parts equal the money you have; when short, the cushion shrinks first; when bills and cards are more than you have, the bar is full and the line says so. Uses are counted as spec 4.4 says: 2, 1, unknown, 3 in the last four finished weeks is 8, and one more this week makes 9; ₹1,500 a month is then about ₹167 each time; with two unknown weeks there is a price and no judgement.

#### 3. `feat(money): keep an eye on budgets`
- A budget for each category and one for the month; "of it for bills"; the suggestion after a full month.
- **Tests:** ₹4,210 spent suggests ₹4,500; amber above 90%, red above 100%, with words; budgets never change safe to spend; the first month offers nothing.

#### 4. `feat(money): save towards a goal`
- **Tests:** money set aside for a goal, taken back, spent straight from savings; every kind of change that would make goals hold more than there is asks which goal it came from, and stores the answer in the same commit; two devices that each put the last ₹1,000 of savings into a different goal: the second is asked; undoing that change undoes the correction too.

### Part 2

#### 5. `feat(money): keep track of who owes whom`
- People with a signed balance, a date to pay back, "Call it even", a page for each person.
- **Tests:** paying back too much turns the figure round; "Call it even" is an expense from the person, or income to them; people never count in safe to spend.

#### 6. `feat(money): pay a loan down faster`
- Loan accounts, the slider, "Make this my plan", "Move to a loan" on a card.
- **Tests:** the slider's months and interest equal the domain's; a payment that never clears says so with the smallest that would; moving a card's ₹20,000 to a loan lowers what the card owes, is not income, and safe to spend then counts only the payment.

#### 7. `feat(decisions): ask about money before it hurts`
- Rules: One account short, Short of cushion, Trial ending, Little-used subscription, Loan cleared.
- **Tests:** each on the day before, the day and the day after; "Got it" on **One account short** is quiet only until its gap grows, so ₹100 more asks again; "Got it" on **Short of cushion** is quiet until the shortfall grows by ₹500 or a tenth of the cushion, whichever is more, so with a cushion of ₹10,000 ₹999 more stays quiet and ₹1,000 more asks; "Keep it" is quiet for 90 days; "Move money" opens a transfer already filled in; a cleared loan's payment moves only on "yes".

#### 8. `test(money): steer a month`
- **Story:** set a budget, start a goal, lend and get back, add a loan and an extra payment, answer each card, and check safe to spend after every step. It includes the step 4 tasks of the navigation check: cancel a subscription, then undo it.

## Review focus

1. Deleting an old transfer to savings after the goal was reached (task 4).
2. A budget on a category that is then hidden (task 3).
3. A loan that is paid from an account that does not count (task 6).
4. The same shortfall seen by two cards at once gives one question, not two (task 7).
5. Undo of "Call it even" (task 5).

## Done when

- Income, Plan, Spending and Accounts agree with each other for 200 random histories.
- The prototype's Income and Plan are matched at both sizes, by day and night.
- Every money situation in spec section 7 has a test.
