import type { NextConfig } from "next"

/** The gallery is in `next dev` and in the build that the tests look at, never in the real one. */
const forTests = process.env.GALLERY === "1"
const withGallery = forTests || process.env.NODE_ENV === "development"

const config: NextConfig = {
  output: "export",
  reactCompiler: true,
  pageExtensions: ["tsx", "ts", ...(withGallery ? ["dev.tsx"] : [])],
  ...(forTests && { distDir: "out-gallery" }),
}

export default config
