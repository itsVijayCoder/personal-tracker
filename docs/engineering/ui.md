# Interface

The approved look is the [prototype](../design/prototype.html) and the [design system](../design/design-system.html). Open both in a browser before building a screen. Match them. A new visual idea is a question for the owner, not a decision while building.

## Three levels

1. `components/ui`: shadcn on Base UI, added with its CLI. Changed only through tokens and variants, so it can be updated.
2. `components/patterns`: our shared components. The table below is the whole list.
3. `modules/*/ui`: screens. They arrange levels 1 and 2. They contain layout classes, never a colour, size, radius, shadow or curve of their own.

If a screen needs a look that no pattern has, extend a pattern. If two modules draw the same thing, it is a pattern.

## Patterns

| Component | Shows | Arrives in |
|---|---|---|
| `Amount` | A sum in the owner's format, with the small rupee sign, sign handling and hidden state. The only way money is drawn. | M2 |
| `AnimatedAmount` | The lead figure. Counts to a new value. | M2 |
| `ButtonPair` | Two choices side by side, or three with short names, in a stack when text is large | M2 |
| `AreaDot`, `ListRow`, `Section`, `Box`, `ShowMore` | Rows, grouped boxes, three rows then "Show all" | M2 |
| `Icon` | The icons of the design, all in one file | M2 |
| `PageHeader`, `AppShell`, `TabBar`, `SideNav`, `MoreMenu` | Navigation | M2 |
| `ResponsiveSheet` | A sheet from below on phones, a dialog on desktop. One drawer does both, so that turning a tablet keeps what was typed. | M2 |
| `Stepper`, `ChoiceRow`, `SettingRow`, `FormField` | Choices and values | M2 |
| `Meter`, `UsedBar` in a `ListRow`, `SplitBar` with `PartKey`, `RangeBar` | Parts and limits, and the colour of a part beside its name | M2 |
| `KeyGrid`, `Keypad`, `PinPad` | Keys. The last two are made of the first. | M2 |
| `UndoToast` | What changed, with Undo and sometimes a link to go on elsewhere, or why it was not saved, with Try again | M2 |
| `SkyScreen`, `SkyCover`, `FirstRun` | A whole screen under the clear sky: the lock, sign-in and each step of set-up. `SkyCover` hides the page while the app is put away. | M4 |
| `CodeList`, `CheckRow` | Recovery codes, and "I have saved these" | M4 |
| `ListEditor`, `IconGrid`, `ColourRow` | Lists the owner defines: add, open and put in order, in one box or in groups | M6 |
| `ChoicePills`, `ChoiceList`, `NameChips` | One of the owner's own things, one of a few that need a sentence, and names inside something | M6 |
| `SheetForm`, `AmountInput` | The frame of every form in a sheet, held while its answer is on the way, and an amount in it. A stored amount stays hidden while amounts are. | M6 |
| `RowsLoading`, `TryAgain` | A list on its way, and what could not be read | M6 |
| `AmountDisplay`, `CategoryGrid`, `AccountPicker`, `DayPicker` | The money screen: the amount that is typed with what it will do, and what is chosen | M7 |
| `PanelChips` | Chips that open in one space, which the keypad fills at rest. Whoever opens one keeps the focus, and the form moves only to show what has it. | M7 |
| `AddButton` | The round plus beside the title of a part, for one more of what is in it | M11 |
| `Slider` | An amount that is tried out, with what it comes to in words below it | M11 |
| `ChipRow`, `AddName`, `AddInPlace` | Small things to pick in one line, a field that makes one more, and a button that turns into it | M7 |
| `TransferSides` | Where money leaves and where it arrives, with a button that swaps them | M7 |
| `LineInput`, `QuickActions` | A field that may stay empty, and what is done most often on a page | M7 |
| `SearchField` | Finds something in the list below it | M7 |
| `Horizon`, `SwipeCard`, `DecisionStack`, `GlanceTile` in `GlanceTiles` | Home | M9 |
| `SkyFrame`, `FlatSky`, `SkyFigure`, `MoreButton` | The sky of Home around its line, the same without a figure, the figure between its words, and More at the top right of every page of a phone | M9 |
| `SkyHeader`, `BetweenArrows` | The sky at the top of a place with a figure and more than one page, and one of many, such as a month, between two arrows | M10 |
| `PartsInSky` | What the figure in the sky is part of: one tall bar, and each part with its amount | M11 |
| `SectionLink` | From the title of a part to the page with all of it | M10 |
| `ChartFrame` | A chart with all it shows in a table for a screen reader. Every chart stands in one. | M10 |
| `Skyline`, `PairedBars`, `MonthBars`, `TrendLine` | Days as bars under the sky, two amounts or one for each month, and how something went over time, by month or in steps by day. One scale for all in `chart-scale.ts`, with zero always in it. | M10 |
| `WalletStack` | Accounts as cards over each other, one of them whole | M10 |
| `SwatchRow`, `LookPreview` | Colours of the app chosen by looking at them, and a small Home in the look that is chosen | M10 |

