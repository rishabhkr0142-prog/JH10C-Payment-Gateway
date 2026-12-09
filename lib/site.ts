import { BRAND } from "./brand";

/** Public site origin. Defaults to https://jh10cpay.online in production and localhost in dev. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.NODE_ENV === "production" ? BRAND.productionUrl : "http://localhost:3000")
).replace(/\/$/, "");
