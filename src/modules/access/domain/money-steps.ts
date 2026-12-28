/** The steps of set-up that come once the app is safe, in their order. */
export const moneySteps = ["accounts", "income", "usual", "bills"] as const
export type MoneyStep = (typeof moneySteps)[number]

/** The step after this one, or nothing after the last. */
export const stepAfter = (step: MoneyStep): MoneyStep | null =>
  moneySteps[moneySteps.indexOf(step) + 1] ?? null

/** Whether one of them comes before the other. */
export const isBefore = (one: MoneyStep, other: MoneyStep): boolean =>
  moneySteps.indexOf(one) < moneySteps.indexOf(other)
