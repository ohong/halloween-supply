# halloween.supply: OpenCV 5 measurements for an agent that shops a screenshot

halloween.supply turns a photo of a costume into a cart of real products from independent merchants. By default a multimodal language model (Luna, `gpt-6-luna`) reads the photo and checks product photos. For this entry we added an optional OpenCV 5 service that measures the photo: it segments each garment, measures its colors and scores product photos against it. An agent loop reads those measurements to decide whether to accept a product, search again with a corrected query, or ask the shopper. OpenCV supplements Luna rather than replacing it, and every OpenCV failure falls back to the Luna path.

- Live: https://halloween.supply/screenshot (runs the default Luna path unless `SCREENSHOT_VISION=opencv` is set)
- Diagrams: [architecture](architecture.svg), [agent loop](agent-workflow.svg)
- Reproduce: [reproduce.md](reproduce.md) · Responsible use: [responsible-use.md](responsible-use.md)
- Canonical behavior and measurements: [screenshot sourcing](../screenshot-sourcing.md#opencv-vision-mode-opt-in-supplement)
- Featured paths claimed: **Agentic Vision** (section 7). **Best Use of COOL** (section 6) is not claimed with results: the COOL deployment and benchmark are unmerged and unmeasured.

## 1. Problem

Costume ideas arrive as pictures: a film still, a friend's party photo, a Pinterest pin. Buying one means working out which garments make up the look, what each is called in a shop, which colors matter, and then checking dozens of product photos to see whether they match. The default path does this with Luna: `decomposeScreenshot` lists the garments and `reviewScreenshotProducts` picks the best product photo for each one ([`lib/sourcing/screenshot-vision.ts`](../../lib/sourcing/screenshot-vision.ts)). That works, but it returns judgments without measurements. When it accepts a red hat for a brown one, the system cannot see why, and it has nothing to act on except a yes or no.

The goal of the OpenCV mode is to make perception measurable, so the agent can read what was wrong with a candidate (wrong color, wrong garment type, no garment in the photo) and change its next search because of it.

## 2. Users

The shopper is an adult buying a Halloween costume, usually on a phone, a few days before an event. They want something that looks like the picture and arrives in time; they do not want to learn garment vocabulary or open thirty merchant tabs. They need to trust the result, which is why the system shows its evidence and asks before using a weak match.

The second user is the store operator, who fulfils orders manually across merchants. For them the trace is an audit log: it shows which query found each product and how well it scored.

## 3. Architecture

![Architecture](architecture.svg)

The shopper uploads a screenshot to `/api/screenshot-costume` on Vercel. The route checks the origin (403 otherwise), rejects bots with BotID, and allows at most 4 concurrent requests per server instance (429 when busy). It re-encodes the image with `sharp` (EXIF rotation applied, metadata dropped, at most 1024 px, JPEG quality 85). Then it reads the garments, searches merchants for each one (Firecrawl web and image search), and streams NDJSON events to the browser so matches appear before the request finishes. Search has a 30 s budget (`SEARCH_BUDGET_MS`) inside a 40 s function limit (`maxDuration`) ([`route.ts`](../../app/api/screenshot-costume/route.ts)).

Mode is one environment variable, `SCREENSHOT_VISION`, read in [`vision-client.ts`](../../lib/sourcing/vision-client.ts):

- `luna` (the default): Luna lists the garments, and one short Luna call per piece checks the product photos.
- `opencv`: the route first calls the service's `/healthz` with a 3 s timeout. If that answers, `/v1/analyze` segments the photo and Luna names the segments (section 7). If the health check or analyze fails, or OpenCV finds no clear person, the route logs `screenshot_opencv_miss` and runs the Luna path for that request.
- Any other value returns 503.

Both modes need `OPENAI_API_KEY` and `FIRECRAWL_API_KEY`; without them the route returns 503. The response header `X-Vision-Model` reports `gpt-6-luna`, or `opencv-5:<build>+gpt-6-luna` in OpenCV mode.

The interface to the service is a small JSON API: `/v1/analyze`, `/v1/match` and `/healthz`. The service never fetches URLs, so it cannot be turned against internal addresses, and every response carries an `X-OpenCV-Build` header. `/v1/analyze` takes `{image_b64, max_pieces: 8}`; `/v1/match` takes one piece (region, colors, embedding, garment phrase) and its candidate photos as `{id, image_b64}`. The service ([`vision/app/main.py`](../../vision/app/main.py)) refuses to start without `VISION_SERVICE_TOKEN`, checks the bearer token with a constant-time compare, rejects images over 4 MB decoded and more than 12 candidates per match (413), and turns undecodable images into a 400.

## 4. OpenCV 5 implementation

All image analysis in the service runs through OpenCV 5. Neural networks are loaded with `cv2.dnn` from ONNX files; there is no PyTorch, onnxruntime or transformers at runtime. The runtime dependencies are FastAPI, uvicorn, numpy and `opencv-python-headless==5.0.0.93` ([`vision/pyproject.toml`](../../vision/pyproject.toml), locked in `vision/uv.lock`).

**Analyze** (`POST /v1/analyze`) runs this pipeline on one screenshot:

1. **Segment.** A SegFormer-B2 clothes-parsing model (`mattmdjaga/segformer_b2_clothes`, 18 labels) runs in `cv2.dnn` and labels every pixel as background, a body part or a garment class. The input is resized to 512×512 (`SEG_SIZE`) and normalized with ImageNet mean and standard deviation ([`vision/app/models.py`](../../vision/app/models.py)). Weights come from pinned Hugging Face revisions with SHA-256 checks ([`vision/scripts/fetch_models.py`](../../vision/scripts/fetch_models.py)).
2. **Merge regions.** The person is the largest connected foreground component after dilation; under 1% foreground means no person. Garment labels become pieces ordered head to toe; left and right shoes merge into one piece; regions under 0.5% of the image are dropped (`MIN_AREA_FRAC`). Face, hair, arms and legs never become pieces ([`vision/app/analyze.py`](../../vision/app/analyze.py)).
3. **Measure color.** Each mask is eroded slightly, then k-means (k=3) runs on its pixels in Lab space (`cv2.kmeans`). The dominant cluster is named with the nearest, by CIEDE2000, of 34 retail color names. A piece is `patterned` when a second cluster covers more than 25% of the mask and is more than 20 ΔE away, or when Canny edges cover more than 15% of the eroded mask ([`vision/app/colors.py`](../../vision/app/colors.py)).
4. **Embed and classify.** The crop is padded to a white square, resized to 224×224 and run through the CLIP ViT-B/32 image encoder in `cv2.dnn` to a 512-d normalized vector. It is compared by cosine similarity against precomputed CLIP text embeddings of a 293-phrase garment vocabulary (`vision/vocabulary.json`, `vocabulary.npy`), restricted to phrases for the same region. A whole-figure crop is embedded too and mixed in at weight 0.5 (`CONTEXT_WEIGHT`), because a hat alone is ambiguous where a hat on a cowboy isn't; that context embedding is used only for classification and never returned.
5. **Write the query.** The search query is the dominant color plus the best garment phrase, for example "brown felt cowboy hat", with an alternate phrasing for a second search.

**Match** (`POST /v1/match`) scores up to 12 product photos against one piece. It finds the garment in each photo with GrabCut (seeded with a mask, 3 iterations) when the photo has a white background, otherwise with the segmenter, and as a last resort with a mask of pixels far in Lab from the median border color ([`vision/app/match.py`](../../vision/app/match.py)). It computes three measurements: CLIP embedding similarity to the screenshot crop, CIEDE2000 distance between dominant Lab colors, and `cv2.compareHist` correlation on masked hue-saturation histograms. The score is 0.55 × embedding (rescaled from 0.55–0.90 to 0–1) + 0.30 × color (1 − ΔE/40) + 0.15 × histogram correlation. A score of 0.60 or more is a `match` unless a color or type reason applies; 0.40 or more is `weak`; anything lower is `reject`. `color_mismatch` fires at ΔE above 25, `type_mismatch` at embedding similarity below 0.68, and `low_quality` when the photo's short side is under 200 px or the variance of its Laplacian is under 40 ([`vision/app/scoring.py`](../../vision/app/scoring.py)). These are hand-set starting values, not tuned on an evaluation set.

| OpenCV 5 function | Used for |
|---|---|
| `cv2.dnn.readNet`, `blobFromImage`, `Net.forward` | SegFormer segmentation, CLIP embeddings |
| `cv2.imdecode`, `resize` (INTER_AREA), `imencode` | Decoding uploads, capping at 1024 px, returning crops |
| `cv2.kmeans` (with `setRNGSeed`), `cvtColor` (Lab, HSV, gray) | Dominant colors, deterministic across runs |
| `cv2.erode`, `dilate`, `morphologyEx`, `connectedComponentsWithStats`, `connectedComponents`, `boundingRect` | Person mask, mask cleanup, region crops |
| `cv2.Canny`, `GaussianBlur` | Pattern detection |
| `cv2.grabCut` (`GC_INIT_WITH_MASK`) | Product-photo foreground |
| `cv2.calcHist`, `normalize`, `compareHist` (`HISTCMP_CORREL`) | Color histogram similarity |
| `cv2.Laplacian` | Blurry product photos (`low_quality`) |

## 5. AWS deployment

The service was measured on AWS as a `t4g.small` (Graviton, 2 vCPU) running the stock build (`5.0.0;stock`) behind CloudFront ([screenshot sourcing](../screenshot-sourcing.md#opencv-vision-mode-opt-in-supplement)). Production does not depend on it: with the service paused or unset, the route runs the Luna path.

The infrastructure scripts are not on `main`. They live on the unmerged `oh-cv-aws` branch under `infra/`, as numbered, idempotent AWS CLI scripts with a teardown script that asks for confirmation. As written there, they create:

- an EC2 instance with IMDSv2 required, an encrypted gp3 volume, no key pair and no inbound port 22 (operators use SSM Session Manager);
- CloudFront in front of it with caching disabled, and a security group that accepts port 8080 only from CloudFront's origin-facing prefix list;
- an ECR repository (`halloween-vision`) and a random SSM SecureString token (`/halloween/vision/token`) that the instance role reads at boot;
- CloudWatch Logs (`/halloween/vision`, 14-day retention) with metric filters for requests, latency and 5xx errors, and a dashboard.

These descriptions come from the branch's scripts. This rewrite did not rerun them.

## 6. COOL

The service code does not care which `cv2` it imports. [`vision/Dockerfile`](../../vision/Dockerfile) installs stock `opencv-python-headless==5.0.0.93`. [`vision/Dockerfile.cool`](../../vision/Dockerfile.cool) is Ubuntu 24.04 with system Python 3.12; it installs every locked dependency except OpenCV, sets `OPENCV_BUILD=cool`, and expects the [Cloud Optimized OpenCV For AWS Graviton4](https://aws.amazon.com/marketplace/pp/prodview-fdvbfiewzuehs) AMI's OpenCV mounted from `/opt/cool`. `/healthz` and every response header report `build: "cool"` or `"stock"`, so a reviewer can confirm which build served a request. The plan was to mount COOL because its Docker listing meters through ECS or EKS and exits on a plain EC2 Docker host.

There is no COOL result. The only AWS measurements are of the stock build on a `t4g.small`. The COOL instance setup and the benchmark instances are on the unmerged `oh-cv-aws` branch, and the benchmark itself (`vision/bench/`) was never written. We make no performance claim for COOL.

## 7. Agent workflow

![Agent loop](agent-workflow.svg)

In OpenCV mode the route and [`lib/sourcing/screenshot.ts`](../../lib/sourcing/screenshot.ts) run these steps:

1. **Perceive.** `/v1/analyze` returns the person and the pieces. If no person is found, the person confidence is below 0.5 (`MIN_PERSON_CONFIDENCE`), or no pieces come back, the route logs `screenshot_opencv_miss` and Luna's `decompose` reads the photo instead.
2. **Label.** The first 8 segments, with their crops, measured colors and top garment guesses, go to one Luna `labelSegments` call. Luna keeps or drops each segment and gives it a name, garment and query. `applyLabels` keeps OpenCV's segments and measurements and takes Luna's names and queries. If Luna keeps nothing, the route falls back to `decompose`.
3. **Act.** Search merchants with the piece's query. The first attempt also searches the alternate phrasing.
4. **Re-perceive.** Fetch each candidate's product photo and send the photos to `/v1/match`. At most two `/v1/match` calls run at once per server instance, because a 2-vCPU service runs them about one at a time.
5. **Decide.** One table-driven function, `decideNext` in [`vision-client.ts`](../../lib/sourcing/vision-client.ts), picks the next action from the verdicts and reasons. The rules run in this order:

| Observation | Next action |
|---|---|
| Best non-rejected result is a `match` | Accept the product |
| 2 retries used (`MAX_RETRIES`), or under 10 s of budget left | Keep the best `weak` product and ask the shopper to approve it |
| No candidates, or half or more report `no_garment` | Search again with the alternate query |
| `color_mismatch` is the most common reason | Search again with the measured color name in front of the garment phrase |
| Any `type_mismatch` | Search again with the color and the next garment phrase |
| Anything else | Search again with the alternate query |

A query that was already tried is skipped, and when no new query is left the agent asks for approval instead of repeating itself. Each retry changes one thing in the query, so the trace shows which change found the better product. If `/v1/match` fails or would end within 2 s of the deadline, that piece records `error: "opencv_unavailable"` and goes to shopper approval with the first cart-ready find.

This is what makes it agentic in the sense the award describes: the visual measurement changes the next action. A `color_mismatch` on a hat produces a different query than a `type_mismatch` on the same hat, and both differ from asking the shopper.

**Trace.** Each step appends `{t_ms, piece, step, detail}`, where `step` is `perceive`, `label`, `search`, `score`, `decide` or `approve`. The route streams it to the browser as `trace` events and writes the whole trace to the Vercel log as one `screenshot_agent_trace` line (OpenCV mode only). The `look` event carries the segmentation outline and each piece's crop, measured colors and garment types. The browser shows a "How we matched this" panel under each look ([`components/store/screenshot-costume.tsx`](../../components/store/screenshot-costume.tsx)). A weak match appears as an approval card, and the piece reaches the cart only after the shopper picks "Use this anyway".

**Recorded retry.** [`eval/traces/cosmic-cowboy-upper-2026-10-27T00-30-18-316Z.json`](../../eval/traces/cosmic-cowboy-upper-2026-10-27T00-30-18-316Z.json) records a color retry on the hat. The first pick scored 0.593 with `color_mismatch`; the retry query "silver felt cowboy hat" found a match at 0.658, which the agent accepted. The traces in `eval/traces/` were recorded on October 27, 2026.

## 8. Evaluation

No complete evaluation is on `main`. The decomposition and agent evaluation scripts, the 25 editorial fixtures, the ground truth and their outputs are on the unmerged `oh-cv-eval` branch.

That branch reports a Luna-only decomposition baseline on 25 catalog editorial images with 120 scored components: precision 88.1%, recall 98.3%, slot accuracy 100%, color-name accuracy 86.4%, 134 pieces predicted against 120 in the ground truth, no failed requests, p50/p95 latency of 5528/7293 ms, and about 2413 input plus 455 output tokens per image. We did not rerun it for this rewrite, and the OpenCV side of that comparison was never run. Its notable baseline misses were color names (purple read as burgundy on the enchanted jester) and two missed pieces (the moon moth's fur collar and the raven scholar's headpiece).

What is measured on `main` is latency and fallback behavior, in [screenshot sourcing](../screenshot-sourcing.md#opencv-vision-mode-opt-in-supplement):

- Against the AWS service, `/v1/analyze` took 5.0 s (segment 2.9 s, embed 1.4 s). One `/v1/match` of three photos took 1.2 s once transparent product PNGs were flattened onto white.
- Before that flattening fix, four concurrent requests queued on the 2 vCPUs. In a four-sample run on October 27, only 1 of 12 pieces got a real score, and the rest went to shopper approval through `opencv_unavailable`.
- The live-mirror feedback route also uses `/v1/analyze`. With a real cosmic-cowboy frame, the answer took 9.4 s against the AWS service, of which 4.7 s was OpenCV, and 19.1 s with the service paused (after its 15 s miss).

## 9. Limitations and failure cases

- There is no OpenCV accuracy number. The only accuracy figures are the Luna baseline on the unmerged eval branch.
- The match service is slow on a 2-vCPU instance. Concurrent pieces queue, and pieces that miss the deadline go to shopper approval instead of being scored.
- The garment vocabulary is fixed. A garment that isn't in it gets the nearest phrase, which can produce a reasonable color with the wrong noun. Luna's labeling step corrects some of these names.
- Clothes parsing labels 18 classes. Costume-specific items (capes, wings, masks, props) have no label of their own, so they fall into the nearest class or are missed.
- The segmenter reads one person. A group photo or a low-confidence person falls back to Luna, which reads the whole image.
- Merchant search coverage and inventory, not perception, limit many results: a perfect query can still return no good product within 30 s.
- In the `oh-cv-aws` design, CloudFront talks to the instance over plain HTTP on port 8080. The security group limits that hop to CloudFront's address ranges, but the image bytes and the bearer token are not encrypted between CloudFront and the origin.

## 10. Responsible use

The OpenCV service reads clothing only and loads no face or identity model. Luna names the look in both modes and is instructed not to identify real people. The route strips EXIF before analysis, stores no images, and never buys anything without the shopper; weak matches need explicit approval. The full list, with the code that enforces each point, is in [responsible-use.md](responsible-use.md).
