import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FormField } from "./form-field"
import { SheetForm } from "./sheet-form"

const nothing = () => undefined

export const sheetForm: GalleryEntry = {
  name: "sheet-form",
  states: {
    "Of something new": () => (
      <SheetForm save="Add account" onSave={nothing}>
        <FormField label="Name">
          <Input placeholder="Joint account" />
        </FormField>
      </SheetForm>
    ),
    "Waiting for its answer": () => (
      <SheetForm save="Try again" onSave={nothing} isHeld>
        <FormField label="Name">
          <Input defaultValue="Joint account" />
        </FormField>
      </SheetForm>
    ),
    "Of something that can be taken away": () => (
      <SheetForm
        save="Save changes"
        onSave={nothing}
        below={
          <Button variant="destructive" size="wide">
            Close this account
          </Button>
        }
      >
        <FormField label="Name" error="Give it a name.">
          <Input />
        </FormField>
      </SheetForm>
    ),
  },
}
