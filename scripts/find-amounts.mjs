/** Finds amounts in the built files. Everybody can read those, so they hold no data. */
import ts from "typescript"

const amount = /(?:[₹€$]|\bRs\.?)\s*\d/
/** What cannot be code, so that it is found in the notes of a script as well. */
const neverCode = /[₹€]\s*\d|\bRs\.?\s+\d|\$\d[\d,]*\.\d\d\b/
const hash = /\bsha(?:256|384|512)-[A-Za-z\d+/]{43,86}={0,2}/g
const script = /(<script\b(?![^>]*json)[^>]*>)(.*?)<\/script>/gs
const notText = /\.(?:woff2?|ttf|otf|ico|png|jpe?g|gif|webp|avif)$/

/** @param {string} text */
const inText = (text) => amount.test(text.replaceAll(hash, ""))

/**
 * In Next's page data "$1a" refers to another part. A text that starts with $ gets a second one
 * there, and a quote inside a text gets a \\, so the two cannot be mistaken for each other.
 * @param {string} data
 */
const withoutReferences = (data) => data.replaceAll(/(?<=(?<!\\)")\$[\da-f]+(?=[":])/g, "")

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
function inScript(code) {
  const isPageData = code.includes("self.__next_f")
  const texts = textsIn(code).map((text) => (isPageData ? withoutReferences(text) : text))
  return neverCode.test(code) || texts.some(inText)
}

/**
 * Looks at the page twice: with its tags, for the values of fields, and without, so that "₹" and
 * "570" in two elements are found together.
 * @param {string} html
 */
function inPage(html) {
  const markup = html.replaceAll(script, "$1")
  const scripts = [...html.matchAll(script)].map(([, , code = ""]) => code)
  return inText(markup) || inText(markup.replaceAll(/<[^>]*>/g, "")) || scripts.some(inScript)
}

/**
 * Finds what is written as one text. Not found in a script: an amount that it puts together from a
 * sign and a number, a lone "$5", "$57" in a replacement, and Rs570 or $570 in a note.
 * @param {string} file
 * @param {string} text
 */
export function holdsAmount(file, text) {
  if (notText.test(file)) return false
  if (file.endsWith(".js")) return inScript(text)
  if (file.endsWith(".html")) return inPage(text)
  return inText(file.endsWith(".txt") ? withoutReferences(text) : text)
}
