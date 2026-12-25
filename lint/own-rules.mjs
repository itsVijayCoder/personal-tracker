/** Checks for rules of docs/engineering that no plugin knows, as `no-restricted-syntax` entries. */

const readsTheTime = "Take the time from the Clock port. Only platform/clock.ts reads it."
export const time = [
  { selector: "MemberExpression[object.name='Date'][property.name='now']", message: readsTheTime },
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: readsTheTime },
  { selector: "CallExpression[callee.name='Date']", message: readsTheTime },
]

const behaviour = "Literal[value=/^(spend|aside|card|loan)$/]"
const asksForABehaviour =
  "Do not compare with the name of a behaviour. Give the Behaviour the field or function you need."
export const behaviours = [
  {
    selector: `BinaryExpression[operator=/^[!=]==?$/] > ${behaviour}`,
    message: asksForABehaviour,
  },
  { selector: `SwitchCase > ${behaviour}.test`, message: asksForABehaviour },
]

const colour = String.raw`/(^|[^\w&])#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i`
const rawColour =
  "Colours come from the tokens. src/app/tokens.css is the one file with raw values."
export const colours = [
  {
    selector: `:not(JSXAttribute[name.name='href']) > Literal[value=${colour}]`,
    message: rawColour,
  },
  { selector: `TemplateElement[value.raw=${colour}]`, message: rawColour },
]

export const html = [
  {
    selector: ":matches(JSXIdentifier, Identifier)[name='dangerouslySetInnerHTML']",
    message: "Text is shown as text. HTML never comes from a string.",
  },
]

export const defaultExports = [
  {
    selector: "ExportDefaultDeclaration",
    message: "Use a named export. Only Next.js pages and the Worker need a default one.",
  },
]

/** @type {import("eslint").Linter.RuleEntry} */
export const handWrittenMemo = [
  "error",
  {
    paths: [
      {
        name: "react",
        importNames: ["memo", "useMemo", "useCallback"],
        message: "React Compiler does this. Write it by hand only when a measurement needs it.",
      },
    ],
    patterns: [
      { group: ["**/node_modules/**"], message: "Import a package by its name, not by its path." },
    ],
  },
]
