import "server-only";

import { isDatabaseConfigured } from "./db/client";
import { readSnapshots } from "./db/catalog-runtime";
import { SNAPSHOTS } from "./catalog/fallback";
import * as query from "./catalog/queries";
import type { AlternativeFilters, CostumeSnapshot, CostumeView, PickReason, ProductOption, SharedMerchant } from "./types";

export type CatalogSource = "database" | "snapshot";
const CACHE_TTL_MS = 30_000;
let retryAfter = 0;
let cachedDb: { url: string; snapshots: CostumeSnapshot[]; expiresAt: number } | undefined;
let inflightDb: { url: string; promise: Promise<CostumeSnapshot[]> } | undefined;

/** Clear the process-local database snapshot cache after a catalog write. */
export function invalidateCatalogCache(): void {
  cachedDb = undefined;
  inflightDb = undefined;
}

/** The source is returned with its data, so concurrent requests cannot misreport it. */
export async function readCatalogs(): Promise<{ source: CatalogSource; snapshots: CostumeSnapshot[] }> {
  const now = performance.now();
  if (isDatabaseConfigured() && now >= retryAfter) {
    const url = process.env.TURSO_DATABASE_URL ?? "";
    if (cachedDb && cachedDb.url === url && now < cachedDb.expiresAt) {
      return { source: "database", snapshots: cachedDb.snapshots };
    }
    try {
      let pending = inflightDb?.url === url ? inflightDb.promise : undefined;
      if (!pending) {
        pending = readSnapshots().then((snapshots) => {
          if (!snapshots.length) throw new Error("Empty catalog");
          cachedDb = { url, snapshots, expiresAt: performance.now() + CACHE_TTL_MS };
          return snapshots;
        }).finally(() => {
          if (inflightDb?.promise === pending) inflightDb = undefined;
        });
        inflightDb = { url, promise: pending };
      }
      const snapshots = await pending;
      retryAfter = 0;
      return { source: "database", snapshots };
    } catch {
      retryAfter = performance.now() + CACHE_TTL_MS;
      console.warn("[catalog] database unavailable; serving bundled catalogs and retrying in 30 seconds");
    }
  }
  return { source: "snapshot", snapshots: SNAPSHOTS };
}

export async function getCostume(slug: string): Promise<CostumeView | null> {
  return query.getCostume((await readCatalogs()).snapshots, slug);
}

export async function getAlternatives(pieceId: string, opts: AlternativeFilters = {}): Promise<ProductOption[]> {
  return query.getAlternatives((await readCatalogs()).snapshots, pieceId, opts);
}

export async function getMerchantCatalog(merchantId: string, costumeSlug: string): Promise<ProductOption[]> {
  return query.getMerchantCatalog((await readCatalogs()).snapshots, merchantId, costumeSlug);
}

export async function getFewestShops(productIds: string[]): Promise<SharedMerchant[]> {
  return query.getFewestShops((await readCatalogs()).snapshots, productIds);
}

export async function getPickPath(productId: string, pieceId: string): Promise<PickReason | null> {
  return query.getPickPath((await readCatalogs()).snapshots, productId, pieceId);
}

export async function getProductOption(productId: string, pieceId: string): Promise<ProductOption | null> {
  return query.getProductOption((await readCatalogs()).snapshots, productId, pieceId);
}
