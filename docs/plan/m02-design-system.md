# M2 Design system and navigation

**Vision:** the approved look, as parts. After this milestone a screen is arranged, never styled.

**Builds:** tokens, fonts and themes; shadcn on Base UI; the patterns marked M2 in [ui.md](../engineering/ui.md); the gallery; the app shell with navigation on phone and desktop.
**Not here:** horizon, charts, pickers and list editors, which come with the first screen that uses them.
**Branch:** `feat/m02-design-system`
**Read:** the [design system](../design/design-system.html) page, all of it; spec 3 "Places", 6 "Components", 7 "Quality"; the prototype's navigation, sheets and rows. The prototype's source is inside `prototype.html`: its CSS has the exact values.
**Skills:** `shadcn`, `tailwindcss`, `vercel-composition-patterns`, `emil-design-eng`, `better-accessibility`

## Contracts

```tsx
<Amount value={paise} size="figure | title | row | note" tone="plain | in | out | moved | muted" sign="auto | always | never" />
<ResponsiveSheet open onOpenChange title description? size="content | full">…</ResponsiveSheet>
<ListRow lead? title note? value? onPress? href? tone? />
<Section title action?><Box><ShowMore items={…} first={3}>{(item) => <ListRow …/>}</ShowMore></Box></Section>
<Stepper value onChange min max step unit format label />
<ChoiceRow value onChange options={[{ value, label, icon? }]} label />
<SettingRow title value control />
<Meter value max tone label />
<SplitBar parts={[{ key, label, value, colour }]} label />
<Keypad onKey={(key: KeypadKey) => void} />        // "0".."9" "." "+" "-" "÷" "×" "back"
<PinPad length={6} onComplete tries? />
showUndo({ message, onUndo })
```

`src/app/places.ts` lists the places once: name, route, icon, area, whether it is built, and where it appears. The bar, the side navigation and the menu are drawn from it.

`usePreferences()` holds `theme`, `sky`, `buttons`, `motion`, `sign`, `grouping` and `hidden`. It is kept on the device and applied before the first paint by one small inline script. M10 connects it to the stored settings.

## Tasks

### 1. `feat(ui): fill shadcn with the design tokens`

- `components.json` (Base UI), `src/app/tokens.css` with day and night values, four skies, four button colours, eight account colours, spacing, corners, curves and times; Hanken Grotesk stored in the app, with ₹ from the system font at 70%.
- The first-paint script sets the attributes on `<html>`.
- **Tests:** every text and mark pair of the design system page is measured, 152 in all: text 4.5, marks 3. A theme is applied before the first paint, with no flash (browser). `data-motion="calm"` and the phone's setting both remove movement.

### 2. `feat(ui): show every component state in a gallery`

- `src/app/gallery/page.dev.tsx`, included through `pageExtensions` in development and tests only. Each pattern registers its states in `<name>.gallery.tsx`.
- **Tests:** the real build has no gallery; every file in `components/patterns` has a gallery entry; axe passes on it, day and night, at 390, 1100 and 200% text.

### 3. `feat(ui): draw amounts one way everywhere`

- `Amount`, and `AnimatedAmount` for the lead figure: counts to the new value over 650 ms, only when it changed.
- Hidden amounts are dots of a fixed length, so the size of the number does not show. A screen reader hears "hidden".
- **Tests:** each size, tone and sign; hidden gives the same text for ₹7 and ₹7,00,000.

### 4. `feat(ui): add rows, boxes and sheets`

- `AreaDot`, `ListRow`, `Section`, `Box`, `ShowMore`, `ResponsiveSheet`, `UndoToast`.
- **Tests:** three rows, then "Show all" opens the rest in place and moves focus to the fourth; a sheet moves focus in and back, closes with Escape, by pulling down and by tapping outside, and stays above the phone's keyboard; a second toast replaces the first and its Undo undoes the second.

### 5. `feat(ui): add steppers, choices and setting rows`

- `Stepper`, `ChoiceRow`, `SettingRow`, `FormField` with its error.
- **Tests:** the stepper stops at its limits, repeats while held and accepts typing; choices move with the arrow keys; an error is announced and linked to its field.

### 6. `feat(ui): add meters and split bars`

- `Meter`, `SplitBar`, `RangeBar`.
- **Tests:** parts always fill exactly 100%, however small one is; a part of zero is not drawn but stays in the text version; over the maximum is full and says so.

### 7. `feat(ui): add keys for amounts and for the MPIN`

- `KeyGrid` under `Keypad` and `PinPad`.
- **Tests:** taps and the computer's keys give the same events; two fast taps count twice; the MPIN's digits are never in the page's text or in an autofill suggestion.

### 8. `feat(app): move between the places on phone and desktop`

- `AppShell`, `TabBar` with Add in the centre, `SideNav` from 900, `MoreMenu`, `PageHeader` with Back. Each place has a page that says what it will hold. Only built places are shown, so the bar grows with the milestones.
- The web app manifest, icons made from one SVG, theme colours for day and night, and the settings that let an iPhone open it full screen from the Home Screen.
- **Story:** walk through the places by touch, by mouse and by keyboard at both sizes; Back returns to where you were; the current place is announced; nothing scrolls sideways at 360.

## Review focus

1. Text at 200%: the tab bar and the two buttons of a pair still work (task 2).
2. Safe areas on a phone with a notch, in both directions (task 8).
3. A sheet inside a sheet: Escape closes only the top one (task 4).
4. High-contrast and forced-colours modes keep borders and focus visible (task 2).
5. A sum of twelve digits does not break a row at 360 (task 3).

## Done when

- Every pattern marked M2 is in the gallery with all its states, and matches the design system page side by side, by day and night.
- No file outside `tokens.css` holds a raw colour, and the lint rule proves it.
- First load of the start page is under 200 KB compressed.
