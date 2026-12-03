# Reproduce

This page rebuilds the OpenCV 5 vision service and runs the storefront against it. The AWS deployment, the evaluation and the COOL benchmark are not on `main`; section 3 says where each one stands.

## Pinned versions

| Component | Version | Where it is pinned |
|---|---|---|
| Python | 3.12 | `vision/.python-version`, `vision/pyproject.toml` |
| OpenCV (stock build) | `opencv-python-headless==5.0.0.93` | `vision/pyproject.toml`, `vision/uv.lock` |
| OpenCV (COOL build) | "Cloud Optimized OpenCV For AWS Graviton4" AMI, Python 3.12 bindings under `/opt/cool` | `vision/Dockerfile.cool` (expects the mount) |
| FastAPI, uvicorn, numpy | see lockfile | `vision/uv.lock` |
| Models | SegFormer-B2 clothes (ONNX), CLIP ViT-B/32 image encoder (ONNX) | `vision/scripts/fetch_models.py`: pinned Hugging Face revisions (`mattmdjaga/segformer_b2_clothes`, `Xenova/clip-vit-base-patch32`) with SHA-256 checks |
| Bun | 1.3.3 | `package.json` (`packageManager`) |
| Next.js | 16.4.3 | `package.json` |

Tools: [uv](https://docs.astral.sh/uv/) for Python, [Bun](https://bun.sh) for the storefront, and Docker with arm64 support if you build the image.

## 1. Run the vision service locally

The service needs `VISION_SERVICE_TOKEN` set and exits without it. `fetch_models.py` downloads the two ONNX files the service loads and checks their hashes; `--all` also fetches the CLIP text model, which only `scripts/embed_vocabulary.py` needs.

```bash
cd vision
uv sync
uv run python scripts/fetch_models.py
VISION_SERVICE_TOKEN=dev-token uv run uvicorn app.main:app --port 8080
```

Or with Docker (stock OpenCV, arm64):

```bash
docker build --platform linux/arm64 -t halloween-vision:stock vision/
docker run --rm -p 8080:8080 -e VISION_SERVICE_TOKEN=dev-token halloween-vision:stock
```

Check it:

```bash
curl -s localhost:8080/healthz
```

The response names the OpenCV version, `build` (`stock` here) and `arch`. Then run the smoke test, which calls every endpoint with catalog images and writes overlay images to `vision/debug/`:

```bash
cd vision && VISION_SERVICE_TOKEN=dev-token uv run python scripts/smoke.py --url http://localhost:8080
```

## 2. Run the storefront against it

```bash
bun install
cp .env.example .env.local
```

Set these in `.env.local`, in addition to the store's existing keys (Turso, Stripe test key):

| Variable | Value | Purpose |
|---|---|---|
| `SCREENSHOT_VISION` | `luna` (default) or `opencv` | Which perception path `/api/screenshot-costume` uses. Set `opencv` to use the service. Any other value returns 503. |
| `VISION_SERVICE_URL` | `http://localhost:8080` | Base URL of the vision service. If it is unset or unreachable in `opencv` mode, the route logs `screenshot_opencv_miss` and uses the Luna path. |
| `VISION_SERVICE_TOKEN` | the token the service was started with | Bearer token on every request except `/healthz`. |
| `OPENAI_API_KEY` | your key | Required in both modes. Luna labels OpenCV's segments and is the fallback. Without it the route returns 503. |
| `FIRECRAWL_API_KEY` | your key | Required in both modes for merchant search and product-photo discovery. |

```bash
bun run dev
```

Open http://localhost:3000/screenshot and upload a costume image, for example `eval/traces/cosmic-cowboy-upper.png`. The response header `X-Vision-Model` shows `opencv-5:<build>+gpt-6-luna` when OpenCV served the request and `gpt-6-luna` when it fell back. The server log has one `screenshot_agent_trace` line per OpenCV request.

## 3. Work that is not on `main`

- **AWS deployment.** The numbered AWS CLI scripts (network and IAM, ECR, instance, CloudFront, observability, benchmark instances, teardown) and their README are on the unmerged `oh-cv-aws` branch under `infra/`. Read them there with `git show origin/oh-cv-aws:infra/README.md`. To point the storefront at a deployed service, set `VISION_SERVICE_URL` and `VISION_SERVICE_TOKEN` in the Vercel project.
- **Evaluation.** The decomposition and agent evaluation scripts, the 25 editorial fixtures, the ground truth and the Luna baseline output are on the unmerged `oh-cv-eval` branch. Start from `git show origin/oh-cv-eval:eval/README.md`.
- **COOL benchmark.** Not written. `vision/bench/` does not exist on any branch we checked, so there is nothing to rerun.

## Checks

```bash
bun run check
```

```bash
bun run build
```

`bun run check` runs typecheck, lint and tests, the same gate CI runs.
