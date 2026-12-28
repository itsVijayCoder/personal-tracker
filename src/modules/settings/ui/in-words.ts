import { type Choice, definitions } from "../domain"

/** The choice in words, as in "Theme: Night". */
export function inWords({ key, value }: Choice): string {
  const { title, control } = definitions[key]
  const chosen =
    control.kind === "switch"
      ? value === true
        ? "on"
        : "off"
      : control.options.find((option) => option.value === value)?.label
  return `${title}: ${chosen ?? ""}`
}
