import { describe, expect, it } from "vitest"
import { holdsAmount } from "./find-amounts.mjs"

const amounts = ["₹", "₹ ", "Rs", "Rs ", "Rs. ", "$", "€"].flatMap((sign) =>
  ["5.50", "57", "570", "570.50", "1,570", "1,00,000"].flatMap((digits) => [
    `${sign}${digits}`,
    `−${sign}${digits}`,
    `Save ${sign}${digits} now`,
  ]),
)
const quoted = (text: string) => JSON.stringify(text)
/** As a build tool may write a string: no letter outside of ASCII. */
const escaped = (text: string) =>
  quoted(text).replaceAll(/[^ -~]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16)}`)
/** Next puts a second $ before a text that starts with one. */
const pageData = (text: string) =>
  `4:["$","p",null,{"children":${quoted(text.replace(/^\$/, "$$$$"))}}]`

describe("finds every amount in", () => {
  it.each<[string, string, (amount: string) => string]>([
    ["a script", "a.js", (amount) => `show(${quoted(amount)})`],
    ["a script without special letters", "a.js", (amount) => `show(${escaped(amount)})`],
    ["a template", "a.js", (amount) => `show(\`\${name} ${amount} \${name}\`)`],
    ["a script in a page", "a.html", (amount) => `<script>show(${quoted(amount)})</script>`],
    [
      "the data in a page",
      "a.html",
      (amount) => `<script>push(${quoted(pageData(amount))})</script>`,
    ],
    ["the data beside a page", "a.txt", pageData],
    [
      "JSON in a page",
      "a.html",
      (amount) => `<script type="application/json">${quoted(amount)}</script>`,
    ],
    ["a text", "a.html", (amount) => `<p>${amount}</p>`],
    ["a field", "a.html", (amount) => `<input value="${amount}"/>`],
    ["a style", "a.css", (amount) => `p::after{content:"${amount}"}`],
  ])("%s", (_, file, contentWith) => {
    expect(amounts.filter((amount) => !holdsAmount(file, contentWith(amount)))).toEqual([])
  })
})

it("finds an amount that is split over elements", () => {
  expect(holdsAmount("a.html", "<p>−<small>₹</small><!-- -->1,570</p>")).toBe(true)
})

it.each(["₹570", "Rs570", "$570", "$5.50"])("finds %s as a replacement", (amount) => {
  expect(holdsAmount("a.js", `text.replace("a", "${amount}")`)).toBe(true)
})

it("finds an amount in a note in a script", () => {
  expect(holdsAmount("a.js", "/* ₹570 */ start()")).toBe(true)
})

describe("takes for something else", () => {
  it.each([
    ["a part of a found text", "a.js", 'text.replace(/(a)/, "<b>$1</b> $10")'],
    ["the same, handed on", "a.js", 'swap("$2$1"); swap("$0")'],
    ["names and sums", "a.js", "const Rs1 = 0, $1 = 2, a = Rs1 + $1"],
    ["a sign before an unknown number", "a.js", "`₹${1 + a}`"],
    ["a list of signs", "a.js", '["₹", "Rs", "$", "€", 570]'],
    ["a reference in the data of a page", "a.txt", '4:["$10","$1a:props:0","$L5"]'],
    ["the same in a page", "a.html", `<script>push(${quoted('4:["$10","$1a:props:0"]')})</script>`],
    ["a hash in a page", "a.html", "<meta content=\"script-src 'sha256-a+Rs5/Rs5='\"/>"],
    ["a hash in the headers", "_headers", "  X: 'sha256-a+Rs5/Rs5='"],
  ])("%s", (_, file, text) => {
    expect(holdsAmount(file, text)).toBe(false)
  })
})
