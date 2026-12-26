import type { CostumeSnapshot } from "../types";
import { validateSnapshot } from "../catalog/validate";
import { validateDeployedImages, validatePublicationImages } from "../catalog/publication-images";
import { getDatabase } from "./client";

export { ensureSchema, readSnapshots, updateProducts, type ProductUpdate } from "./catalog-runtime";

/** A costume is replaced in one statement, so readers cannot see a partial import. */
export async function upsertSnapshot(input: CostumeSnapshot): Promise<void> {
  const snapshot = validateSnapshot(input);
  await validateDeployedImages(await validatePublicationImages(snapshot));
  await getDatabase().execute({
    sql: `INSERT INTO catalog_snapshots (slug, snapshot) VALUES (?, ?)
      ON CONFLICT(slug) DO UPDATE SET snapshot = excluded.snapshot,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    args: [snapshot.costume.slug, JSON.stringify(snapshot)],
  });
}
