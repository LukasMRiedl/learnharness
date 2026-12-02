[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Fork', 'Original')]
    [string] $Mode
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$appDirectory = Join-Path $PSScriptRoot 'app-0.7.5-pr761-letter'
$nodeExecutable = Join-Path $PSScriptRoot 'node\node.exe'
$electronExecutable = Join-Path $PSScriptRoot 'desktop\electron.exe'
$supervisorScript = Join-Path $PSScriptRoot 'desktop-runner.cjs'
$stateDirectory = Join-Path $PSScriptRoot 'state'
$runnerFile = Join-Path $stateDirectory 'runner.json'
$originalExecutable = Join-Path $env:LOCALAPPDATA 'Programs\learnharness\LearnHarness.exe'
$learningData = Join-Path $env:APPDATA 'LearnHarness\data'
$port = 3001
$url = "http://localhost:$port"

function Get-Listener {
    $connections = & "$env:SystemRoot\System32\netstat.exe" -ano
    if ($LASTEXITCODE -ne 0) {
        throw 'Windows konnte die TCP-Listener nicht abfragen.'
    }
    foreach ($line in $connections) {
        # An unspecified peer at port zero identifies a TCP listener in any Windows locale.
        if ($line -match "^\s*TCP\s+(?<Address>\S+:${port})\s+(?:0\.0\.0\.0|\[::\]):0\s+\S+\s+(?<ProcessId>\d+)\s*$") {
            [pscustomobject]@{
                Address = $Matches.Address
                ProcessId = [int] $Matches.ProcessId
            }
        }
    }
}

function Get-ForkNode {
    Get-Process -Name node -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $nodeExecutable }
}

function Get-RecordedRunner {
    if (-not (Test-Path -LiteralPath $runnerFile -PathType Leaf)) {
        return
    }
    try {
        $record = Get-Content -LiteralPath $runnerFile -Raw | ConvertFrom-Json
    } catch {
        throw "Der Fork-Startstatus ist nicht lesbar: $runnerFile"
    }
    if ($record.ProcessId -le 0 -or $record.StartTicks -le 0) {
        throw "Der Fork-Startstatus ist ungültig: $runnerFile"
    }
    $candidate = Get-Process -Id $record.ProcessId -ErrorAction SilentlyContinue
    if ($candidate -and $candidate.StartTime.ToUniversalTime().Ticks -eq [long] $record.StartTicks) {
        $candidate
    }
}

function Get-ForkWindow {
    Get-Process -Name electron -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $electronExecutable -and $_.MainWindowHandle -ne 0 } |
        Select-Object -First 1
}

