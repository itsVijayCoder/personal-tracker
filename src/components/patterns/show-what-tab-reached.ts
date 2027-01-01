/**
 * For `onKeyUp` of what scrolls. A browser leaves what takes the focus where it is as soon as an
 * edge of it can be seen, so a bar or the end of a row may hide the rest. Only for Tab: under a
 * finger nothing may move.
 */
export function showWhatTabReached({ key, target }: { key: string; target: EventTarget }) {
  if (key === "Tab" && target instanceof Element)
    target.scrollIntoView({ block: "nearest", inline: "nearest" })
}
