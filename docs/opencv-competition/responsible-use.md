# Responsible use

Screenshot sourcing takes a photo of a person and turns it into a shopping list, so the system is built to read clothing. It does not identify who is in the photo, does not keep the photo, and never buys anything without the shopper choosing it. This page lists each safeguard with the code that enforces it, so a reviewer can check the claim instead of trusting it. It covers both modes: the default Luna path and the opt-in OpenCV supplement.

## The photo

**Consent and upload.** The shopper chooses a file or takes a photo on the `/screenshot` page; nothing is captured in the background. The route rejects requests from other origins with a 403 before reading the body, and rejects bots with BotID ([`route.ts`](../../app/api/screenshot-costume/route.ts)).

**Metadata is stripped before analysis.** The route re-encodes every upload with `sharp`: it applies the EXIF rotation, flattens it to one frame, resizes it to at most 1024 px and writes a fresh JPEG (`readPhoto` in [`route.ts`](../../app/api/screenshot-costume/route.ts)). GPS coordinates, camera serials and other EXIF fields never reach Luna or the vision service. Uploads over 4 MB or under 64 px are refused.

**Images are not stored.** The route keeps the image in memory for one request. It does not write it to Turso, Blob storage or disk. The vision service receives bytes in the request body and returns its answer; it has no database, and the only files it opens are the model weights, read at startup ([`vision/app/models.py`](../../vision/app/models.py)).

**The image goes to OpenAI.** In both modes the re-encoded image is sent to OpenAI for Luna to read or label. That is a third-party processor; this page does not cover OpenAI's own retention terms.

**Images and embeddings are not logged.** The vision service writes one JSON line per request with the route, status, latency, OpenCV build, git commit and stage timings, plus the piece count and person-found flag for analyze or the candidate count for match ([`vision/app/main.py`](../../vision/app/main.py)). It does not log image bytes, crops or embeddings, and uvicorn's access log is off. The `screenshot_agent_trace` line the route writes in OpenCV mode contains steps, scores, color names and queries, not pixels or crops.

**The service never fetches URLs.** Callers send base64 image bytes, not links, and the service has no HTTP client ([`vision/app/main.py`](../../vision/app/main.py)), so it cannot be used to reach internal addresses (SSRF).

## The person in the photo

**No face identification.** The OpenCV models are a clothes-parsing segmenter (SegFormer, 18 garment and body-part labels) and a CLIP image encoder compared only against a garment vocabulary (`vision/vocabulary.json`). No face recognition, face embedding or identity model is loaded. Face, hair, arm and leg labels never become pieces ([`vision/app/analyze.py`](../../vision/app/analyze.py)). The service embeds one whole-figure crop, which includes the face, but only to classify garments; that embedding is never returned or logged.

**Titles are not supposed to name a person.** Luna writes the look title in both modes. Its decompose and label prompts tell it to use a neutral descriptive outfit title and not to identify a real person from their face or guess a film or character ([`lib/sourcing/screenshot-vision.ts`](../../lib/sourcing/screenshot-vision.ts)). This is a prompt instruction, not a guarantee; a language model can still break it.

**Unclear people fall back to Luna.** When the segmenter finds no person, its confidence is below 0.5 (`MIN_PERSON_CONFIDENCE`), or no garments come back, the route does not search OpenCV's pieces. It logs `screenshot_opencv_miss` and lets Luna read the photo ([`route.ts`](../../app/api/screenshot-costume/route.ts)).

**Minors.** The store sells adult costumes and its search excludes child-size substitutions ([screenshot sourcing](../screenshot-sourcing.md)). The upload page does not ask for age, and the system does not estimate age, because age estimation is itself a face-analysis task. The safeguards above apply to every photo, including one a parent uploads to find a matching costume.

## Decisions the shopper makes

**Weak matches need approval.** In OpenCV mode, when the agent cannot find a product photo scored as a `match` after its retries, or scoring is unavailable, it sends the best candidate as an approval instead of a match. The shopper sees the product photo, merchant, price and reason, and chooses "Use this anyway" or "Skip piece". The piece is not added to the cart until the shopper chooses ([`components/store/screenshot-costume.tsx`](../../components/store/screenshot-costume.tsx)).

**Nothing is bought without the shopper.** The agent can search, score and suggest; it cannot pay. Purchases go through Stripe Checkout, which the shopper opens and completes. Checkout rechecks each merchant's current price, size and stock.

**Evidence is visible.** Each piece has a "How we matched this" panel with the crop, measured colors, garment types, search queries, top scores with verdicts and reasons, and each retry with its cause ([`components/store/screenshot-costume.tsx`](../../components/store/screenshot-costume.tsx)). A look restored from the cart does not show the panel, because the trace is not saved.

## Operating the service

**Request limits.** The route allows at most 4 concurrent screenshot requests per server instance (429 after that) and can be switched off without a deploy (503), through `guardProvider`. Search has a 30 s budget inside a 40 s function limit. The vision service refuses images over 4 MB decoded and more than 12 candidate photos per call with a 413 ([`vision/app/imageio.py`](../../vision/app/imageio.py), [`vision/app/main.py`](../../vision/app/main.py)).

**Service access.** Every service request except `/healthz` needs a shared bearer token, checked with a constant-time compare. The service refuses to start without one.

**AWS controls (unmerged).** The `oh-cv-aws` branch's scripts describe a scoped instance role, no SSH key or port 22, IMDSv2, an encrypted volume, an origin security group limited to CloudFront, and 14-day log retention. They are not on `main` and this rewrite did not re-verify them. In that design the CloudFront-to-instance hop is plain HTTP, so the token and image bytes are not encrypted on it.

## Known gaps

- We have not measured how segmentation and color naming vary across skin tones, body types, lighting or image style. These differences are unmeasured, not absent.
- The garment vocabulary is English and skews toward Western retail and costume terms, so garments outside it get the nearest listed phrase.
- The vision service has a shared bearer token, not per-user authentication. It is a backend for one storefront, not a public API.