function Show-ForkWindow {
    param([IntPtr] $Window)

    if (-not ('LearnHarnessDesktopWindow' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class LearnHarnessDesktopWindow
{
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
    }
    if ([LearnHarnessDesktopWindow]::IsIconic($Window)) {
        [void] [LearnHarnessDesktopWindow]::ShowWindowAsync($Window, 9) # SW_RESTORE
    }
    for ($attempt = 0; $attempt -lt 8; $attempt++) {
        [void] [LearnHarnessDesktopWindow]::SetForegroundWindow($Window)
        if ([LearnHarnessDesktopWindow]::GetForegroundWindow() -eq $Window) {
            return
        }
        Start-Sleep -Milliseconds 125
    }
    throw 'Der Fork läuft bereits. Windows hat das Aktivieren des Fensters verweigert. Wähle das LearnHarness-Fenster in der Taskleiste.'
}

$userSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex = [System.Threading.Mutex]::new($false, "Global\LearnHarness.ForkSwitch.$userSid")
$ownsMutex = $false
$supervisor = $null
$recordedByThisRun = $false
$exitCode = 0

try {
    try {
        $ownsMutex = $mutex.WaitOne(0)
    } catch [System.Threading.AbandonedMutexException] {
        $ownsMutex = $true
    }
    if (-not $ownsMutex) {
        $recorded = Get-RecordedRunner
        $desktop = Get-ForkWindow
        if ($recorded -and $recorded.Path -eq $nodeExecutable) {
            if ($desktop -and $Mode -eq 'Fork') {
                Show-ForkWindow $desktop.MainWindowHandle
                return
            }
            if ($desktop -and $Mode -eq 'Original') {
                throw 'Der Fork läuft noch. Schließe zuerst sein LearnHarness-Fenster.'
            }
        }
        # The window can disappear before the backend drains and the old launcher releases its mutex.
        try {
            $ownsMutex = $mutex.WaitOne(30000)
        } catch [System.Threading.AbandonedMutexException] {
            $ownsMutex = $true
        }
        if (-not $ownsMutex) {
            $desktop = Get-ForkWindow
            if ($desktop -and $Mode -eq 'Fork') {
                Show-ForkWindow $desktop.MainWindowHandle
                return
            }
            throw 'Der vorherige Start oder das Beenden des Forks dauert noch an.'
        }
    }
    $listeners = @(Get-Listener)
    if ($listeners.Count) {
        $owners = ($listeners.ProcessId | Sort-Object -Unique) -join ', '
        throw "Der lokale TCP-Port $port ist noch belegt (Prozess-ID $owners). Beende die laufende Instanz, bevor du wechselst."
    }
    if (@(Get-ForkNode).Count -or (Get-RecordedRunner) -or (Get-ForkWindow)) {
        throw 'Ein Fork-Prozess läuft noch. Warte, bis er vollständig beendet ist.'
    }

    $original = @(Get-Process -Name LearnHarness -ErrorAction SilentlyContinue)
    if ($Mode -eq 'Original') {
        if (-not $original.Count) {
            if (-not (Test-Path -LiteralPath $originalExecutable -PathType Leaf)) {
                throw "Die Installation des Originals wurde nicht gefunden. Erwartet wird $originalExecutable"
            }
            Start-Process -FilePath $originalExecutable -WorkingDirectory (Split-Path -Parent $originalExecutable)
        }
        return
    }
    if ($original.Count) {
        throw 'Das Original läuft noch. Schließe sein LearnHarness-Fenster vollständig, bevor du den Fork startest.'
    }
    if (-not (Test-Path -LiteralPath $learningData -PathType Container)) {
        throw "Der gemeinsame Lernstand wurde nicht gefunden. Erwartet wird $learningData"
    }
    foreach ($file in @($nodeExecutable, $electronExecutable, $supervisorScript, (Join-Path $appDirectory '.next\BUILD_ID'))) {
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
            throw "Die Fork-Installation ist unvollständig. Es fehlt $file"
        }
    }

    New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
    $env:LH_DATA_DIR = $learningData
    $env:LH_AUTH_FILE = Join-Path $stateDirectory 'auth.json'
    $env:LH_SYNC_DIR = Join-Path $stateDirectory 'sync'
    $env:LH_DEVICE_DIR = Join-Path $stateDirectory 'device'
    $env:LH_DESKTOP_PROFILE = Join-Path $stateDirectory 'electron'
    $env:LH_DESKTOP_ELECTRON = $electronExecutable
    $env:LH_DESKTOP_APP = $appDirectory
    $env:LH_DEV_URL = $url
    $env:NEXT_TELEMETRY_DISABLED = '1'

    $desktopLog = Join-Path $stateDirectory 'desktop.log'
    $errorLog = Join-Path $stateDirectory 'desktop-error.log'
    $supervisor = Start-Process -FilePath $nodeExecutable -ArgumentList ('"' + $supervisorScript + '"') `
        -WorkingDirectory $appDirectory -WindowStyle Hidden -RedirectStandardOutput $desktopLog -RedirectStandardError $errorLog -PassThru
    $null = $supervisor.Handle
    if (-not $supervisor.HasExited) {
        $temporaryRecord = "$runnerFile.$PID.tmp"
        @{
            ProcessId = $supervisor.Id
            StartTicks = $supervisor.StartTime.ToUniversalTime().Ticks
        } | ConvertTo-Json -Compress | Set-Content -LiteralPath $temporaryRecord -Encoding ASCII
        if (Test-Path -LiteralPath $runnerFile) {
            [System.IO.File]::Replace($temporaryRecord, $runnerFile, [NullString]::Value)
        } else {
            [System.IO.File]::Move($temporaryRecord, $runnerFile)
        }
        $recordedByThisRun = $true
    }
    $supervisor.WaitForExit()
    if ($supervisor.ExitCode -ne 0) {
        throw "Der LearnHarness-Fork konnte nicht gestartet oder regulär beendet werden (Exitcode $($supervisor.ExitCode)). Details: $errorLog"
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    $exitCode = 1
} finally {
    if ($recordedByThisRun -and $supervisor.HasExited) {
        Remove-Item -LiteralPath $runnerFile -Force -ErrorAction SilentlyContinue
    }
    if ($ownsMutex) {
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
    if ($supervisor) {
        $supervisor.Dispose()
    }
}

exit $exitCode

