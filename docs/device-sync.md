# Git backup and retired Device Sync

The custom Device Sync implementation was removed on December 6, 2026. Use the existing [LearnHarness Git plugin](https://github.com/heohlee/learnharness-git) from Settings → Community plugins → Browse for optional Git backup and synchronization. The original catalog verifies the selected package checksum, installs it, and manages updates.

## Current local setup

Catalog version 0.1.2 is installed and enabled on the maintained Windows installation. The plugin reports no repository, no remote and no scheduled sync. It does not upload learning data merely by being enabled. No GitHub data repository has been created.

When backup is wanted, open Git, initialize the learning-data repository, review the files to include and exclude, and connect an explicitly chosen private remote. Select an interval and automatic pull/push only after the first reviewed sync. Follow the plugin's current documentation for a second computer; do not overwrite existing learning data by cloning without a backup.

## Differences from the removed subsystem

Git provides version history, commit/pull/push, conflict handling and deletion handling. It does not implement the previous encrypted sync storage, integrated LAN host, per-category sync switches or remote active-session locks. It operates on files without coordinating native in-progress writes or refreshing every app view after pulls. Finish active work before pulling and avoid concurrent edits to the same learning data across devices.

The plugin stages non-ignored data-directory files. Its defaults do not reproduce the old sync category allowlist: for example, this fork can have downloaded Antigravity runtimes under `data/antigravity/`. Review exclusions before publishing; do not assume the plugin's sensitive-filename warning examines every credential value. Provider credentials and device-local drafts normally live outside the learning-data directory.

## Preserved data

Removal changes application code, not stored learning records. Existing chats, graph records, cheat sheets, plugin data and old Device Sync files/backups remain on disk. They are not automatically imported into Git or deleted. Existing `.lh-sync` build/Git exclusions remain to keep legacy private files out of source distributions. Local draft and keyboard storage remains supported.
