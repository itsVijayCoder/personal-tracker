import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import type { ReactNode } from "react"
import { firstPaintScript } from "@/components/preferences/first-paint"
import { ground } from "./ground"
import { InstallOffer } from "./install-offer"
import "./globals.css"

export const metadata: Metadata = {
  // No title: PageHeader draws it, together with the page.
  description: "What is safe to spend, what is coming, and what needs a decision.",
  appleWebApp: { capable: true, title: "Tracker", statusBarStyle: "default" },
}

export const viewport: Viewport = {
  // Up to the edges of the screen. The safe areas of tokens.css keep things clear of a notch.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: ground.day },
    { media: "(prefers-color-scheme: dark)", color: ground.night },
  ],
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
      <body>
        <InstallOffer />
        {children}
      </body>
    </html>
  )
}
