// Bound the stored record, including padding, while requiring substantive text.
export const isOperationalEvidence = (value) =>
  typeof value === "string" && value.trim().length >= 8 && value.length <= 2000
