<!-- take-notes-session: "9a52a57a-2af9-54c1-9cbd-e379071b28c9" -->
# Halloween supply build learnings

<!-- take-notes-payload-sha256: 8c47b9c6ae5c4efea28f55c6d449bb2dbc42ded5f6e158830ad4613c994a499b -->
Coverage: This note covers one cloud session on Oct 24-25, 2026, plus a follow-up on Nov 28. The session saw the whole conversation. It did not see the 49 commits that another session pushed to `main` on Oct 24. Read `git log` for those. Decisions and work status are not in this note.

## Cloud sandbox limits (check these first)

- The cloud container has no `.env.local`. It has no keys at all. Add keys through the environment settings, or with the `request_credential` tool. Never paste keys in chat.
- The network policy blocked these hosts: `api.brightdata.com`, `api.stripe.com`, `vercel.com`, FalkorDB Cloud, `halloween.supply`, `etsy.com`, `cdn.shopify.com`, `ui.shadcn.com`, `registry.ai-sdk.dev`, `elements.ai-sdk.dev`, `paradigm.xyz`.
- These hosts worked: npm, PyPI, GitHub, `api.anthropic.com`.
- `WebFetch` failed with `getaddrinfo ENOTFOUND` for most sites. `WebSearch` worked, but it returns only titles, URLs and a short summary.
- The Stripe CLI is not installed in the container. The `stripe projects` commands need a machine that has it.
- The Vercel MCP tools could list projects and deployments, read build logs and fetch URLs behind Vercel login. They could not list env vars (403) or create sandboxes (403).
- A preview deployment runs on Vercel's open network. That gave a way to test merchant pages that the container could not reach. Push a throwaway branch with a probe route that is preview-only. Open it with `web_fetch_vercel_url`. Delete the branch after. The probe branch was `feat/sleepy-hawking-uf20f3`. The preview had no env vars set.

## Findings from the merchant probe

- Etsy returned 403 to a plain server-side fetch. It needs a proxy or unlocker service.
- Shopify stores work with plain fetch. Use `/search/suggest.json?q=...&resources[type]=product` to find handles. Use `/products/<handle>.js` for price, variants, stock and images.
- The sourced cowboy data says Shopping links or the unlocker were sometimes unusable. The pipeline then used public merchant pages and Shopify feeds.
- The open question "does a Shopping SERP call return a `shopping` array with prices?" was never answered in this session. `scripts/source/serp-probe.ts` answers it.

## Build gotchas

- `falkordb` fails to bundle in Turbopack with `o.BigInt is not a function`. Fix: `serverExternalPackages: ["falkordb"]` in `next.config.ts`.
- With `cacheComponents` on, a route file must not export `runtime`. Node is the default.
- With `cacheComponents` on, a GET route handler is prerendered. Call `await connection()` first when the route must run per request.
- A `"use cache"` page can cache a fallback result. A short graph outage then sticks for the cache lifetime. Use `cacheLife("minutes")`, not `"hours"`.
- AI SDK 7 differs from older docs. `streamText` takes `instructions`, not `system`. The step helper is `isStepCount`; `stepCountIs` is an alias. Structured output is `generateText({ output: Output.object({ schema }) })`.
- With `useChat` and client tools, pass `originalMessages` to `toUIMessageStreamResponse`. Without it, each tool-result continuation shows as a duplicate assistant message.
- Send the cart through the transport body with a function that reads a ref. Then the follow-up request after a tool call carries the new cart.
- `server-only` is not installed as a package. Scripts that import `lib/catalog.ts` need a Bun plugin stub for it (see `scripts/graph-check.ts`).
- `bunx next typegen` makes the route types. Run it before a standalone `tsc --noEmit`. A stale `.next` folder can cause false type errors.
- The shadcn and AI Elements registries were blocked in the cloud. Components were hand-built there. Install them from a machine with open network.
- `uvx --from "rembg[cli,cpu]" rembg` works. The first run took about 96 seconds, because it installs the package and downloads the model from GitHub.
- A local FalkorDB for tests: install the `falkordblite` wheel from PyPI. It bundles `redis-server` with `falkordb.so`. Run it on `localhost:6379` and set `FALKORDB_URL=redis://localhost:6379`.
- For UI tests, seed the local graph with clearly fake data ("Test Shop A", "TEST ..." titles). Never commit it.
- Playwright and Chromium are pre-installed in the cloud container. Use `require('playwright')`.

## Research: replace FalkorDB and Bright Data with Stripe Projects providers

