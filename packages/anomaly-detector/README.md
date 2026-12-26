# anomaly-detector

A from-scratch isolation forest (no dependency) scoring a sliding window of live service metrics, plus
a synthetic multi-service metrics feed with injectable incident scenarios to measure the detector
against ground truth.

## What's here

- `isolationForest.ts` — the algorithm (Liu, Ting & Zhou 2008), generalized to any number of numeric
  features. Same implementation as the one in the [autoencoders](https://github.com/JuanMiguelAbellan/autoencoders)
  demo.
- `metrics.ts` — `SyntheticMetricsFeed`: one noisy point per service per tick (cpu, latency, error
  rate), with `Scenario`s (`cpu_runaway`, `latency_spike`, `error_spike`) that ramp an incident in over
  the first third of their duration and hold. Each scenario also nudges the other two metrics, the way
  a real incident does. A scenario can be injected into an already-running feed (`addScenario`), and a
  remediation can be applied against it (`applyRemediation`) — the one that actually matches the
  scenario's kind (see `CORRECT_REMEDY`) decays its effect to zero over the next few ticks; the wrong
  one does nothing.
- `detector.ts` — `AnomalyDetector`: rebuilds its forest from a trailing "normal" window (points that
  weren't themselves flagged, so a sustained incident doesn't retrain the forest to accept itself as
  normal), and requires a few consecutive above-threshold ticks before actually flagging, to damp
  single-tick noise.

## A real tuning bug, found by testing

The first version of the scenarios only moved one metric each — `cpu_runaway` moved only cpu. The
detector's measured recall on that was 7%: an isolation forest splits on a random feature at every
node, so a single-metric shift is hard to separate from noise across three dimensions. Fixing the
scenarios to also nudge the other two metrics (the way a real incident actually behaves — high cpu
drags latency up with it) brought recall and false-positive rate to levels [detector.test.ts](test/detector.test.ts)
asserts on, with a bootstrap CI on detection latency across three injected scenarios.

```bash
npm install
npm test        # 14 tests
npm run typecheck
```
