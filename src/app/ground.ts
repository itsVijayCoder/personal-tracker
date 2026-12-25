/** The background of tokens.css, for what cannot read a CSS variable. next.config.ts fills it in. */
export const ground = {
  day: process.env.GROUND_DAY ?? "",
  night: process.env.GROUND_NIGHT ?? "",
}