`/gallery` shows every pattern in every state, by day and night. It exists in development and tests only: `pnpm dev`, or `pnpm build:gallery` into `out-gallery/`. A pattern `<name>.tsx` describes its states in `<name>.gallery.tsx`, which `src/app/gallery/entries.ts` lists. A pattern without a gallery entry is not finished. Every state there is checked for contrast, focus, 200% text, forced colours and calm movement, so a state that is not shown is not checked.

## Tokens

`src/app/tokens.css` is the one file with raw values. It fills shadcn's variables and adds ours. Values come from the design system page.

- Colours carry meaning: blue is money, green is health, orange is ideas, violet is documents. Amber means close to a budget, red means over or delete.
- Day and night stand side by side in `light-dark(day, night)`, so a theme is one line of CSS and follows the device without a script.
- `data-theme`, `data-sky`, `data-buttons` and `data-motion` on `<html>` choose a set. A component never asks which one is active. The first of each set has its name in `tokens.css` as well, so that a swatch can show it inside a page that has another one.
- `components/preferences` keeps the choices on the device. It is with the components because `Amount` reads the sign and the grouping. A script in the page sets the attributes before anything is drawn. Once the app is unlocked, what is stored for the owner takes its place, so a choice follows them to every device.
- Hidden amounts are hidden everywhere: `Amount` and `useWriteAmount` write dots, a chart keeps its shape and loses its numbers, and nothing says which way an amount goes. Only what somebody types can be read. `tests/e2e/hidden-amounts.spec.ts` follows every link and opens every sheet to look for a figure.
- What cannot read a CSS variable gets its colour from the same file through `scripts/tokens.mjs`: the theme colours and the manifest in `next.config.ts`, and the app's icon, which `node scripts/icons.mjs` draws again.
- Sizes and corners use Tailwind's names, such as `text-3xl` for the title of a page. `cn` does not know other names and would drop them.
- Text contrast is at least 4.5, dots and lines at least 3. A test measures every pair in the token file.

## Phone first

- Built at 390 wide, checked at 360, then 900 and wider. Content never scrolls sideways.
- Touch targets are at least 44. Inputs are at least 16 px, so iPhone does not zoom.
- Safe areas are respected, through `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left`. The page does not bounce, and controls do not select text.
- Desktop, from 900: side navigation of 176, wider when text is large, two columns with a gap of 34, sheets become dialogs 420 wide.

## Places

`src/app/places.ts` lists what the navigation shows. A place joins with its first page, in `src/app/(places)/`, where the layout gives it the navigation, Add and Undo. Sheets, the undo message and a long list that is the whole page load right after the page, which works without them. What comes before the app is in `src/app/(door)/`, without navigation.

## Every screen has five states

Loading (skeleton in the shape of the content, no spinner), empty (says what to do next), filled, failed (says what happened, with Retry) and offline. They are part of the task that builds the screen.

## Motion

- Curves and times are tokens: press 140 ms, content 380, sheet 420, drag spring 0.42 s with damping 0.92.
- Motion library for drags and springs, CSS for the rest. Animate `transform` and `opacity` only. While the horizon is dragged, `--warmth` of the sky changes too, as the one colour. Its line is drawn anew only when its figures change.
- `moves.ts` holds what a script moves, the drag spring among it, and `drag.ts` follows a finger. Of Motion only `spring` is used, as all of `animate` would take 31 KB of a first load.
- "Calm" and the phone's reduced-motion setting remove movement. Values still change.

## Accessibility: WCAG 2.2 AA

- Every gesture has a button or a key that does the same.
- `Horizon` and `Skyline` are sliders to a screen reader, with the day and the amount read out.
- Opening a sheet moves focus in, closing returns it. Nothing traps the keyboard.
- What has the focus is all in sight, with the line around it, also above a row that stays at the end of a sheet.
- Works at 200% text. Colour never carries meaning alone.
- axe runs on every page in the browser tests, by day and night.

## Words

- Say what happens: "Cancel it", "Save ₹570". Never "OK" or "Submit".
- Lead with the outcome: "₹649 freed before payday".
- Never scold. Never use a word that needs explaining.
- An empty screen says what to do next.
- Dates are "Tuesday" within a week, then "6 Jan".
- Text on screen lives beside the component that shows it. Text the spec fixes is copied exactly.
