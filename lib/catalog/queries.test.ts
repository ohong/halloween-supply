import { describe, expect, it } from "bun:test";
import { SNAPSHOTS } from "./fallback";
import { buildCostumeView, getAlternatives, getCostume } from "./queries";

describe("catalog queries", () => {
  it("buildCostumeView matches getCostume for every snapshot", async () => {
    for (const snapshot of SNAPSHOTS) {
      const syncView = buildCostumeView(snapshot);
      const asyncView = await getCostume(SNAPSHOTS, snapshot.costume.slug);
      expect(syncView).toEqual(asyncView);
    }
  });

  it("getAlternatives scoped by costumeSlug matches full-catalog filtering", async () => {
    const sample = SNAPSHOTS[0];
    const piece = sample.pieces[0];
    const scoped = await getAlternatives(SNAPSHOTS, piece.id, { costumeSlug: sample.costume.slug });
    const unscoped = await getAlternatives(SNAPSHOTS, piece.id);
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped).toEqual(unscoped);
  });
});
