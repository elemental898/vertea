/** 0 renders nothing; 1–3 are the three swatches a priority dot can wear. */
export const PRIORITY_COLORS: Record<number, string> = {
  1: "#22c55e",
  2: "#f97316",
  3: "#ed544b"
};

export const PRIORITY_LEVELS = [0, 1, 2, 3] as const;
