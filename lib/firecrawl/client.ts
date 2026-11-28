import { readCache, writeCache } from "../sourcing/cache";

import { workQueue } from "../sourcing/work-queue";

const ENDPOINT = (process.env.FIRECRAWL_API_URL || "https://api.firecrawl.dev").replace(/\/$/, "").replace(/\/v2$/, "") + "/v2";
// Search is an index lookup; only scrapes hold Firecrawl's small browser-job limit.
const slots = { search: workQueue(8), scrape: workQueue(2) };
let retryAt = 0;
// The plan allows about 10–13 calls a minute across search and scrape. Low-priority work leaves a reserve
// for main garments and checkout. Each server instance keeps its own window; Firecrawl's 429 still backstops it.
const PER_MINUTE = Number(process.env.FIRECRAWL_REQUESTS_PER_MINUTE) || 10;
const LOW_PRIORITY_RESERVE = Math.ceil(PER_MINUTE * 0.4);
const spent: number[] = [];
export type Priority = "high" | "low";

function spend(priority: Priority, endpoint: string) {
  const now = Date.now();
  while (spent.length && spent[0] <= now - 60_000) spent.shift();
  const allowed = PER_MINUTE - (priority === "low" ? LOW_PRIORITY_RESERVE : 0);
  if (spent.length >= allowed) throw new FirecrawlError(429, spent[spent.length - allowed] + 60_000 - now, endpoint, true);
  spent.push(now);
}

/** Whether a call at this priority would be sent now, so callers can route around Firecrawl without waiting. */
export function firecrawlHasBudget(priority: Priority = "high") {
  const now = Date.now();
  if (now < retryAt) return false;
  return PER_MINUTE - spent.filter(at => at > now - 60_000).length > (priority === "low" ? LOW_PRIORITY_RESERVE : 0);
}

export interface SearchResult {
  title: string;
  url: string;
  description?: string;
  image?: string;
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  status: number;
  html: string;
}

type RequestOptions = { cache?: boolean; timeoutMs?: number; signal?: AbortSignal; priority?: Priority };
type SearchOptions = RequestOptions & { limit?: number; excludeDomains?: readonly string[]; retryAt?: number; highlights?: boolean; images?: boolean };

export class FirecrawlError extends Error {
  constructor(public status: number, public retryAfterMs: number, endpoint: string, public overBudget = false) {
    super(overBudget ? `Firecrawl ${endpoint} skipped: per-minute budget spent.` : `Firecrawl ${endpoint} failed (HTTP ${status}).`);
  }
}

async function request<T>(endpoint: "search" | "scrape", body: object, timeoutMs: number, signal?: AbortSignal, priority: Priority = "high"): Promise<T> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw new Error("FIRECRAWL_API_KEY is not configured.");
  return slots[endpoint](signal, async () => {
    if (Date.now() < retryAt) throw new FirecrawlError(429, retryAt - Date.now(), endpoint);
    spend(priority, endpoint);
    const response = await fetch(`${ENDPOINT}/${endpoint}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs + 2000), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) {
      const retry = response.headers.get("retry-after");
      const milliseconds = retry && /^\d+(\.\d+)?$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - Date.now() : 0;
      if (response.status === 429) retryAt = Date.now() + Math.max(30_000, milliseconds || 0);
      throw new FirecrawlError(response.status, Math.max(0, milliseconds || 0), endpoint);
    }
    const payload = await response.json() as { success?: boolean; data?: T };
    if (payload.success !== true || !payload.data) throw new Error(`Firecrawl ${endpoint} returned no data.`);
    return payload.data;
  });
}

/** Discover merchant URLs, then scrape only shortlisted product pages. */
export async function searchWeb(query: string, opts: SearchOptions = {}): Promise<SearchResult[]> {
  const body = { query: query.trim().replace(/\s+/g, " "), limit: opts.limit ?? 10, country: "US",
    ...(opts.images ? { sources: ["web", "images"] } : {}),
    ...(opts.highlights !== undefined ? { highlights: opts.highlights } : {}),
    ...(opts.excludeDomains ? { excludeDomains: [...opts.excludeDomains].sort() } : {}),
  };
  if (opts.cache) {
    const hit = await readCache<SearchResult[]>("firecrawl-search", body);
    if (hit) return hit;
  }
  if (opts.retryAt && Date.now() < opts.retryAt) throw new FirecrawlError(429, opts.retryAt - Date.now(), "search");
  const timeout = opts.timeoutMs ?? 25_000;
  const data = await request<{ web?: SearchResult[]; images?: { title: string; url: string; imageUrl: string }[] }>("search", { ...body, timeout }, timeout, opts.signal, opts.priority);
  if (!Array.isArray(data.web)) throw new Error("Firecrawl search returned an invalid result list.");
  const images = opts.images ? (data.images ?? []).filter(item => typeof item.title === "string" && typeof item.url === "string" && typeof item.imageUrl === "string").map(item => ({ title: item.title, url: item.url, image: item.imageUrl })) : [];
  const pageKey = (value: string) => { try { const url = new URL(value); return `${url.origin}${url.pathname}`; } catch { return value; } };
  const imageByPage = new Map(images.map(image => [pageKey(image.url), image.image]));
  const withImages = data.web.map(result => ({ ...result, ...(imageByPage.has(pageKey(result.url)) ? { image: imageByPage.get(pageKey(result.url)) } : {}) }));
  const results = [...withImages, ...images].filter((item) => typeof item.url === "string" && /^https?:\/\//.test(item.url) && typeof item.title === "string");
  if (opts.cache) await writeCache("firecrawl-search", body, results);
  return results;
}

/** rawHtml preserves JSON-LD and variant data. Checkout always bypasses both caches. */
export async function fetchProductPage(url: string, opts: RequestOptions = {}): Promise<FetchedPage> {
  if (opts.cache) {
    const hit = await readCache<FetchedPage>("firecrawl-pages", { url });
    if (hit) return hit;
  }
  const timeout = opts.timeoutMs ?? 25_000;
  const data = await request<{
    rawHtml?: string;
    metadata?: { url?: string; sourceURL?: string; statusCode?: number; error?: string };
  }>("scrape", { url, formats: ["rawHtml"], onlyMainContent: false, maxAge: 0, timeout }, timeout, opts.signal, opts.priority);
  const status = data.metadata?.statusCode ?? 200;
  if (data.metadata?.error || status >= 400 || typeof data.rawHtml !== "string" || data.rawHtml.length < 500) {
    throw new Error("Firecrawl did not return a usable merchant page.");
  }
  const page = { url, finalUrl: data.metadata?.url ?? data.metadata?.sourceURL ?? url, status, html: data.rawHtml };
  if (opts.cache) await writeCache("firecrawl-pages", { url }, page);
  return page;
}
