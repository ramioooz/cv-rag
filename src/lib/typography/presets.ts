export const typographyPresets = [
  { id: "technical", name: "Technical", description: "Space Grotesk headings · Inter body" },
  { id: "editorial", name: "Editorial", description: "Lora headings · Source Sans 3 body" },
] as const;

export type TypographyPreset = typeof typographyPresets[number]["id"];
export const defaultTypography: TypographyPreset = "technical";
export function isTypographyPreset(value: unknown): value is TypographyPreset {
  return typographyPresets.some(preset => preset.id === value);
}
