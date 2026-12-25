import { ESLint } from "eslint"
import tseslint from "typescript-eslint"

// The pretended files are not part of any TypeScript project, so the rules that need types are off.
const eslint = new ESLint({
  overrideConfig: [
    tseslint.configs.disableTypeChecked,
    { languageOptions: { parserOptions: { projectService: false } } },
  ],
})

// Loading the configuration takes seconds. Done here, it does not count as time of the first test.
await eslint.lintText("", { filePath: "src/shared/x.ts" })

/** Lints a piece of text as if it were saved at `filePath`, and gives the rules it breaks. */
export async function brokenRules(filePath: string, code: string, about: RegExp) {
  const results = await eslint.lintText(code, { filePath })
  const messages = results.flatMap((result) => result.messages)
  const broken = messages.find((message) => message.fatal)
  if (broken) throw new Error(`${filePath} cannot be read: ${broken.message}`)
  return messages.map((message) => message.ruleId ?? "").filter((rule) => about.test(rule))
}
