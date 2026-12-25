import type { Metadata } from "next"
import localFont from "next/font/local"
import type { ReactNode } from "react"
import { firstPaintScript } from "@/components/preferences/first-paint"
import "./globals.css"

export const metadata: Metadata = {
  title: "Personal tracker",
  description: "What is safe to spend, what is coming, and what needs a decision.",
}

const hanken = localFont({
  src: "./fonts/hanken-grotesk.woff2",
  weight: "100 900",
  variable: "--font-hanken",
})

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script below adds attributes to <html> that React does not know about.
    <html lang="en-IN" className={hanken.variable} suppressHydrationWarning>
      <head>
        <script>{firstPaintScript}</script>
      </head>
      <body>{children}</body>
    </html>
  )
}
