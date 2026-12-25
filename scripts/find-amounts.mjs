/** Finds amounts in the built files. Everybody can read those, so they hold no data. */
import ts from "typescript"

const amount = /(?:[₹€$]|\bRs\.?)\s*\d/
/** The two signs that mean nothing in a script, so that they are found in its notes as well. */
const amountAnywhere = /[₹€]\s*\d/
const hash = /\bsha\d{3}-[\w+/=]+/g
const script = /<script\b(?![^>]*json)[^>]*>(.*?)<\/script>/gs

/** @param {string} text */
const inText = (text) => amount.test(text.replaceAll(hash, ""))

/**
 * In Next's page data "$1a" refers to another part. A text that starts with $ gets a second one
 * there, so the two cannot be mistaken for each other.
 * @param {string} data
 */
const withoutReferences = (data) => data.replaceAll(/(?<=")\$[\da-f]+(?=[":])/g, "")

/** @param {ts.Node} node */
const isReplacement = ({ parent }) =>
  ts.isCallExpression(parent) &&
  ts.isPropertyAccessExpression(parent.expression) &&
  /^replace(All)?$/.test(parent.expression.name.text)

/**
 * The texts in a script, as the reader would see them. "$1" stands for a part of a found text: in a
 * replacement, and where a library hands on nothing but that.
 * @param {string} code
 */
function textsIn(code) {
  /** @type {string[]} */
  const texts = []
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      const parts = isReplacement(node) ? /\$\d\d?(?![\d.,]*\d)/g : /^(?:\$\d)+$/g
      texts.push(node.text.replaceAll(parts, ""))
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile("a.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS))
  return texts
}

/** @param {string} code */
const inScript = (code, asRead = (/** @type {string} */ text) => text) =>
  amountAnywhere.test(code) || textsIn(code).some((text) => inText(asRead(text)))

/**
 * Looks at the page twice: with its tags, for the values of fields, and without, so that "₹" and
 * "570" in two elements are found together.
 * @param {string} html
 */
function inPage(html) {
  const markup = html.replaceAll(script, "")
  const scripts = [...html.matchAll(script)].map(([, code = ""]) => code)
  return (
    inText(markup) ||
    inText(markup.replaceAll(/<[^>]*>/g, "")) ||
    scripts.some((code) => inScript(code, withoutReferences))
  )
}

/**
 * Finds what is written as one text. An amount that a script puts together from a sign and a number
 * looks like any other sum, and so does a lone "$5" in a script.
 * @param {string} file
 * @param {string} text
 */
export function holdsAmount(file, text) {
  if (file.endsWith(".js")) return inScript(text)
  if (file.endsWith(".html")) return inPage(text)
  return inText(file.endsWith(".txt") ? withoutReferences(text) : text)
}
