# Video script (4:45 target, 5:00 hard limit)

The video has to show that OpenCV 5 measures the photo and that its measurements change what the agent does next. Every claim in the voice-over has a matching line in `report.md`; if a number changes there, change it here too.

## Before recording

- The deployment you record must have `SCREENSHOT_VISION=opencv` set explicitly; the default is `luna`. `curl $VISION_SERVICE_URL/healthz` must answer, and the response header `X-Vision-Model` must start with `opencv-5:`. If it shows only `gpt-6-luna`, the request fell back.
- Pick the demo screenshot ahead of time and run it twice, so the merchant search cache is warm and you know which piece triggers a retry. Use a run where the trace shows a `color_mismatch` or `type_mismatch` retry that then finds a `match`. `eval/traces/cosmic-cowboy-upper.png` produced a hat color retry on October 27; rerun it to confirm.
- Open these tabs in order: halloween.supply `/screenshot`, `architecture.svg`, `report.md` section 7.
- Browser at 1440 px wide, zoom 125%, notifications off. Record at 1080p.

## Shot list

| # | Time | Shot | Voice-over (say roughly this) |
|---|---|---|---|
| 1 | 0:00–0:20 | Team on camera. | "We're [names] and this is halloween.supply. You show it a photo of a costume, and it finds each piece at real merchants, so you can buy the look." |
| 2 | 0:20–0:45 | Team on camera, or a phone scrolling a costume screenshot. | "The hard part is perception. A language model can list the garments and judge product photos, but it gives a yes or no with no measurement behind it. We added OpenCV 5 so every decision comes with a number the agent can act on." |
| 3 | 0:45–1:15 | Screen: upload the demo screenshot on `/screenshot`. The segmentation overlay and pieces appear. Open one "How we matched this" panel. | "OpenCV 5 segments the person into garments with a SegFormer model running in `cv2.dnn`, measures each garment's colors with k-means in Lab space, and ranks garment types with CLIP. A language model names each segment and writes its search query, like 'brown felt cowboy hat'." |
| 4 | 1:15–2:00 | Screen: the trace panel for the piece with a retry. Point at the first candidate's score, the `color_mismatch` reason, the retried query and the second candidate's `match`. | "Then the agent checks its own work. For every product photo, OpenCV segments the garment again and scores it: embedding similarity, CIEDE2000 color distance and a histogram comparison. Here the first hat came back the wrong color. The agent read that reason, put the measured color at the front of the query, searched again, and this one matched. That retry happened because of an OpenCV measurement." |
| 5 | 2:00–2:25 | Screen: an approval card. Click "Use this anyway" (or "Skip piece"). Then add to cart and show the Stripe Checkout page without paying. | "When it can't find a strong match in time, it doesn't pretend. It shows the best weak match with its scores and asks. Nothing goes in the cart, and nothing is bought, until the shopper says so." |
| 6 | 2:25–3:05 | Screen: `architecture.svg`. | "The OpenCV service runs in a container on AWS Graviton behind CloudFront. The Next.js app on Vercel sends it image bytes; the service never fetches URLs and never stores images. If it's slow or down, the request falls back to the language model, so the store keeps working." |
| 7 | 3:05–3:40 | Screen: `report.md` section 7, recorded retry. | "In the recorded trace, the retry lifted the hat's score from 0.59 with a color mismatch to a 0.66 match." Do not quote accuracy numbers: the OpenCV evaluation has not run. |
| 8 | 3:40–4:10 | Screen: `/healthz` response showing `build`. | "Every response says which OpenCV build served it." Say nothing about COOL speed: no COOL benchmark exists. |
| 9 | 4:10–4:35 | Team on camera, or `report.md` limitations section. | "What doesn't work yet: on a small instance, match scoring queues, so some pieces go to approval instead of being scored, and costume items like capes and wings have no garment label of their own. We haven't measured OpenCV's accuracy yet." |
| 10 | 4:35–4:45 | Team on camera, URL on screen. | "It's live at halloween.supply, and the report, diagrams and reproduction steps are in the repo. Thanks." |

## Cut list if you run long

Drop shot 2 to two sentences, then shorten shot 6 to the diagram only. Keep shots 4 and 5 whole: the retry and the approval are the Agentic Vision claim.
