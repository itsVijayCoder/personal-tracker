/** Checks for rules of docs/engineering that no plugin knows, as `no-restricted-syntax` entries. */

const readsTheTime =
  "Take the time from the Clock port, or in the browser from client/clock.ts. Nothing else reads it."
const time = [
  { selector: "MemberExpression[object.name='Date'][property.name='now']", message: readsTheTime },
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: readsTheTime },
  { selector: "CallExpression[callee.name='Date']", message: readsTheTime },
]

const behaviour = "Literal[value=/^(spend|aside|card|loan)$/]"
const asksForABehaviour =
  "Do not compare with the name of a behaviour. Give the Behaviour the field or function you need."
const behaviours = [
  {
    selector: `BinaryExpression[operator=/^[!=]==?$/] > ${behaviour}`,
    message: asksForABehaviour,
  },
  { selector: `SwitchCase > ${behaviour}.test`, message: asksForABehaviour },
]

const colour = String.raw`/(^|[^\w&])#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i`
const ofTailwind = String.raw`/(^|[\s:])(bg|text|border|outline|ring|divide|fill|stroke|from|via|to|shadow|accent|caret|decoration)-(black|white|[a-z]+-(50|[1-9]00|950))\b/`
const byName = "Literal[value=/^(?!(none|transparent|inherit|currentColor)$)[a-z]+$/i]"
const takesAColour = "/^(color|background|fill|stroke|stopColor|\\w+Color)$/"
const rawColour =
  "Colours come from the tokens. src/app/tokens.css is the one file with raw values."
const colours = [
  {
    selector: `:not(JSXAttribute[name.name='href']) > Literal[value=${colour}]`,
    message: rawColour,
  },
  { selector: `TemplateElement[value.raw=${colour}]`, message: rawColour },
  { selector: `Literal[value=${ofTailwind}]`, message: rawColour },
  { selector: `TemplateElement[value.raw=${ofTailwind}]`, message: rawColour },
  { selector: `Property[key.name=${takesAColour}] > ${byName}.value`, message: rawColour },
  { selector: `JSXAttribute[name.name=${takesAColour}] > ${byName}`, message: rawColour },
]

const html = [
  {
    selector: ":matches(JSXIdentifier, Identifier)[name='dangerouslySetInnerHTML']",
    message: "Text is shown as text. HTML never comes from a string.",
  },
]

const defaultExports = [
  {
    selector: "ExportDefaultDeclaration",
    message: "Use a named export. Only Next.js pages and the Worker need a default one.",
  },
]

const wholeZod = [
  {
    selector:
      "ImportDeclaration[source.value='zod'] > :matches(ImportSpecifier[imported.name='z'], ImportDefaultSpecifier)",
    message: 'Write `import * as z from "zod"`. The other way adds 70 KB of translations.',
  },
]

export const checks = { time, behaviours, colours, html, defaultExports, wholeZod }

/** @type {import("eslint").Linter.RuleEntry} */
export const imports = [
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
