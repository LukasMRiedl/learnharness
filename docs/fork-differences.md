# How this fork differs from upstream

This is the maintained feature comparison between [LukasMRiedl/learnharness](https://github.com/LukasMRiedl/learnharness) and [the original LearnHarness](https://github.com/amosblomqvist/learnharness). It covers additions, changed behavior, implementation improvements, and distribution differences. Some additions were carried forward from earlier forks or contributed PRs; see [NOTICE.md](../NOTICE.md) for attribution.

## Comparison baseline

Reviewed on **December 6, 2026**, against freshly fetched repository refs:

| Repository | Compared revision |
| --- | --- |
| Original `main` | [`58553c6a980ac0f396524c7ae462cf497d0dbd29`](https://github.com/amosblomqvist/learnharness/commit/58553c6a980ac0f396524c7ae462cf497d0dbd29) |
| Fork `custom/original-main-v0.8` | [`14836d77a05c0aff1f425f8dfa13be3d3b7babb1`](https://github.com/LukasMRiedl/learnharness/commit/14836d77a05c0aff1f425f8dfa13be3d3b7babb1) |

Both revisions use version **0.8.0**. Original v0.8 features already included in both revisions are not counted as fork additions. The application revision above is pinned separately from subsequent documentation-only commits to avoid a self-referencing revision number.

The audited baseline changes **323 files**, with **35,626 additions and 1,738 deletions**, including tests and documentation. These are snapshot statistics, not a live counter. [View the complete baseline diff](https://github.com/LukasMRiedl/learnharness/compare/58553c6a980ac0f396524c7ae462cf497d0dbd29...14836d77a05c0aff1f425f8dfa13be3d3b7babb1).

This inventory was checked against source code. It does not claim that every integration was exercised live during the review. Build and port validation are recorded separately in [Changes and maintenance](local-fork-changes.md).

For a functional comparison with the original v0.8 release, including capabilities already available through different workflows, see [Original v0.8 overlap audit](v0.8-overlap-audit.md). An entry below can be an extension or a behavior change; it does not necessarily mean that the entire capability is absent upstream.

## 1. Antigravity connection

The fork adds Antigravity as an optional external model connection for learning conversations and supported model-backed background roles.

Upstream already has a Claude Code CLI connection with isolated authentication, an MCP bridge, pending-question continuation, and CLI billing. The new capability here is the Antigravity/Google/ACP integration, not the general idea of using a CLI provider.

- Enable or disable the provider, sign in with Google, sign out, inspect status, and refresh available models from Settings.
- Install a managed runtime, detect an existing CLI, or select a custom executable. Installation verifies downloaded archives and the extracted runtime before activation.
- Sign in through the browser, with a manual redirect-URL option when automatic callback handling is unavailable.
- Discover models, supported thinking levels, image capabilities, and reported context limits dynamically. Unknown limits remain unknown rather than being presented as verified values.
- Stream responses and reasoning, and expose LearnHarness tools through an authenticated local MCP bridge.
- Wait for learner input and continue a compatible ACP session; resume supported completed sessions through private checkpoints.
- Keep authentication in a separate private profile, recognize supported Windows credential metadata, and clean up stopped processes and temporary tool-bridge profiles.
- Display **CLI billing**, without inventing API cost estimates.

The bridge permits declared LearnHarness tools for the active session. It does not grant blanket access to Antigravity's native terminal, filesystem, or unrelated MCP tools. Provider availability requires activation, authentication, a discovered model catalog, and an available runtime. See the [Antigravity guide](antigravity.md).

## 2. Context limits and compaction

Automatic compaction already exists upstream. The fork changes its default and adds manual and Antigravity-specific handling:

The 16,384-token reserve, 150,000-token fallback, safe conversation boundaries, active-turn checks, and recording of compaction usage already exist in v0.8. The fork reuses these protections; saving the marker and usage together changes write consistency, not whether usage is recorded.

- An unset threshold means **Auto: 90% of the model context window**, capped to leave at least 16,384 tokens of reserve. When the window is unknown, the fallback is 150,000 tokens. Explicit thresholds remain supported and are bounded by the available window.
- `/compact` requests immediate compaction even below the automatic threshold.
- Manual compaction respects running responses, concurrent compaction, synchronization, and remote device locks. It preserves the active task and recent learner input at valid interaction boundaries.
- Antigravity has a separate UTF-8 transfer budget of **190,976 bytes**, independent of the model's token window. Images use a reference allowance for that budget.
- Large Antigravity histories can be summarized in sections. Summaries are bounded; empty or persistently oversized results are rejected.
- Gemini 4 Neon has an additional compaction trigger cap of **495,616 tokens**. This is a compaction safeguard, not its advertised model context limit.
- Compaction markers and associated usage are saved together.

The ChatGPT connection also reads matching context-window metadata from the local Codex model cache, including its effective-window percentage. ChatGPT requests whose model IDs start with `gpt-` request `service_tier: "priority"`; this does not guarantee that the provider applies priority service. See [Context, caching, and costs](compaction-accounting.md).

## 3. Slash commands

Typing `/` in a supported multiline composer opens a filtered command menu. Arrow keys select, Tab completes, Enter executes, and Escape closes it. Unavailable commands explain why they are disabled. Reopening the menu after deleting and retyping `/` is supported.

Plan, side conversations, and the next Practice problem already have upstream UI/keyboard entry points. Their slash commands are additional shortcuts to those actions. The four learning prompts can already be written as ordinary messages.

| Command | Action |
| --- | --- |
| `/hint` | Prepare a request for a small hint without revealing the solution. |
| `/recap` | Prepare a request to summarize progress, open points, and where to continue. |
| `/example` | Prepare a request for a separate example. |
| `/check` | Prepare a request for one understanding or transfer question. |
| `/cheatsheet` | Open this session's cheat sheet. |
| `/plan` | Open the session plan. |
| `/side` | Open a side conversation for the current learning step. |
| `/next` | Start the next Practice problem when available. |
| `/compact` | Compact the session context now. |

**Language limitation:** the first four commands still insert hardcoded **German drafts** in this fork. They do not send automatically. They were removed from the proposed upstream PR, not from this fork. While a question is open, `/hint`, `/recap`, and `/example` use its side conversation; `/check` is unavailable. `/check` is Teach-only, and `/next` is available between Practice problems when no other draft is waiting.

## 4. Per-session cheat sheets

- Persist a Markdown cheat sheet for each session.
- Add complete teacher answers with `+`, or add selected passages from the selection menu.
- Adding content while the sheet is open updates it immediately and preserves unsaved edits; appends share the editor's save queue.
- Open it from the session header, sidebar, or `/cheatsheet`.
- Search its rendered content with the search button or Ctrl/Cmd+F, with highlighted matches, a match count, and previous/next navigation (Shift+Enter/Enter). Search stays inside the sheet; Escape closes the search before the sheet. Searching while editing switches to the preview without discarding edits.
- Edit Markdown directly, with automatic saving and visible save/error status.
- Open at the **bottom** each time; preserve relative reading position when switching between editing and preview.
- Export to **PDF, Word DOCX, Markdown, or plain text**. Electron uses a native PDF save dialog; the browser uses a print view.
- Include cheat sheets as a separate optional sync category and remove them when their session is deleted.

DOCX exports preserve common document structure, but mathematical expressions remain source text. PDF output renders mathematics. Cheat sheets are learner-maintained notes, not an automatically generated summary of every lesson.

## 5. Images and file input

Direct image input is extended to the chat composer, new-session input, queued steering messages, “Thinking while reading,” supported “Your thinking” fields, and native free-text answers.

Original v0.8 already transports images through these submission channels and lets the Drawing Pad plugin submit drawings as images. The fork adds direct arbitrary-image paste/drop, previews, and draft handling to the corresponding core input surfaces; it does not introduce image support or those transport channels from scratch.

- Preview and remove staged images; open submitted images in the image viewer.
- Accept PNG, JPEG, WebP, and GIF up to 25 MiB per file, checked by file signature. SVG is excluded.
- Preserve both text and images when pasted together.
- Route drops to the intended reading, thinking, or answer field without also adding them to the surrounding composer.
- Improve pasted desktop file paths, including Linux clipboard formats and UNC paths.

The paperclip still inserts **local file paths**, including paths to images; it does not create embedded image attachments. Embedded images come from paste or supported drop targets. Start-page drops remain path-based, while pasted images can start a session. Native free-text answers may contain images but still require nonempty answer text. The main composer and supported start, pause, and Practice flows allow image-only submissions.

## 6. Persistent drafts and keyboard settings

Main-composer and session-start drafts, including images, are stored per device and survive changes to the local desktop browser origin. Successful sends do not erase newer edits; failed sends can restore submitted input. Empty drafts are removed, and oversized serialized drafts are not retained.

When a normal chat message appears optimistically in the transcript, its captured composer draft clears immediately and the transcript scrolls to the new message, including with the cheat sheet open. The UI does not wait for the HTTP acknowledgment. Refused sends restore the cleared draft without overwriting newer edits; passive incoming updates do not force readers back to the bottom.

Custom keyboard bindings also receive device-local persistence. Neither these drafts nor their images are synchronized. Images staged in reading, thinking, and answer fields belong to the current task and do not survive a reload.

Keyboard rebinding itself is upstream functionality, originally stored in origin-scoped `localStorage`. The fork extends persistence across desktop origins.

## 7. Pause a question to send a message

The learner can send a message from “Thinking while reading” while a native or plugin question is open, including an image-only message. The question is **paused without being answered or graded**. A confirmation explains the action and can be disabled in Settings.

Upstream already supports side questions while a question remains pending, without disclosing its answer key. The fork's pause action instead closes the current question as a paused dismissal and returns to the main teacher; it is not suspension followed by resuming the same question. The teacher may ask a new question afterward.

The teacher is instructed to address the interruption first, avoid revealing or grading the unanswered solution, and then choose an appropriate next step. Side-conversation context keeps the answer key hidden, and transcripts and exports identify the question as paused.

Opening a waiting question with Enter also moves focus directly into the native or plugin answer editor, rather than only revealing it.

## 8. Reading layout

- A centered reading column follows a **US Letter 8.5:11 proportion**; the composer and task dock use the same width. The existing `transcriptMaxWidth` setting no longer controls this session column.
- Header actions move into side margins on wide windows; titles and sidebar entries can wrap onto two lines.
- The active session is more clearly marked, and Home remains accessible independently of the sidebar.
- On smaller windows, the sidebar opens as an overlay.
- A smaller fade zone appears above the dock, and statistics popovers are positioned outside clipping containers.
- Answer `+` and side-question `?` actions share existing lines when space permits instead of creating unnecessary empty rows.
- The Settings dialog is slightly wider.

## 9. Thinking, plan, side conversations, and graph

Reasoning displays, tool details, plan previews, a large pannable/zoomable plan, durable side conversations, and graph-camera persistence already exist upstream. This section describes their changed grouping, placement, sizing, and persistence behavior.

- Consecutive reasoning and ordinary tool calls share one expandable thinking group. Special artifacts and question boundaries remain separate.
- A following answer's cheat-sheet `+` can sit beside “Agent's Thinking.”
- On wide windows, the plan miniature stays at the lower right even without an open question; its redundant “Plan” label is removed.
- The larger plan opens toward the lower right and supports true fullscreen. Escape exits fullscreen before closing the plan.
- Plan layout and font measurements are cached and invalidated when typography changes.
- Side conversations initially open below the session's right-hand actions rather than beside selected text or the composer.
- Graph-camera v2 stores a viewport-relative center for reopening at different sizes and distinguishes automatic fitting from a manually chosen camera. Upstream already persists pan/zoom and preserves the center during a live resize.

The graph-camera storage key changes from `v1` to `v2`; old saved camera positions are not carried over.

## 10. Long-session and search performance

The fork initially renders a recent portion of the transcript and loads older messages when scrolling upward, searching, or following a source link. Loading preserves the reading position. The existing session search uses a reusable index and shorter work slices; its count indicates when older content is still being searched.

Ctrl/Cmd+F, highlighted matches, counts, Enter/Shift+Enter navigation, and Escape are all present in the original v0.8 session search. The changes here optimize that search and connect it to progressively rendered history; cheat-sheet search is a separate fork surface.

Other changes include smaller queries for settings and coverage, seeded model/control data, cached session summaries, more efficient background-job and activity queries, and a one-time desktop warm-up of the session route. Repeated images can be transferred to the UI as references. Thinking signatures are omitted from the view payload but retained in stored provider history.

## 11. Office, OpenDocument, and ZIP reading

The agent's existing `read` tool gains structured support for:

| Format | Extracted content |
| --- | --- |
| `.docx` | Headings, lists, tables, footnotes/endnotes, and embedded images. |
| `.doc` | Body text, text boxes, footnotes, and endnotes. |
| `.pptx` | Ordered slides, titles, lists, tables, images, and speaker notes. |
| `.xlsx` | Sheets, cell coordinates, stored formula results, dates, and images. |
| `.odt`, `.ods`, `.odp` | Corresponding document, spreadsheet, and presentation structures. |
| `.zip` | Entry listings and selected entries, including nested archives. |

Archive entries use paths such as `archive.zip!/folder/document.docx` without extracting them to disk. Spreadsheet formulas are not recalculated. Old binary `.xls` and `.ppt` files receive a conversion hint. Existing file-access rules and read pagination still apply, with additional archive size, encryption, and path checks; a document read attaches at most eight images per excerpt.

## 12. Device Sync

Device Sync is a new subsystem, with these capabilities:

- Connect through SSH/SFTP, an externally synchronized cloud folder, or an integrated LearnHarness host on another computer. A computer can also use its own integrated host directly.
- Create or join named syncs, switch between them, and see member devices.
- Synchronize in the background, recover after offline periods, select a polling interval, and sync immediately.
- On joining, merge local learning data or set it aside first. Create a safety copy before the initial sync and restore set-aside data later.
- Preview conflicts and choose the local version, remote version, or, for suitable session conflicts, keep both as separate sessions.
- Merge graph ledgers and propagate deletions, while treating missing cloud blobs as incomplete transfer rather than deletion.
- Protect active sessions with device locks and require an additional deletion acknowledgement when other devices are affected.

Sessions, jobs, and core graph data always synchronize. **Layout, settings, plugins, prompts/themes, and cheat sheets** are separately switchable and enabled by default. External source documents, credentials, and device-local drafts are excluded. Sync safety copies cover the defined sync categories, not every file on the device. See [Device Sync](device-sync.md).

## 13. Sync encryption and hosting

- Device keys and confirmed SSH host fingerprints; changed host identity blocks synchronization.
- Password-protected encrypted syncs, mandatory for integrated hosting and optional for cloud-folder or SSH syncs.
- Encrypted content and separate device write areas. The sync name and some storage metadata remain visible.
- An integrated host for private LAN/Tailscale connections, with limits on repeated failed password attempts.
- System-protected stored sync keys in supported packaged desktop environments; a private file is used where suitable system storage is unavailable.
- Separate disconnect and forget actions, both preserving local learning records.
- On Windows/Linux, a packaged app hosting a sync can remain in the tray after its window closes.

## 14. Manual plugin lifecycle

The original plugin catalog already installs, validates, updates, and uninstalls packages. Original v0.8 also documents manual copy/extraction and provides a local installation script with staged replacement and preservation of plugin data. The fork adds an in-app lifecycle for manually owned community plugins:

- Install built plugin ZIPs by selection or drop, after a preview of name, version, author, ID, and executable parts.
- Validate manifests, compatibility, paths, entry points, and size limits. Newly installed plugins remain disabled unless explicitly enabled.
- Check an optional GitHub repository for release updates and update code while preserving plugin data.
- Uninstall with a clear explanation of whether the operation removes package data, a development checkout, or only a link.
- Provide plugin authors with `onUninstall`, including a reasoned cancellation result and a bounded cleanup opportunity.

Catalog-owned plugins retain their separate management path. The existing Community/Restricted Mode controls also apply to these new APIs. Manually uninstalling a package can delete its stored data; this differs from the catalog's data-preserving uninstall path.

## 15. Other runtime changes

- Extend empty-response handling to reasoning-only responses without visible text or tool calls, with controlled recovery on supported provider paths and clearer errors.
- Add diagnostic categories, dispatch information, and available HTTP status to subscription errors.
- Instruct newly generated interactive demos to use **dark mode throughout**, independently of the app/system theme.
- Validate malformed chat/job data more carefully and refresh session data when applying artifact UI updates.
- Reserve the already existing `show_image` tool name against plugin-name collisions.
- Share the existing atomic writer across subsystems and allow binary input. Atomic writing itself is not a new fork feature.

## 16. Desktop startup, releases, and project maintenance

Upstream already supervises its desktop backend, checks readiness, publishes platform releases, updates from GitHub Releases, excludes sensitive build inputs, and has a product/download website. The differences below concern the separate switcher, extra target, fork destinations, and fork-specific release policies.

- Separate Windows switch-launcher sources select Original or Fork, share learning data, and maintain separate runtime profiles. They check existing processes, port ownership, and HTTP readiness before opening Electron, then supervise backend shutdown.
- Add native **Windows ARM64** builds alongside the existing platform targets and merge x64/ARM64 Windows update feeds.
- Point the fork's updater and release-note links at **LukasMRiedl/learnharness**.
- Build fork macOS releases unsigned and unnotarized, while keeping the original repository's signing requirements.
- Add a GitHub Pages download site, attribution notices, and guides for the additional integrations and maintenance paths.
- Exclude private profiles and device data from build output.
- Add 15 direct runtime dependencies and two type dependencies, chiefly for document processing, exports, archives, and SSH. Existing locked dependency versions are not changed in the audited baseline.
- Add or update regression tests for these features. Their presence does not imply a newly completed all-green test run.

## Keeping this comparison current

This page describes the maintained fork, not a proposal or a historical release. For application changes that add, remove, or alter a difference, update the relevant section in the same commit or PR. When integrating upstream, remove items that are now shared, or describe only the remaining divergence. Keep limitations and attribution accurate.

Verify claims against the implementation and freshly fetched original `main` and maintained fork refs. Update the comparison date, pinned application revisions, and snapshot statistics when the substantive comparison changes. Documentation-only commits do not require repinning the application revision or creating a daily date-only commit. Do not equate release workflow support with an already published installer, or repository state with the currently running installation.

A recurring maintenance check is configured in the maintainer's Codex chat to detect drift and publish documentation-only corrections. That schedule is external to this repository; it is not a GitHub Action and is not installed by cloning the project.
