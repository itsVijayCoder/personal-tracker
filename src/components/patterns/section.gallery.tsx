import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { Box } from "./box"
import { Icon } from "./icon"
import { ListRow } from "./list-row"
import { Section } from "./section"

export const section: GalleryEntry = {
  name: "section",
  states: {
    "With a button": () => (
      <Section
        title="Waist"
        action={
          <Button size="sm" variant="secondary">
            <Icon name="plus" />
            Add
          </Button>
        }
      >
        <Box>
          <ListRow title="88 cm" note="Last Sunday" />
        </Box>
      </Section>
    ),
    "With a few words": () => (
      <Section title="BMI" action="26.5 at 172 cm">
        <Box>
          <ListRow title="Healthy" value="55 to 74 kg" />
        </Box>
      </Section>
    ),
    "With a title only": () => (
      <Section title="Expiring soonest">
        <Box>
          <ListRow title="Passport" value="230 days" />
        </Box>
      </Section>
    ),
  },
}
