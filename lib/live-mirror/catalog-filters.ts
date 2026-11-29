import { COLORS, MATERIALS, PRICE_CEILINGS, STYLES } from "./catalog-tags";
import type { DecisionAnswer, DecisionQuestion } from "./voice-decisions";

/** Asked alongside the outfit questions so a catalog request needs no separate filter call. */
export const catalogFilterNames = ["catalog_intent", "catalog_category", "catalog_color", "catalog_material", "catalog_style", "catalog_max_price", "catalog_scope"] as const;
export type CatalogFilterName = typeof catalogFilterNames[number];
export type CatalogFilterAnswers = Partial<Record<CatalogFilterName, string>>;
type FilterLook = { pieces: readonly { id: string; name: string; category: string }[] };

// Same threshold as minimumEditConfidence: weak choices must not drive filters.
const minimumConfidence = 0.4;
const short = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Catalog rows spell the same category with different capitalization. */
export function catalogCategories(looks: readonly FilterLook[]) {
  const categories = new Map<string, { pieceIds: Set<string>; names: Set<string> }>();
  for (const look of looks) for (const piece of look.pieces) {
    const name = piece.category.trim().toLowerCase();
    const group = categories.get(name) ?? { pieceIds: new Set(), names: new Set() };
    group.pieceIds.add(piece.id); group.names.add(piece.name); categories.set(name, group);
  }
  return categories;
}

const choice = (name: CatalogFilterName, instructions: string, choices: DecisionQuestion["choices"]): DecisionQuestion => ({ type: "choice", name, instructions, choices });

export function catalogFilterQuestions(looks: readonly FilterLook[]): DecisionQuestion[] {
  const any = { value: "any" };
  return [
    choice("catalog_intent", "For a catalog request: show = find or browse products; add = put a product into the CURRENT outfit (add, use, swap, borrow, try the second one); switch = change to a WHOLE other costume; explain = a question needing prose (compare, materials, sizes, merchants, stock).",
      [{ value: "show" }, { value: "add" }, { value: "switch" }, { value: "explain" }]),
    choice("catalog_category", "Product category asked for; any if none or several.", [any, ...[...catalogCategories(looks)].map(([value, group]) => ({ value, description: short([...group.names].slice(0, 3).join(", "), 60) }))]),
    choice("catalog_color", "Color asked for; any if none.", [any, ...COLORS.map(value => ({ value }))]),
    choice("catalog_material", "Material asked for; any if none.", [any, ...MATERIALS.map(value => ({ value }))]),
    choice("catalog_style", "Style or vibe asked for; any if none.", [any, ...STYLES.map(value => ({ value }))]),
    choice("catalog_max_price", "Per-product price limit: the largest ceiling not above it. any if none; a total outfit budget is not a product limit.", [any, ...PRICE_CEILINGS.map(value => ({ value: String(value) }))]),
    choice("catalog_scope", "other_costumes if the request says other, different or another costume; this_costume if only this look; else any.", [any, { value: "other_costumes" }, { value: "this_costume" }]),
  ];
}

export function catalogFilterAnswers(answers: readonly DecisionAnswer[]): CatalogFilterAnswers {
  const result: CatalogFilterAnswers = {};
  for (const answer of answers) {
    const name = catalogFilterNames.find(item => item === answer.name);
    if (name && answer.type === "choice" && answer.choice && typeof answer.confidence === "number" && answer.confidence >= minimumConfidence && answer.confidence <= 1) result[name] = answer.choice;
  }
  return result;
}
