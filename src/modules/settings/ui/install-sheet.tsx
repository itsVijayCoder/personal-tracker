import { ListRow } from "@/components/patterns/list-row"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"

const steps = {
  "home-screen": [
    { title: "Tap Share", note: "If you do not see it, open the menu of the browser first." },
    {
      title: "Tap Add to Home Screen",
      note: "If you do not see it, scroll down, or tap “More” or “View More”.",
    },
    { title: "Tap Add", note: "If it says “Open as Web App”, leave that on." },
  ],
  dock: [
    { title: "Open the File menu", note: "In the bar at the top of the screen." },
    { title: "Choose Add to Dock", note: "It is there from macOS Sonoma on." },
    { title: "Click Add", note: "You can change the name before." },
  ],
}

interface InstallSheetProps {
  /** Where the app goes. */
  to: keyof typeof steps
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** The steps in browsers where a page cannot open the question itself. */
export function InstallSheet({ to, ...sheet }: InstallSheetProps) {
  return (
    <ResponsiveSheet
      {...sheet}
      title="Install app"
      description="The app keeps its own sign-in, apart from this browser. Either of them may ask you to sign in again. Your passkey stays valid."
    >
      <ol className="list-decimal divide-y divide-border pl-5">
        {steps[to].map(({ title, note }) => (
          <li key={title}>
            <ListRow title={title} note={note} />
          </li>
        ))}
      </ol>
    </ResponsiveSheet>
  )
}
