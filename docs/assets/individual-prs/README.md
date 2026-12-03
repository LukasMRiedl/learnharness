# Individual LearnHarness UI contributions

These are complete, uncropped app-viewport screenshots captured on 2026-12-03 with synthetic lesson data and no provider credentials. Images are not composited or resized. The portrait coding image reflects the actual compact preview viewport.

The reading-layout, floating-side-question, session-stats, grouped-thinking, TikZ and demo images show the source implementation in the integrated local fork. Each linked upstream PR ports only its named change independently; other fork features visible in the surrounding UI are outside that PR.

The demo is a hand-authored illustration of the requested dark theme, not a fresh model-generation result. The coding image shows stored synthetic test output; a still image cannot prove the absence of a transient console window.

The TikZ example uses `blue!70!black`, the exact color targeted by the stylesheet change.

See https://github.com/amosblomqvist/learnharness/discussions/1029 for the individual contributions and their verification results.

The plan-normal and plan-expanded images show the independent app-window plan PR at commit 819e2d18. They use the same full browser viewport. The isolated development checkout only adapts local font loading and the dependency root; its plan UI matches the PR. Expand, restore, and two-stage Escape were checked in the browser; native Electron window gestures were not exercised.
