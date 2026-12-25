import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { ButtonPair } from "./button-pair"

export const buttonPair: GalleryEntry = {
  name: "button-pair",
  states: {
    "Two choices": () => (
      <ButtonPair>
        <Button variant="secondary">Not yet</Button>
        <Button>Mark renewed</Button>
      </ButtonPair>
    ),
    "Not available": () => (
      <ButtonPair>
        <Button variant="secondary" disabled>
          Not yet
        </Button>
        <Button disabled>Mark renewed</Button>
      </ButtonPair>
    ),
    "The main button of a page": () => <Button size="wide">Log weight</Button>,
    Delete: () => (
      <Button variant="destructive" size="wide">
        Delete this entry
      </Button>
    ),
  },
}
