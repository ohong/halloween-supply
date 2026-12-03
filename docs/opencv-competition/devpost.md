# Devpost submission

Paste each section into the matching Devpost field. Claims here must match [report.md](report.md); if one changes there, change it here.

## Project name

halloween.supply

## Tagline

Show it a costume photo; OpenCV 5 measures each garment, scores every product photo, and tells the shopping agent when to search again.

## Links

- Live demo: https://halloween.supply/screenshot
- Video: TODO(Oscar): video URL
- Code: TODO(Oscar): repository URL. The repository is private today; judges need access or a public copy.
- Report: `docs/opencv-competition/report.md` in the repository

## Featured paths

**Agentic Vision.** OpenCV measurements decide the agent's next action. For each garment, `/v1/match` returns a verdict and machine-readable reasons (`color_mismatch`, `type_mismatch`, `no_garment`), and one table-driven function, `decideNext`, turns those into a different next step: search again with the measured color first, search with the next garment type, search with an alternate phrasing, or stop and ask the shopper to approve a weak match. Every step is traced and shown to the shopper in a "How we matched this" panel. Evidence: report section 7, the agent loop diagram, the `screenshot_agent_trace` log line, and a recorded color retry in `eval/traces/` that lifted a hat from 0.593 with `color_mismatch` to a 0.658 match.

**Best Use of COOL.** Not claimed with results. The service builds against either stock OpenCV (`vision/Dockerfile`) or COOL's Graviton4 build mounted from `/opt/cool` (`vision/Dockerfile.cool`), and every response reports which build served it. The COOL deployment scripts are unmerged and the benchmark was never run, so we make no speed claim.

## About the project

### Inspiration

Costume ideas arrive as pictures, and buying one means turning a picture of a person into a shopping list, then checking dozens of product photos by eye. Our store already did this with a multimodal language model, but it gave us judgments without measurements, so the system had nothing to act on when a match was wrong.

### What it does

You upload a screenshot of a costume. By default a language model reads it. With OpenCV mode on, an OpenCV 5 service segments the person into garments, measures each garment's colors and classifies it against a garment vocabulary; the language model then names each segment and writes its search query. The store searches independent merchants, sends the product photos back to OpenCV to be scored, and an agent loop reads the scores: it accepts a strong match, searches again with a corrected query when the color or garment type is wrong, and asks you before using a weak match. If OpenCV is slow or down, the request falls back to the language-model path. You see the evidence for every choice, add the pieces to a cart, and pay through Stripe Checkout.

### How we built it

- **Perception:** a FastAPI service where every image operation runs through OpenCV 5. SegFormer-B2 clothes parsing and the CLIP ViT-B/32 image encoder run in `cv2.dnn` from ONNX files; colors come from k-means in Lab space named against a retail color table; product photos are segmented with the same model or with GrabCut, then scored with CLIP similarity, CIEDE2000 color distance and `compareHist`.
- **Language model:** OpenAI's `gpt-6-luna` names OpenCV's segments and is the full fallback when OpenCV misses.
- **Agent:** the Next.js route on Vercel runs one perceive, search, re-perceive, decide loop per garment inside a 30-second budget, and streams its trace to the browser.
- **Cloud:** measured on an AWS Graviton instance behind CloudFront with the stock OpenCV build.

### Challenges we ran into

TODO(Oscar): one or two real challenges. Candidates from the build notes: the COOL Docker listing only meters on ECS or EKS, so the plan moved to the COOL AMI with its OpenCV mounted into our container; transparent product PNGs decoded to black and sent every candidate to the segmenter, which made one match call take 8.8 s instead of 1.2 s until we flattened them onto white.

### Accomplishments we're proud of

The OpenCV path never breaks the store: every miss falls back to the language-model path, and every match decision it makes comes with a number the agent and the shopper can read.

### What we learned

Measurable perception changes what an agent can do. Once a match comes back as "right garment, wrong color", the next search can fix the color, and the shopper can see why. A yes or no from a model gives the loop nothing to work with.

### What's next

- An OpenCV accuracy evaluation on real screenshots, measured across skin tones, body types and lighting.
- Costume-specific garment classes (capes, wings, masks) that clothes parsing does not label today.
- A faster match service, so concurrent pieces get scored instead of going to approval.

## Built with

OpenCV 5, cv2.dnn, ONNX, SegFormer, CLIP, Python, FastAPI, uv, OpenAI, AWS, Amazon EC2 (Graviton), Amazon CloudFront, Docker, Next.js, TypeScript, Bun, Vercel, Firecrawl, Turso, Stripe

## Team

TODO(Oscar): names and roles.
