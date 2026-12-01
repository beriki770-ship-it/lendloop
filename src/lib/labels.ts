// Display labels for the enum values stored in Convex (convex/schema.ts).
export const CATEGORIES = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
} as const;

export const CONDITIONS = {
  new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Well used",
} as const;

export type Category = keyof typeof CATEGORIES;
export type Condition = keyof typeof CONDITIONS;
