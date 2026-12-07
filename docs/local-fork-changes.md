# Current basis: original main, version 0.8.0

For the maintained feature-by-feature comparison, see [Differences from the original](fork-differences.md). This page records the port, validation, and historical provenance.

Since 2026-12-06, `custom/original-main-v0.8` starts directly at original `main` commit `58553c6a980ac0f396524c7ae462cf497d0dbd29`. This includes the v0.8.0 tag (`0aecb368`) and all subsequent upstream changes through that main commit. The previous branch `custom/windows-antigravity` at `110fa925` remains available for rollback and provenance. The port carries forward existing functionality without keeping the Joao branch as its Git base.

Preserved additions include Antigravity ACP and Windows sign-in, model context limits and compaction, the Windows desktop launcher, cheat sheets and exports, attachment/draft persistence, session reading/plan/thinking improvements, and slash commands. Upstream's plugin catalog, Pi 1.7.0, Pele/Temml rendering, image-safe compaction, probe recovery, and editor/Windows fixes remain in place. The update feed now points to `LukasMRiedl/learnharness`, not Joao's releases.

## GitHub fork-parent verification (2026-12-07)

The [GitHub repository metadata](https://api.github.com/repos/LukasMRiedl/learnharness) now lists `amosblomqvist/learnharness` as both the direct `parent` and the fork-network `source` of `LukasMRiedl/learnharness`. The default branch remains `custom/original-main-v0.8`. This matches the codebase migration recorded above; the local `upstream` remote already points to the original project. Historical Joao-based branch records and contributor credits remain valid.

## Validation of this port (2026-12-06)

- Production build, root TypeScript check, and ESLint pass using the installed Node 26.13.1 runtime.
- Focused UI, plugin/desktop, compaction, streaming, settings, sync, and attachment regression suites were run. The updated plugin API reference matches its generated declarations.
- Native provider initialization passes offline with zero network attempts. The curated standalone server passes HTTP/API, compression, core-plugin, and external-plugin checks with disposable data and an empty auth file. The first cold start exceeded the smoke script's 30-second budget; a diagnostic run with a 120-second startup budget passed without application changes.
- The complete test suite is not claimed green: Windows symlink permission fixtures also fail on original main, and POSIX fake-command fixtures for model discovery also fail on the previous fork. Those baseline failures were reproduced separately.
- The new installation is prepared separately as `app-0.8.0-original-main`; switching the launcher does not restart the currently running learning session. Previous installations and the former branch remain available for rollback.
## Chat submission, open cheat sheets, and v0.8 overlap review (2026-12-06)

- Ordinary chat sends clear their captured draft when the optimistic message appears and scroll that message into view. Delayed acknowledgments preserve newer drafts; failed delivery restores the captured draft only when the learner has not edited it.
- Adding an answer to an open cheat sheet updates the visible sheet immediately, reveals the addition, and serializes saves with existing edits. The closed-sheet append path remains available.
- Focused session-model, keyboard, input, plugin-submission, and cheat-sheet regression tests pass. ESLint and the production build, including TypeScript checking, pass.
- The isolated production-browser regression in `scripts/smoke-composer-send.mjs` passes delayed sends with and without the sheet, open-sheet insertion and persistence, failed-send recovery, and protection of a newer draft on both success and failure. It uses disposable data and intercepted model requests.
- The ready installation is `app-0.8.0-cheatsheet-search`, selected for the next manual launcher start. The active learning app was not restarted.
- All 16 comparison groups were reviewed against original v0.8.0 and current original main. See [the overlap audit](v0.8-overlap-audit.md); the feature inventory now distinguishes new capabilities, extensions, and design alternatives.
## Native plugin lifecycle and optional Git sync (2026-12-06)

- Removed the extra manual ZIP installer/update/uninstall endpoints and UI, and the optional `onUninstall` SDK extension. The original v0.8 catalog and local installation script remain; existing installed packages and data are preserved.
- Removed custom Device Sync, its transports/host/encryption, startup hooks, API/UI, cross-device session locks and tray-host lifetime. Removed the exclusive `ssh2` and `@types/ssh2` dependencies. Device-local draft/keymap persistence and the shared atomic writer remain.
- Installed and enabled LearnHarness Git 0.1.2 via the native catalog in the local Windows learning profile. No repository, remote, schedule or automatic push was configured because the owner has not used synchronization. No data migration or upload took place.
- Targeted removal regressions: 240 chat/compaction/settings/desktop/data-preservation tests passed. Plugin regression run: 94 of 99 passed; five unchanged original tests fail at Windows symlink creation with `EPERM`. The original local-install npm fixture passes with Git Bash as its temporary script shell.
- The catalog-checksummed Git plugin passed an isolated real-Git Windows backup/sync test against a disposable local bare repository. Its separate upstream suite passed 288/314; the remaining tests require unsupported Windows filenames, symlink permissions or POSIX permission semantics. This is not a claim that every upstream test passed.
- Production build (including TypeScript and regenerated plugin authoring kit), ESLint on all changed TypeScript files, and the isolated production-browser composer/cheat-sheet regression pass.
- See [Git backup and retired Device Sync](device-sync.md) for behavioral limitations and preparation before the first remote upload.
## Vertical session actions (2026-12-06)

- Wide sessions place the right-hand controls and plugin actions in one vertical rail, sharing the small plan's width and left edge. Status and coverage remain together. Long plugin names wrap; excess plugin actions scroll without clipping the coverage popup.
- Compact windows keep the existing header and plugin overflow menu.
- Validation: production build and TypeScript, ESLint on changed components, and all seven plugin-chrome tests passed. An isolated production-browser check covered 3000×1000, 1700×1000, 1280×720 and 1024×768, plus narrow-window resizing and a sidebar toggle. Additional long labels used rendered plugin-button fixtures; no learner messages or provider requests were sent.
- Prepared separately as `app-0.8.0-vertical-actions` for the next desktop start. The active learning app was not restarted.

## Future updates

Use `upstream = https://github.com/amosblomqvist/learnharness.git` and integrate `upstream/main` on the maintained branch. Do not merge Joao releases as the application base. Check overlap with custom additions and validate against isolated data before switching an installation. The existing learning and authentication storage locations remain unchanged. Legacy Device Sync files are preserved but no longer used.

## Historical port record

The sections below document the old starting point and its original validation; they are not current installation instructions.

# Local Windows and Antigravity customizations

This fork preserves the LearnHarness source installed on November 28, 2026. It is based on [JoaoLuz-pixel/learnharness v0.7.4](https://github.com/JoaoLuz-pixel/learnharness/tree/v0.7.4), commit `e7ff76282e219808aa77452dd1433668a41cd618`. The original project is by [Amos Blomqvist and contributors](https://github.com/amosblomqvist/learnharness). The AGPL-3.0-only license is unchanged.

## Branches and comparison

- `baseline/joao-v0.7.4`: the unchanged starting point.
- `custom/windows-antigravity`: the customized installed source plus documentation; this fork's default branch.
- `main`: the Joao version copied when the fork was created; it is not automatically synchronized with our changes.

[All changes from the baseline](https://github.com/LukasMRiedl/learnharness/compare/baseline/joao-v0.7.4...custom/windows-antigravity) · [Commit history](https://github.com/LukasMRiedl/learnharness/commits/custom/windows-antigravity)

## Separate changes

| Commit | Contents and provenance |
| --- | --- |
| `b023a021` | Port of the opt-in Antigravity ACP integration from [PR #761 by Ignacio Ledesma](https://github.com/amosblomqvist/learnharness/pull/761), PR head `40278d7c6f709beac6ede83f5f545de93181e2b4`. Includes adaptations for Joao v0.7.4, including TypeBox imports, settings, tracing, and build dependencies. |
| `2e723efc` | Existing local ACP identity: `clientInfo.name = "zed"`, version `1.30.2`, used consistently for initialization, authentication, and runtime probes. This is a pinned local customization, not automatic detection of an installed Zed editor. |
| `a1914477` | Existing Windows test adjustments: launch the fake ACP process through Node and set the working directory for its child processes. |
| `e50ac869` | Windows sign-in detection: in addition to the file-based profile, check for the `gemini:antigravity` Credential Manager entry. The same check is used for status and provider availability. Only metadata is read. Presence does not verify account identity or a successful model request. |
| `b5efebaf` | Four unchanged Windows launcher source files and documentation of the existing installation layout. |

The changes were reconstructed from the installed source. This commit sequence separates the porting steps; it does not represent the original development chronology. Before the documentation additions, all 71 substantively changed app files in the Windows working directory matched the installed application by SHA-256. The four launcher sources were also byte-identical. Git may normalize CRLF to LF in these text files; the stored Git contents were also checked with that normalization taken into account. Generated build files are excluded from this comparison.

The current [Antigravity guide](antigravity.md) describes the fixed identity and Windows sign-in detection. The ADRs record the original decisions in the imported PR; their statements about the former client identity are superseded by the local customization listed above.

## Subsequent ACP tool-permission fix

The CLI can discover tools yet fail to execute them because the imported permission matcher expects MCP metadata that `agy` 1.5.18 does not send. The CLI instead supplies the qualified `toolCall.name`. The fix accepts an exact declared LearnHarness tool name on the active ACP session, preserves the existing structured metadata contract, and rejects conflicting identities. CLI processes also use Google's documented `--process-per-session` flag for HTTP MCP support.

The regression fixture now covers both permission formats, including returning a tool result into the parked conversation. Stream tests launch the fake runtime through Node so they execute on Windows. Typecheck, the production build, and all 11 stream tests pass. The broader publication suite now has 118 passing and 43 failing tests (previously 108 and 51); no newly failing test names were introduced. The remaining failures are pre-existing and this is not an all-green repository test result.

Real `agy` 1.5.18 tests with Gemini 4 Neon and Claude Opus 5.5 each completed an isolated `ask_user_question` call, waited for a synthetic answer, and returned the random value supplied only through that tool result. These tests used the production stream implementation without changing the user's learning data. The historical publication-only results below remain a record of the original snapshot.

## Windows desktop

See the [Windows launcher guide](../tools/windows-launcher/README.md) for the directory layout, Node/Electron versions, compilation, and shared learning data. These sources are not a new installer. Runtimes, compiled executables, learning data, profiles, credentials, backups, and local logs are not published.

This repository initially publishes source code only, with no separate binary release. The inherited Electron packaging configuration still points to Joao as the update source and retains the existing app ID. Review that configuration separately before publishing a dedicated installer or update channel; it was left unchanged when preserving these customizations.

## Porting to the original project later

The local working copy uses `origin` for this fork, `joao` for JoaoLuz-pixel/learnharness, and `upstream` for amosblomqvist/learnharness. After a fresh clone, configure the two additional remotes locally:

```sh
git remote add joao https://github.com/JoaoLuz-pixel/learnharness.git
git remote add upstream https://github.com/amosblomqvist/learnharness.git
```

To port the changes to the original project's current version at a later date:

```sh
git fetch upstream
git switch -c port/original-antigravity upstream/main
git cherry-pick b023a021
git cherry-pick 2e723efc
git cherry-pick a1914477
git cherry-pick e50ac869
# Optional: include the existing Windows installation layout.
git cherry-pick b5efebaf
```

Before each step, check whether the original project already includes the feature. Resolve conflicts against its current interfaces and test the result. The first port commit includes adaptations specific to Joao v0.7.4, so it is not guaranteed to apply cleanly to arbitrary versions of the original project. Then test with a copy of the learning data, including saved image answers, before switching the installed application.

## Publication validation

Validated on November 28, 2026, on Windows x64 with Node.js 26.13.1, using a separate working copy and isolated data/authentication paths:

- `npm ci`: passed, including the pinned new ACP dependencies. The Electron binary download was skipped with `ELECTRON_SKIP_BINARY_DOWNLOAD=1` for this source/server validation.
- `npm run plugins:setup`: all five plugin packages prepared successfully.
- `npm run typecheck`: passed after plugin setup completed.
- `npm run build`: passed, including core plugins, the authoring package, Next.js compilation, TypeScript checks, and route generation.
- Windows launcher: PowerShell parsing and `node --check` passed; the C# source compiled successfully into a temporary Windows executable using the existing .NET Framework compiler, without launching it.

The focused test suite includes all `antigravity*.test.ts`/`.tsx` files plus `empty-response-guard.test.ts`, `provider-tracing.test.ts`, and `settings-body.test.ts`. It ran with `NODE_ENV=test`, `node --import tsx --test --test-reporter=tap --test-timeout=45000 --test-concurrency=3 --test-force-exit`, the same Node version, and the same pinned dependencies across all compared versions:

| Version | Passed | Failed |
| --- | ---: | ---: |
| Initial port `b023a021` | 100 | 59 |
| Before the keyring fix, `a1914477` | 108 | 51 |
| Published application code | 108 | 51 |

The 51 failing test names are identical before and after the keyring fix. This comparison found no newly failing tests. Eight previously failing ACP client tests pass with the existing Windows fixture adjustments. All ten ACP client tests pass in the final version. Remaining failures include Windows fixtures reporting `spawn EFTYPE`; this is explicitly not an all-green run or a result for the entire repository test suite.

Installing the unchanged `ui-showcase` plugin reported three npm audit findings rated "high". Dependencies were not upgraded as part of preserving this source snapshot. Sandbox-related installation errors were resolved by repeating the same installation outside the sandbox; the initial typecheck attempted before plugin setup completed is not counted as completed validation.

No real model requests were made. Account identity, successful inference, token expiry, and logout were not revalidated for this publication. The production installation and actual learning data were not changed.
