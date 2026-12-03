export function isConfiguredAppOrigin(origin: string | undefined): boolean {
  if (!origin || !URL.canParse(origin)) return false;
  const url = new URL(origin);
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin) return false;

  return [process.env.APP_ORIGIN, ...(process.env.APP_ORIGINS || "").split(",")]
    .some(value => value?.trim() === origin);
}
