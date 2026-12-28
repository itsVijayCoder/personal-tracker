import type { GalleryEntry } from "@/components/gallery/entry"
import { Box } from "./box"
import { ListRow } from "./list-row"
import { Section } from "./section"
import { SectionLink } from "./section-link"

export const sectionLink: GalleryEntry = {
  name: "section-link",
  states: {
    "At the end of a title": () => (
      <Section
        title="Where it went"
        action={
          <SectionLink href="/gallery" label="Edit categories">
            Edit
          </SectionLink>
        }
      >
        <Box>
          <ListRow title="Food" value="₹5,680" />
        </Box>
      </Section>
    ),
  },
}
