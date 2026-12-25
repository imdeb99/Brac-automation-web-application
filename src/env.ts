// Loads .env before anything else reads process.env (db.ts needs DATA_DIR at import time).
import "dotenv/config";

export const IS_PRODUCTION = process.env.NODE_ENV === "production";
export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || "0.0.0.0";
export const DATA_DIR = process.env.DATA_DIR || "./data";
/** Addresses of the reverse proxies whose X-Forwarded-* headers are believed: IPs, CIDRs, `loopback`, `uniquelocal`. */
export const TRUST_PROXY = process.env.TRUST_PROXY || false;
export const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS || 24) * 60 * 60 * 1000;
