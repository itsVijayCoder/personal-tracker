/**
 * How many pages of this app are in the history before the open one. Each entry of the history holds
 * its own number, so it stays right after going back, going forward and a reload. A browser cannot
 * be asked instead: Safari has `navigation.canGoBack` only since 26.2.
 */
export const pagesBefore = (): number =>
  (window.history.state as { pagesBefore?: number } | null)?.pagesBefore ?? 0

/** Every page that the app opens goes through here, also when Next opens it. */
if (typeof window !== "undefined") {
  const { history } = window
  const push = history.pushState.bind(history)
  const replace = history.replaceState.bind(history)
  history.pushState = (state: object | null, ...about) => {
    push({ ...state, pagesBefore: pagesBefore() + 1 }, ...about)
  }
  history.replaceState = (state: object | null, ...about) => {
    replace({ ...state, pagesBefore: pagesBefore() }, ...about)
  }
}
