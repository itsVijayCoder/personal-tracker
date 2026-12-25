import next from "eslint-config-next/core-web-vitals"
import nextTypeScript from "eslint-config-next/typescript"
import { defineConfig, globalIgnores } from "eslint/config"
import tseslint from "typescript-eslint"

export default defineConfig(
  globalIgnores([".next/", "out/", "coverage/", "docs/", "next-env.d.ts"]),
  next,
  nextTypeScript,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true } },
    // eslint-plugin-react cannot find the version itself under ESLint 10.
    settings: { react: { version: "19.3" } },
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
)
