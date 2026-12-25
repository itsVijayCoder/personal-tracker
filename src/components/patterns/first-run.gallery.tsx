import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FirstRun } from "./first-run"
import { FormField } from "./form-field"

export const firstRun: GalleryEntry = {
  name: "first-run",
  states: {
    "One step": () => (
      <div className="h-150 overflow-y-auto rounded-2xl contain-layout">
        <FirstRun
          step={{ now: 1, of: 3 }}
          title="Set up your tracker"
          note="Enter the code you chose when you deployed it."
          foot={<Button size="wide">Create passkey</Button>}
        >
          <FormField label="Set-up code" error="This code is not right.">
            <Input autoComplete="off" />
          </FormField>
        </FirstRun>
      </div>
    ),
  },
}
