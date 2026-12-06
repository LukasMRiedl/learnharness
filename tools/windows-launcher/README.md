# Windows launcher

These files come from an existing Windows installation and launch either the installed original app or the local fork. They are not an installer: cloning this repository does not create the runtime environment or the directory layout described below.

## Existing layout

The scripts expect the following shared installation directory. In the validated installation, `node` contained Node.js **26.13.1** and `desktop` contained Electron **44.9.3**. Each directory must contain the complete corresponding runtime; the executable files alone are not sufficient.

```text
installation-directory/
├── LearnHarness-Wechsel.ps1
├── desktop-runner.cjs
├── LearnHarness-Wechselstarter.cs
├── LearnHarness-Wechselstarter.exe   # compiled separately from source
├── LearnHarness starten.cmd
├── app-0.8.0-original-main/                  # built fork app with node_modules and .next
├── node/                            # includes node.exe
├── desktop/                         # includes electron.exe
└── state/                           # local state, profiles, and logs
```

The application requires `.next\BUILD_ID` and `node_modules\next\dist\bin\next` in the fork directory. The original app is expected at `%LOCALAPPDATA%\Programs\learnharness\LearnHarness.exe`. Shared learning data must already exist at `%APPDATA%\LearnHarness\data`.

Build the app with `npm run build` in its final installation directory, using the portable Node runtime. Next.js 16.4.6 creates Windows junctions under `.next/node_modules` that target packages in that directory's `node_modules`. A recursive file copy of `.next` from another checkout can turn those junctions into ordinary directories and break transitive dependency resolution; this was reproduced with Shiki and `@shikijs/core`. Keep the previous build for rollback, rebuild at the destination, and verify that the home page responds successfully before accepting the desktop update.

## Build and use the launcher

Run the following in the installation directory to build the graphical launcher with the Windows .NET Framework C# compiler:

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /out:LearnHarness-Wechselstarter.exe .\LearnHarness-Wechselstarter.cs
```

`LearnHarness-Wechselstarter.exe` opens a choice between **Original** and **Fork**. Alternatively, `LearnHarness starten.cmd` offers the same choice in a console. Both call `LearnHarness-Wechsel.ps1` with the selected mode.

The original app and fork run alternately and share the same learning data. Fully close the running instance before switching. The fork starts its local server at `http://localhost:3001`; an occupied port prevents startup. It uses separate authentication, sync, device, and Electron profile data under `state`, which also holds its startup status file and logs. Closing the fork window causes the supervisor to shut down the server.

Runtimes, the built application, the compiled launcher, learning and profile data, logs, and credentials are not included in these sources.
