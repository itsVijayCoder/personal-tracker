import { create } from "zustand"

const atRest = { day: 0, hasLooked: false }

/** What somebody looks at on Home. */
export const useHomeView = create<{
  /** The chosen day of the horizon, counted from today. */
  day: number
  /** A day was chosen on this visit, so nobody has to be told how. */
  hasLooked: boolean
}>()(() => atRest)

export const chooseDay = (day: number): void => {
  useHomeView.setState({ day, hasLooked: true })
}

/** By a button, so whoever pressed it knows how to look ahead. */
export const backToToday = (): void => {
  useHomeView.setState({ day: 0 })
}

/** Home opens on today each time, and after a midnight the days have other places. */
export const restHome = (): void => {
  useHomeView.setState(atRest)
}
