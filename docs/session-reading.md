# Session reading view

Both screenshots show the same passage in a sample teaching session at 1440 × 900. Compare the Home button, the paragraph and the composer as the sidebar closes. The reading column keeps its position, and the plan stays visible in the right margin.

## Sidebar open

![Open sidebar with the active two-line session title in bold, a centered lesson and the plan on the right.](assets/session-reading/sidebar-open.png)

## Sidebar closed

![Closed sidebar with Home in the same position and the same passage and composer still aligned.](assets/session-reading/sidebar-closed.png)

## Implementation commits

- [`8bb3ba7b`](https://github.com/LukasMRiedl/learnharness/commit/8bb3ba7b35932184fc0dfe5983a227cb37be657a) Scan background jobs once per refresh
- [`62821355`](https://github.com/LukasMRiedl/learnharness/commit/628213552c08cbdcfdd7c22d1fe72ac66e8e08b2) Keep the editor and caret in place while typing
- [`2ae0357f`](https://github.com/LukasMRiedl/learnharness/commit/2ae0357f55e0218d392941ccac29473e10ee2c6b) Center the lesson and place navigation and the plan in the margins
- [`2c611829`](https://github.com/LukasMRiedl/learnharness/commit/2c611829e5c75dcf7becac0285eb0b39bcb4a0cc) Reuse session controls and reduce repeated reads and payloads
- [`64e93d70`](https://github.com/LukasMRiedl/learnharness/commit/64e93d70c32b0bd7c05fd9a5218c56f6f0518574) Render earlier turns on demand and index visible text for Find
