import type { GalleryEntry } from "@/components/gallery/entry"
import { Input } from "@/components/ui/input"
import { FormField } from "./form-field"

export const formField: GalleryEntry = {
  name: "form-field",
  states: {
    Empty: () => (
      <FormField label="What was it?">
        <Input placeholder="Lunch" />
      </FormField>
    ),
    "Filled in, with a note": () => (
      <FormField label="Name" note="As you say it">
        <Input defaultValue="Lunch with friends" />
      </FormField>
    ),
    "With an error": () => (
      <FormField label="Name" error="Write a name">
        <Input />
      </FormField>
    ),
    "Not available": () => (
      <FormField label="Name">
        <Input disabled defaultValue="Main bank" />
      </FormField>
    ),
  },
}
