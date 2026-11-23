export function authConfig() {
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new Error("AUTH_NOT_CONFIGURED");
  const url = new URL(appUrl);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("AUTH_NOT_CONFIGURED");
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:")
    throw new Error("AUTH_NOT_CONFIGURED");
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error("AUTH_NOT_CONFIGURED");
  return { origin: url.origin, secure: url.protocol === "https:" };
}
