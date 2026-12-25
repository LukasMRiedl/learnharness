# How this fork differs from upstream

This is the maintained feature comparison between [LukasMRiedl/learnharness](https://github.com/LukasMRiedl/learnharness) and [the original LearnHarness](https://github.com/amosblomqvist/learnharness). It covers additions, changed behavior, implementation improvements, and distribution differences. Some additions were carried forward from earlier forks or contributed PRs; see [NOTICE.md](../NOTICE.md) for attribution.

## Comparison baseline

Reviewed on **December 16, 2026**, against freshly fetched repository refs:

| Repository | Compared revision |
| --- | --- |
| Original `main` | [`d283aa114ce106b5f3b3c4875fb599abb28e8340`](https://github.com/amosblomqvist/learnharness/commit/d283aa114ce106b5f3b3c4875fb599abb28e8340) |
| Fork `custom/original-main-v0.8` | [`bf99b0f4076b9a979e07a9f0d2f881c1b4fcf6c5`](https://github.com/LukasMRiedl/learnharness/commit/bf99b0f4076b9a979e07a9f0d2f881c1b4fcf6c5) |

Original `main` declares version **0.9.1**. The original project also published [v0.9.1 on GitHub](https://github.com/amosblomqvist/learnharness/releases/tag/v0.9.1). The pinned fork declares **0.8.0**. The version in source describes the tree being compared. Original v0.8 features already included in both revisions are not counted as fork additions. The application revision above is pinned separately from subsequent documentation-only commits to avoid a self-referencing revision number. Unpushed local edits and changes on separate PR branches are outside this published-branch comparison.

The compared trees differ in **724 files**, with **33,681 additions and 60,262 deletions** when moving from original main to the fork, including tests and documentation. These snapshot statistics include both fork additions and upstream changes absent from the fork; they are not a count of fork-only features. The two-dot comparison below compares the pinned trees rather than their shared merge base. [View the complete baseline diff](https://github.com/LukasMRiedl/learnharness/compare/d283aa114ce106b5f3b3c4875fb599abb28e8340..bf99b0f4076b9a979e07a9f0d2f881c1b4fcf6c5).

This inventory was checked against source code. It does not claim that every integration was exercised live during the review. Build and port validation are recorded separately in [Changes and maintenance](local-fork-changes.md).

For a functional comparison with the original v0.8 release, including capabilities already available through different workflows, see [Original v0.8 overlap audit](v0.8-overlap-audit.md). An entry below can be an extension or a behavior change; it does not necessarily mean that the entire capability is absent upstream.

## Upstream changes not yet included

The fork still incorporates original main through `58553c6a`; the newer original revision above has not been merged into the pinned fork application revision.

- **Dictation:** original main adds managed local Parakeet transcription on the LearnHarness server, OpenAI, Groq, and a custom OpenAI-compatible transcription server alongside Deepgram. The fork retains Deepgram streaming dictation. See [upstream dictation options](https://github.com/amosblomqvist/learnharness/blob/d283aa114ce106b5f3b3c4875fb599abb28e8340/docs/getting-started.md#dictation).
- **Practice images:** original main now exposes `show_image` to Practice sessions when image-snapshot storage is available, without Teaching's annotation guidance. The fork has not included that extension; its existing Teaching image tool and plugin-name reservation remain. See [the upstream change](https://github.com/amosblomqvist/learnharness/commit/590dfb24).
- **Scanned PDFs:** original main wires and packages PDF.js WASM image decoders. The fork lacks this fix, so affected scanned pages can render blank. See [the upstream fix](https://github.com/amosblomqvist/learnharness/commit/bc24ff5f).
- **Session exports:** original main now includes recorded learner thinking, answers, confidence, revealed solutions, and timestamps in Markdown exports. The fork retains its earlier session export projection; cheat-sheet exports remain a separate feature. See [the upstream export change](https://github.com/amosblomqvist/learnharness/commit/0501a6b5).
- **Claude Code discovery:** original main tries executable candidates until one meets the minimum version, including additional Windows installation locations. The fork still selects the first executable before checking its version. See [the upstream discovery fix](https://github.com/amosblomqvist/learnharness/commit/6d1e53fd).
- **Graph and background recovery:** original main preserves saved positions for surviving chains when deleting session sources and avoids waking unopened chats or repeatedly retrying failed probe handoffs during activity polling. These fixes are not in the pinned fork revision. See [graph deletion](https://github.com/amosblomqvist/learnharness/commit/29b3b178) and [probe handoff recovery](https://github.com/amosblomqvist/learnharness/commit/f86b8957).
- **Browser access over plain HTTP:** original main generates browser IDs without relying on `crypto.randomUUID`, which is unavailable outside secure contexts such as HTTPS and localhost. The fork has not included this fix for access from another device over plain HTTP. See [the upstream browser-ID change](https://github.com/amosblomqvist/learnharness/commit/f3622a82).

- **Continuation after compaction:** original main treats compaction dividers and plan blocks as neutral when checking whether a turn should continue, whether a prompt was dismissed, or whether recovery is pending. The fork's manual compaction and atomic usage recording are separate changes and do not include this upstream fix. See [the continuation fix](https://github.com/amosblomqvist/learnharness/commit/bcc01b08).
- **Plugin UI and credential isolation:** original main adds reusable native UI controls for plugins and excludes plugin credential files and their temporary copies from agent file tools. The pinned fork has neither change. See [native plugin controls](https://github.com/amosblomqvist/learnharness/commit/a37193d6) and [plugin credential protection](https://github.com/amosblomqvist/learnharness/commit/3dbc5cd8).
- **Question shortcuts:** original main lets learners select or toggle visible answer rows with `1`–`9` and submit them separately with Enter. The numeric shortcuts remain available with the row hints hidden. See [the hint change](https://github.com/amosblomqvist/learnharness/commit/021dc8ba). The fork's keyboard settings extend device-local persistence. See [the answer shortcuts](https://github.com/amosblomqvist/learnharness/commit/a78c5483).
- **Graph and dictation refinements:** original main preserves saved graph positions while physics settings load, hides the empty-graph prompt while loading, and adds a Deepgram connection fix for slow IPv4 networks with an unusable IPv6 route. See [graph layout](https://github.com/amosblomqvist/learnharness/commit/8a42a2f4), [graph loading](https://github.com/amosblomqvist/learnharness/commit/e6798e1f), and [Deepgram connectivity](https://github.com/amosblomqvist/learnharness/commit/09eb3937).

- **Spelling:** original main preserves spelling underlines when the composer updates and offers spelling suggestions in desktop text-field context menus. See [composer spelling](https://github.com/amosblomqvist/learnharness/commit/501817e8) and [desktop spelling suggestions](https://github.com/amosblomqvist/learnharness/commit/66e45f15).
- **Model menus and accessibility:** original main offers a pi.dev catalog refresh when a model search has no results, removes explanatory notes below the model and thinking menus, and adds accessible names to the scroll-to-bottom and coverage buttons. See [catalog refresh](https://github.com/amosblomqvist/learnharness/commit/3e8b6fa8), [menu notes](https://github.com/amosblomqvist/learnharness/commit/3f0b151d), and [button labels](https://github.com/amosblomqvist/learnharness/commit/d27dbd5d).
- **Desktop packaging:** original main excludes headless process spawning and PDF reads from Turbopack tracing and validates the relevant files in the packaged server. See [the packaging fix](https://github.com/amosblomqvist/learnharness/commit/b3af51ea).

- **Plugin surfaces and discovery:** original main adds a shared right panel with richer plugin surfaces, support for wider plugin question editors and result badges, and plugin icons in Settings. Browse can display download counts and sort by popularity. These changes are outside the fork's pinned application revision. See [shared panel and plugin UI](https://github.com/amosblomqvist/learnharness/commit/eaf43bb2), [plugin questions](https://github.com/amosblomqvist/learnharness/commit/93db0df5), [icon declarations](https://github.com/amosblomqvist/learnharness/commit/894310bc), [Settings icons](https://github.com/amosblomqvist/learnharness/commit/f102b239), and [Browse changes](https://github.com/amosblomqvist/learnharness/commit/7d021174).
- **Session text and provider dependencies:** original main improves wrapping for long inline code and formulas and updates its Pi dependencies to 1.10.0. See [text wrapping](https://github.com/amosblomqvist/learnharness/commit/61f6c512) and [Pi dependency update](https://github.com/amosblomqvist/learnharness/commit/021fa98a).

- **Panel and menu refinements:** original main extends the full Plan canvas and expanded diagrams and images to the edges of their surfaces, uses app menus for host dropdowns, and refines Browse icon placement and download-count formatting. See [Plan canvas](https://github.com/amosblomqvist/learnharness/commit/d233734b), [expanded media](https://github.com/amosblomqvist/learnharness/commit/946f7ddc), [dropdowns](https://github.com/amosblomqvist/learnharness/commit/2b48cd99), and [Browse icons](https://github.com/amosblomqvist/learnharness/commit/60cb10ca).

- **Saved-session evidence and Plan navigation:** original main exposes saved-session evidence to its main learning agents, adds `grep_sessions`, and links live Plan nodes to their source teaching. The fork's learner-facing transcript search and source links are separate. See [learning-agent evidence](https://github.com/amosblomqvist/learnharness/commit/532e7d2a), [saved-session search](https://github.com/amosblomqvist/learnharness/commit/49deacd5), and [Plan navigation](https://github.com/amosblomqvist/learnharness/commit/8668cab7).
- **Markdown and editor behavior:** original main adds Markdown copy for full blocks and selections containing tables, diagrams or plugin blocks, and lets plugins use the app's code highlighter. It also adjusts scroll behavior on sends and answer submission and lets plugin editors claim Tab. See [block copy](https://github.com/amosblomqvist/learnharness/commit/7dd80c93), [selection copy](https://github.com/amosblomqvist/learnharness/commit/8792ebfd), [syntax highlighting](https://github.com/amosblomqvist/learnharness/commit/e4d20b56), [scroll behavior](https://github.com/amosblomqvist/learnharness/commit/c2a36422), and [Tab behavior](https://github.com/amosblomqvist/learnharness/commit/100a3d93).

- **Compaction and export:** original main excludes failed or aborted assistant turns when selecting and sizing a new compaction cut. Its Markdown export preserves code fences in question prompts and the leading blocks of marked quiz options. See [compaction boundaries](https://github.com/amosblomqvist/learnharness/commit/5c61c749), [question code fences](https://github.com/amosblomqvist/learnharness/commit/d3e6da7a), and [quiz option blocks](https://github.com/amosblomqvist/learnharness/commit/c649be05).
- **Plugin selections:** original main passes reconstructed Markdown to plugin selection actions when conversion is reliable, and provides plain text otherwise. This also applies to Session Notes. See [the merged selection change](https://github.com/amosblomqvist/learnharness/commit/54f98856) by Lukas Riedl.
- **Study and desktop fixes:** original main fixes an FSRS case where Good skipped a learning step, preserves independent graph chains with missing co-premises, hides the Claude Code session console on Windows, and explicitly starts Claude Code sessions in default permission mode. It also adds right-panel shortcuts and fixes side questions opening as a thin strip. See [FSRS](https://github.com/amosblomqvist/learnharness/commit/7ce1864d), [graph chains](https://github.com/amosblomqvist/learnharness/commit/ff3e84db), [Windows launch](https://github.com/amosblomqvist/learnharness/commit/8ae07bc8), [permission mode](https://github.com/amosblomqvist/learnharness/commit/ac949a8d), [panel shortcuts](https://github.com/amosblomqvist/learnharness/commit/752c7575), and [side-question layout](https://github.com/amosblomqvist/learnharness/commit/bf120199).

Other changes not yet included address the caret after unfocused dictation, malformed-input retries in Claude Code, Pi 1.7 model-catalog compatibility, duplicate preparing-question text, literal underscore gaps in streamed Markdown, production dependency lockfile advisories, TikZ blue-highlight contrast in dark mode, and shared community-package verification for website maintenance. See [the upstream changes since the fork's base](https://github.com/amosblomqvist/learnharness/compare/58553c6a980ac0f396524c7ae462cf497d0dbd29...d283aa114ce106b5f3b3c4875fb599abb28e8340). This documentation review does not integrate those application changes or certify the fork's dependencies as free of advisories.

## 1. Antigravity connection

Both branches offer an opt-in Antigravity provider over ACP, discover models and thinking levels, expose LearnHarness tools over local MCP, and resume compatible sessions. Antigravity handles model routing and billing. The implementations differ in setup, credential handling, and how they continue a conversation. See [original main's Antigravity integration](https://github.com/amosblomqvist/learnharness/blob/d283aa114ce106b5f3b3c4875fb599abb28e8340/docs/antigravity-acp.md) and [the fork's Antigravity guide](antigravity.md).

| Area | Original `main` | Pinned fork |
| --- | --- | --- |
| Setup and sign-in | Uses the locally installed `agy` CLI (1.5.28 or newer). The CLI owns sign-in, and model discovery is cached in memory. | Can install a verified managed ACP runtime, use an existing compatible CLI, or take an explicit executable path. Settings drives browser sign-in, supports a manual redirect for a remote host, and keeps an isolated profile and a persisted model catalog. |
| Agent and tool execution | The CLI owns the agent loop. The app executes declared MCP tools and refuses generic Antigravity inference requests. | The host integrates Antigravity with its streaming and tool continuation flow, with model discovery, tool permissions and pending learner input tied to the selected runtime. |
| Conversation history | Starts a new process per turn and resumes through a verified native reference when available. A fresh session can continue an existing conversation with a one-time handoff capped at 256 KiB for historical blocks. The handoff excludes thinking and replaces historical images with placeholders. See [upstream conversation continuation](https://github.com/amosblomqvist/learnharness/commit/811f7cb7). | Can keep a worker waiting for learner input, resume supported completed sessions from private checkpoints, or rebuild context from stored history when necessary. |

Original main's implementation landed in [#1336](https://github.com/amosblomqvist/learnharness/pull/1336). Its [source guide](https://github.com/amosblomqvist/learnharness/blob/d283aa114ce106b5f3b3c4875fb599abb28e8340/docs/antigravity-acp.md#5-references) credits the initial [#1045](https://github.com/amosblomqvist/learnharness/pull/1045) implementation and lists the references for native-session handling.

Original main also keeps Antigravity input acceptance and native turn settlement on its ACP route. On Windows those writes require atomic replacement. An empty main turn reports an error and does not publish a new native continuation reference. See [the upstream native persistence update](https://github.com/amosblomqvist/learnharness/commit/76e4d3c6).

Original main now aborts setup before dispatch if an effort or permission-mode acknowledgement explicitly reports a different model. It also retries removal of the working directory briefly after the process has stopped if the filesystem reports a transient sharing violation. See [model selection validation](https://github.com/amosblomqvist/learnharness/commit/d09a11ef) by Lukas Riedl and [working-directory cleanup](https://github.com/amosblomqvist/learnharness/commit/11cae647).

## 2. Context limits and compaction

Automatic compaction exists in both branches. The fork changes its default and adds manual compaction. It also compacts Antigravity history locally, while original main leaves its native tutoring history to the CLI:

The 16,384-token reserve, 150,000-token fallback, safe conversation boundaries, active-turn checks, and recording of compaction usage already exist in v0.8. The fork reuses these protections; saving the marker and usage together changes write consistency, not whether usage is recorded.

- An unset threshold means **Auto: 90% of the model context window**, capped to leave at least 16,384 tokens of reserve. When the window is unknown, the fallback is 150,000 tokens. Explicit thresholds remain supported and are bounded by the available window.
- `/compact` requests immediate compaction even below the automatic threshold.
- Manual compaction respects running responses and concurrent compaction. It preserves the active task and recent learner input at valid interaction boundaries.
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

Both branches provide editable, automatically saved Markdown notes for a session and let the learner append selected tutor text. Original main provides this through the opt-in Core [Session Notes plugin](https://github.com/amosblomqvist/learnharness/blob/d283aa114ce106b5f3b3c4875fb599abb28e8340/plugins/session-notes/README.md), with host-rendered tables, diagrams and math. It saves one Markdown file per session in plugin data and keeps the editor draft when it detects a save conflict. The fork uses its built-in cheat sheet. Its distinct features include adding whole teacher responses with `+` and exporting notes to PDF, DOCX and plain text.

- Persist a Markdown cheat sheet for each session.
- Add complete teacher answers with `+`, or add selected passages from the selection menu.
- Adding content while the sheet is open updates it immediately and preserves unsaved edits; appends share the editor's save queue.
- Open it from the session header or `/cheatsheet`. Session rows do not include a separate cheat-sheet button.
- Search its rendered content with the search button or Ctrl/Cmd+F, with highlighted matches, a match count, and previous/next navigation (Shift+Enter/Enter). Search stays inside the sheet; Escape closes the search before the sheet. Searching while editing switches to the preview without discarding edits.
- Edit Markdown directly, with automatic saving and visible save/error status.
- Open at the **bottom** each time; preserve relative reading position when switching between editing and preview.
- Export to **PDF, Word DOCX, Markdown, or plain text**. Electron uses a native PDF save dialog; the browser uses a print view.
- Remove cheat sheets when their session is deleted. Git-based backup can include their Markdown files with the learning data.

DOCX exports preserve common document structure, but mathematical expressions remain source text. PDF output renders mathematics. Cheat sheets are learner-maintained notes, not an automatically generated summary of every lesson.

## 5. Images and file input

Both branches support clipboard images in the in-session composer and native question and Practice editors, with removable previews. Original main requires an image-capable model and keeps staged images in memory. Its clipboard support excludes opening prompts, side questions, reading-thinking fields, and plugin editors. See [the upstream clipboard change](https://github.com/amosblomqvist/learnharness/commit/39c16180).

The fork also handles clipboard images in new-session prompts and “Thinking while reading,” adds direct image drops to supported in-session editors, and saves main composer drafts with their staged images. Drawing Pad image submissions are available in both branches.

- Preview and remove staged images; open submitted images in the image viewer.
- Accept PNG, JPEG, WebP, and GIF up to 25 MiB per file, checked by file signature. SVG is excluded.
- Preserve both text and images when pasted together.
- Route drops to the intended reading, thinking, or answer field without also adding them to the surrounding composer.
- Improve pasted desktop file paths, including Linux clipboard formats and UNC paths.

The paperclip still inserts **local file paths**, including paths to images; it does not create embedded image attachments. Embedded images come from paste or supported drop targets. Start-page drops remain path-based, while pasted images can start a session. The fork requires nonempty text for native free-text answers. Original main also accepts an image-only answer in that editor. The main composer and supported start, pause, and Practice flows allow image-only submissions.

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
- The fork uses side margins for header actions on wide windows. Original main now also has a shared right panel, with its own plugin surfaces and layout. Right-side controls and plugin actions form a vertical rail aligned to the small plan below, with the same width and left edge. Long plugin labels wrap; the rail scrolls if necessary. Narrow windows retain the compact header layout.
- Titles and sidebar entries can wrap onto two lines.
- The active session is more clearly marked, and Home remains accessible independently of the sidebar.
- On smaller windows, the sidebar opens as an overlay.
- A smaller fade zone appears above the dock.
- Answer `+` and side-question `?` actions share existing lines when space permits instead of creating unnecessary empty rows.
- The Settings dialog is slightly wider.

Both current upstream and the fork position session-statistics popovers outside clipping containers. That is no longer a fork-only improvement; their portal placement and viewport-sizing implementations still differ.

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

## 12. Git-based backup and synchronization

The custom Device Sync subsystem was removed on December 6, 2026. Backup and synchronization can instead use the existing [LearnHarness Git community plugin](https://github.com/heohlee/learnharness-git), installed through the original v0.8 catalog. This is an optional third-party plugin available to upstream users too, not a fork-only synchronization implementation.

The December 6 local setup recorded catalog version 0.1.2 enabled, with no learning-data Git repository, remote, schedule or automatic push configured. This is a historical setup record, not a check of the current running installation. Installing this fork's source or binary does not automatically install the plugin or publish learning data.

## 13. Retired sync hosting and encryption

The built-in SSH/cloud-folder/host transports, encrypted sync scopes, peer/device locks, sync-delete prompts and host tray lifetime were removed. Existing learning records and legacy sync files/backups are left untouched. The app no longer starts the old sync service or reads its configuration. Device-local drafts and keyboard persistence remain independent and supported.

The Git plugin does not replace active-session device locks, synchronize with running app writes, or refresh every native data view after a pull. Use one device at a time and complete active work before pulling. A private Git remote is not the former password-encrypted sync format. Before enabling uploads, review which files Git will track, including any runtime or private plugin files under the data directory. See [Git backup and retired Device Sync](device-sync.md).

## 14. Plugin lifecycle now follows original v0.8

The additional manual ZIP preview/drop installer, direct off-catalog update API, whole-folder uninstall API and `onUninstall` extension were removed. Installation, catalog updates and data-preserving removal follow original v0.8. Current original main also lets eligible catalog plugins stage updates from their Settings page, with optional automatic checks off by default. A permitted cold start applies verified updates. This newer workflow is outside the pinned fork revision. See [upstream catalog updates](https://github.com/amosblomqvist/learnharness/commit/91ebc9ff). The original documented manual copy/extraction and local-build installation script remain available.

Existing plugin packages and their saved data are not removed or relabelled as catalog-owned. Manually installed packages are still discovered normally; they continue to use their existing manual update path unless deliberately moved to catalog ownership. No separate Plugin Manager plugin is installed.
## 15. Other runtime changes

- Extend empty-response handling to reasoning-only responses without visible text or tool calls, with controlled recovery on supported provider paths and clearer errors.
- Add diagnostic categories, dispatch information, and available HTTP status to subscription errors.
- Instruct newly generated interactive demos to use **dark mode throughout**, independently of the app/system theme. Current upstream instead asks demos to follow the embedding lesson's light or dark color scheme and update when it changes; dark-mode support itself is therefore shared.
- Let learners edit a flashcard during scheduled review: after reveal, an Edit button opens the existing Edit cue dialog, and saving keeps the current review ratable and the schedule unchanged. Upstream edits cards only in the Flashcards library. Extra practice has no Edit button.
- Validate malformed chat/job data more carefully and refresh session data when applying artifact UI updates.
- Reserve the already existing `show_image` tool name against plugin-name collisions.
- Share the existing atomic writer across subsystems and allow binary input. Atomic writing itself is not a new fork feature.

## 16. Desktop startup, releases, and project maintenance

Upstream already supervises its desktop backend, checks readiness, publishes platform releases, updates from GitHub Releases, excludes sensitive build inputs, and has a product/download website. The differences below concern the separate switcher, extra target, fork destinations, and fork-specific release policies.

- Separate Windows switch-launcher sources select Original or Fork, share learning data, and maintain separate runtime profiles. They check existing processes, port ownership, and HTTP readiness before opening Electron, then supervise backend shutdown.
- The release workflow targets native **Windows ARM64** alongside the existing platform targets and merges x64/ARM64 Windows update feeds in a draft release.
- Point the fork's updater and release-note links at **LukasMRiedl/learnharness**.
- Build fork macOS releases unsigned and unnotarized, while keeping the original repository's signing requirements.
- Add a GitHub Pages download site, attribution notices, and guides for the additional integrations and maintenance paths.
- Exclude private profiles and device data from build output.
- Include 14 fork-only direct runtime dependencies and one type dependency, chiefly for document processing, exports, and archives. Original main separately adds `sherpa-onnx-node` for local dictation, so the net manifest difference is 13 runtime dependencies. The SSH runtime and type dependencies were removed with Device Sync.
- Add or update regression tests for these features. Their presence does not imply a newly completed all-green test run.

As of this review, the fork has no published GitHub releases or installers. Workflow targets, draft-release support, and locally prepared application builds do not imply that a downloadable fork release exists; original-project downloads do not contain the fork additions.

## Keeping this comparison current

This page describes the maintained fork, not a proposal or a historical release. For application changes that add, remove, or alter a difference, update the relevant section in the same commit or PR. When integrating upstream, remove items that are now shared, or describe only the remaining divergence. Keep limitations and attribution accurate.

Verify claims against the implementation and freshly fetched original `main` and maintained fork refs. Update the comparison date, pinned application revisions, and snapshot statistics when the substantive comparison changes. Documentation-only commits do not require repinning the application revision or creating a daily date-only commit. Do not equate release workflow support with an already published installer, or repository state with the currently running installation.

A recurring maintenance check is configured in the maintainer's Codex chat to detect drift and publish documentation-only corrections. That schedule is external to this repository; it is not a GitHub Action and is not installed by cloning the project.
