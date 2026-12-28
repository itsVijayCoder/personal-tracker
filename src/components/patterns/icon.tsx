/** The icons of the design, drawn with one line in a square of 24. */
const lines = {
  home: "M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  money: "M4 7h16v12H4zM4 11h16M15 15h2",
  health: "M3 12h4l3-7 4 14 3-7h4",
  ideas: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.1A6 6 0 0 0 12 3z",
  documents: "M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h4",
  settings:
    "M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  menu: "M4 7h16M4 12h16M4 17h16",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4",
  edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  back: "M15 5l-7 7 7 7",
  forward: "M9 5l7 7-7 7",
  backspace: "M21 5H9l-6 7 6 7h12zM17 9.5l-5 5M12 9.5l5 5",
  check: "M5 12l5 5 9-10",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  fingerprint:
    "M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2",
  look: "M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5 1-2.5 2.5-2.5H18a3 3 0 0 0 3-3C21 7 17 3 12 3zM8 11h.01M11 7.5h.01M15.5 8h.01",
  data: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  food: "M7 3v6a2.5 2.5 0 0 0 5 0V3M9.5 11.5V21M17 3c-2 1-3 3.5-3 6.5V13h3zM17 13v8",
  coffee:
    "M5 9h12v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M9 3v2.5M13 3v2.5",
  groceries: "M3 9h18l-2 11H5zM8 9l3-6M16 9l-3-6M9 13v3M15 13v3",
  bills: "M13 3L5 14h6l-1 7 8-11h-6z",
  calendar: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4",
  subscription: "M4 11a8 8 0 0 1 14-4.5L20 8M20 4v4h-4M20 13a8 8 0 0 1-14 4.5L4 16M4 20v-4h4",
  shopping: "M5 8h14l1 13H4zM9 11V7a3 3 0 0 1 6 0v4",
  travel: "M5 4h14a1 1 0 0 1 1 1v12H4V5a1 1 0 0 1 1-1zM4 11h16M7 17v3M17 17v3M8 14h.01M16 14h.01",
  fuel: "M5 21V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v16M4 21h11M7.5 8h4M14 11h2a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0V9l-3-3",
  plane: "M3 13l18-8-6 15-3-6zM12 14l4-5",
  ticket: "M4 7h16v3.5a1.5 1.5 0 0 0 0 3V17H4v-3.5a1.5 1.5 0 0 0 0-3zM14 7v10",
  care: "M12 20S4 15 4 9.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15 12 20 12 20z",
  learn: "M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14",
  work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  tool: "M14 6a4 4 0 0 0-5 5l-6 6 3 3 6-6a4 4 0 0 0 5-5l-3 3-3-3z",
  gift: "M4 11h16v9H4zM3 8h18v3H3zM12 8v12M12 8C9 8 7 7 7 5s3-2.5 5 3c2-5.5 5-5 5-3s-2 3-5 3",
  kids: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 10h.01M15 10h.01M8.5 14.5a4.5 4.5 0 0 0 7 0",
  people:
    "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3 19a6 6 0 0 1 12 0M16 6a3 3 0 0 1 0 5M18 14a6 6 0 0 1 3 5",
  person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5 20a7 7 0 0 1 14 0",
  pet: "M7 12a5 5 0 0 1 10 0c0 3 2 4 2 6s-3 2-7 2-7 0-7-2 2-3 2-6zM6 5v3M10 3v3M14 3v3M18 5v3",
  festival: "M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3",
  phone: "M8 3h8v18H8zM11 18h2",
  bank: "M4 10l8-6 8 6zM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16",
  card: "M3 6h18v12H3zM3 10h18M7 15h3",
  cash: "M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 10v4M18 10v4",
  wallet: "M4 7h14a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 7l11-3v3M16 13h.01",
  savings: "M7 8h10l1 12H6zM8 4h8v4H8zM9 13h6",
  chart: "M4 20h16M6 15l4-4 3 3 5-7",
  percent: "M6 18L18 6M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M16 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  star: "M12 4l2.4 5 5.6.7-4 3.9 1 5.4-5-2.6-5 2.6 1-5.4-4-3.9 5.6-.7z",
  flag: "M6 21V4h11l-2 4 2 4H6",
  other: "M6 12h.01M12 12h.01M18 12h.01",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  swap: "M4 8h14l-4-4M20 16H6l4 4",
  close: "M6 6l12 12M18 6L6 18",
}

export type IconName = keyof typeof lines

/** Says nothing to a screen reader, so what it stands for is written or labelled beside it. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={lines[name]} />
    </svg>
  )
}

export const iconNames = Object.keys(lines) as IconName[]
