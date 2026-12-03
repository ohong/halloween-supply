# Halloween Supply — current work

Updated December 3, 2026. `origin/main` is `64f7fc8` (PR #39, November 28).
Quality CI passes on that commit. The last hosted verification was of `311a8f7`
on November 6. No one has verified that production serves `64f7fc8`.

The ten-item campaign from November 5 still defines the product work. See the
[campaign ledger](docs/swarm/2026-11-05/README.md),
[open loops](docs/swarm/2026-11-05/open-loops.md), and
[production report](docs/verification/production-2026-11-06.md). The open-loops
file was last updated on November 6, so its PR #25 and #27 rows are stale. The
current state of those PRs is below.

## Merged since November 6

| PR | What landed | Not verified |
| --- | --- | --- |
| #37 launch guards | Stripe webhook writes idempotent `orders` rows. Checkout refuses live keys until the webhook secret is set. Adds PostHog errors, BotID on paid routes, the `guardProvider` kill switch and concurrency cap, and the `bun run check` CI gate. | A real BotID 403 on Vercel, checkout metadata on a paid session, and the 429 busy path. |
| #25 Gemini Live voice | Second voice backend behind `LIVE_VOICE_PROVIDER=gemini` or `?voice=gemini`. OpenAI stays the default. | Real camera and Lucy frames in a live session. Microphone, interruption, long-session, and Safari checks. The key is on the Free Tier. |
| #39 mirror latency | Catalog filters folded into Decisions calls, neighbouring looks prefetched, stage timing logs. Includes the #40 redesign: costume rack, arched mirror, before overlay, voice speed policy, and `scripts/tag-catalog.ts`. | Live Decisions routing. Every call returned 429 `insufficient_quota` on the OpenAI account. |
| #27 OpenCV competition docs | Report, reproduce, responsible use, Devpost draft, and video script under `docs/opencv-competition/`. | Rewritten against current source on `oh-competition-docs`; see Open item 1. |
| #38 session notes | `notes/2026-11-28-halloween-supply-build-learnings.md`. | No code change. |

PR #40 was closed without merging. Its content is on main through #39, so
`oh-live-mirror-rebase` is safe to delete when you want to.

## Open

1. **Competition docs: rewritten on `oh-competition-docs` (December 3).** The
   docs now match current source: Luna is the default, OpenCV is an opt-in
   supplement that falls back to Luna, and no COOL result is claimed. Every
   relative link resolves. `infra/` and `eval/` stay on the unmerged
   `oh-cv-aws` and `oh-cv-eval` branches and are named, not linked. Next: open
   a PR, then fill the Devpost TODO(Oscar) items (video, repo access, team).
2. **OpenAI key rotation.** A new key in 1Password answers HTTP 200. Oscar
   still needs to set it as `OPENAI_API_KEY` in Vercel production and redeploy.
3. **Hosted check of `64f7fc8`.** Confirm the Vercel production deployment
   commit. Rerun the release browser groups against it, with the mirror redesign
   and prefetch included.
4. **Carried over from November 6, unchanged:** Linen Ghost's sold-out sheet
   (9 of 10 kits eligible), 62 stale merchant products, hosted saved-board
   persistence, TURN credentials and physical iPhone/Safari relay, the clip input
   model (flag stays off), and the COOL benchmark (no speed claim). Real-money
   fulfillment still needs a defined order handoff, refunds, and shipping
   economics. #37's `orders` table is the start of that handoff.
5. **Oscar-owned:** Devpost `TODO(Oscar)` items (video URL, repository access,
   challenges, team) and the competition video.

Keep these rules: guest checkout; merchandise-price totals with no shipping
line; private sizes stay local; broad retailer sourcing, which per `brief.md`
now includes Amazon and other large merchants; and unrestricted repeated
demonstrations. Do not replace the 50-look catalog with an old bundled snapshot.