- Stripe Projects is in public preview. Commands: `stripe projects catalog` (add `--json`), `stripe projects search <term>`, `stripe projects add`. The catalog changes often. Run it to see the current list.
- Directory: https://projects.dev/providers/
- Providers seen in search results: Supabase (database, auth, storage), Neon (Postgres), Turso (database), PlanetScale, Railway, Upstash (cache, search, database), Firecrawl (search and scrape), Vercel (hosting), AgentMail, AgentPhone, Algolia, Chatbase, Chroma, Clerk, Cloudflare, Daytona.
- Not found in the catalog: fal, Replicate, Exa, Tavily, Parallel. Check the live catalog before you rely on this.
- Suggested pick: Supabase for the data layer (Postgres joins cover the costume, piece, product, merchant graph; pgvector for similarity; Storage; Auth; Realtime). Firecrawl for search and scraping. Upstash for queues, cache and rate limits. Test Firecrawl against Etsy early, because Etsy blocks bots.
- Stripe skills are now available: `stripe:stripe-projects` and `stripe:stripe-directory`.

## Research: AI-native and viral ideas for Halloween

- Live "type any costume" sourcing. It runs the decompose, search, rank and flat-lay pipeline on demand. It streams progress on screen. Each result becomes a public, cached costume page.
- Photo to costume: upload a character or meme image and get the pieces to buy.
- Try-on: upload a selfie and get an image of you in the exact pieces. Make it a share card that links back to the cart.
- Group costumes: one link, each person picks a character and gives a size, and Stripe splits the payment.
- Arrives-by-Oct-31 ranking: rank by shipping time, prefer local pickup, drop pieces that cannot arrive in time.
- Budget and "I already own this" controls in the assistant.
- Order updates by text or email after checkout.
- A daily job that finds rising costume searches and sources them early.

## Research: 3D scene with the user's likeness (Paradigm merch style)

- The reference is https://www.paradigm.xyz/frontiers-2026/merch. The cloud could not open it. The behavior (camera moves to each item when you click it on the right) is from the user's description. The user's screenshot shows this disclaimer: "Product visuals are AI-generated 3D reconstructions provided for illustration only. They are not photographs and may not accurately reflect the colour, texture, print placement, size or finish of the physical product." Show a similar disclaimer.
- Four parts are needed:
  1. A try-on image model. It takes the selfie and the product cutouts and returns a full-body image. Options: Gemini image, OpenAI image, FLUX Kontext on fal or Replicate. A 2D image keeps the face better than single-photo 3D.
  2. Image to 3D. Options: Tripo and Meshy (hosted, can auto-rig humanoids), Rodin (geometric detail), TRELLIS.2 (MIT, self-host) and Hunyuan3D (self-host). Make product GLBs once per costume and cache them. Make the person GLB per user. It takes about 1-3 minutes.
  3. A viewer. React Three Fiber with drei `CameraControls`. Store a camera position and target per piece. Animate with `setLookAt` or `fitToBox`. Spark can render Gaussian splats in three.js if meshes look too flat.
  4. A queue and storage. Options: Upstash Workflow or Vercel Workflow for jobs; Supabase Storage or Vercel Blob for files. Ask for consent. Delete selfies after generation. Face data can fall under biometric laws such as Illinois BIPA.
- New env vars this would need: one image-model key, one 3D-provider key, one storage token.
- Sources:
  - https://www.3daistudio.com/blog/best-3d-model-generation-apis-2026
  - https://blenderai.org/compare/best-image-to-3d-ai
  - https://www.pixazo.ai/blog/best-open-source-3d-model-generation-apis
  - https://www.tripo3d.ai/blog/meshy-alternative
  - https://trellis2.com/blog/trellis-2-alternatives-image-to-3d
  - https://app.cinevva.com/guides/ai-3d-model-generators
  - https://web.volinga.ai/2025-turning-point-and-2026-trends-blog/
  - https://docs.firecrawl.dev/integrations/stripe-projects
  - https://projects.dev/providers/
  - https://docs.stripe.com/projects
  - https://docs.stripe.com/cli/projects/catalog

## Prompt to run next: fresh-context merge-blocker review

The first run of this review stopped early because of a usage limit. It produced no findings. Run it on the current `main`. Change the base commit in the diff command to the commit before the work you want reviewed.

````text
Review the diff `git -C /home/user/halloween-supply diff 5be5e82..HEAD` (a Next.js 16 + AI SDK 7 store; spec in brief.md) for MERGE-BLOCKING issues only: bugs that would break the brief's flow (home → costume page → swap → assistant records sizes → cart → POST /api/checkout → Stripe Checkout → success), security problems (trusting client prices, secrets leaking, unauthenticated cron, injection into Cypher), crashes on realistic input, or production build/runtime failures on Vercel. Ignore style, naming and nits. Do not edit files. For each finding give: file:line, the concrete input or state that breaks it, what happens, and a minimal fix. Verify each claim by reading the code (and running `bun test`, `bunx tsc --noEmit`, or small bun scripts if useful; a local FalkorDB with a fake test fixture is at redis://localhost:6379). Return at most 10 findings, most severe first, and say explicitly if you found none.
````
