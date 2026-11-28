# Windows-Wechselstarter

Diese Dateien stammen aus einer bestehenden Windows-Installation und starten entweder das installierte Original oder den lokalen Fork. Sie sind kein Installer: Das Klonen dieses Repositories erstellt weder die Laufzeitumgebung noch das unten beschriebene Verzeichnislayout.

## Bestehendes Layout

Die Skripte erwarten das folgende gemeinsame Installationsverzeichnis. In der geprüften Installation enthielt `node` Node.js **26.13.1** und `desktop` Electron **44.9.3**. Beide Verzeichnisse müssen jeweils die vollständige zugehörige Laufzeit enthalten; die ausführbaren Dateien allein reichen nicht aus.

```text
Installationsverzeichnis/
├── LearnHarness-Wechsel.ps1
├── desktop-runner.cjs
├── LearnHarness-Wechselstarter.cs
├── LearnHarness-Wechselstarter.exe   # separat aus der Quelle erstellt
├── LearnHarness starten.cmd
├── app-0.7.4-pr761/                 # gebaute Fork-Anwendung mit node_modules und .next
├── node/                            # unter anderem node.exe
├── desktop/                         # unter anderem electron.exe
└── state/                           # lokaler Zustand, Profile und Protokolle
```

Die Anwendung benötigt insbesondere `.next\BUILD_ID` und `node_modules\next\dist\bin\next` im Fork-Verzeichnis. Das Original wird unter `%LOCALAPPDATA%\Programs\learnharness\LearnHarness.exe` erwartet. Der gemeinsame Lernstand muss bereits unter `%APPDATA%\LearnHarness\data` vorhanden sein.

## Starter erstellen und verwenden

Mit dem Windows-C#-Compiler von .NET Framework lässt sich im Installationsverzeichnis der grafische Starter erstellen:

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /out:LearnHarness-Wechselstarter.exe .\LearnHarness-Wechselstarter.cs
```

`LearnHarness-Wechselstarter.exe` öffnet die Auswahl **Original** oder **Fork**. Alternativ bietet `LearnHarness starten.cmd` dieselbe Auswahl in der Konsole. Beide rufen `LearnHarness-Wechsel.ps1` mit dem gewählten Modus auf.

Original und Fork werden abwechselnd verwendet und greifen auf denselben Lernstand zu. Vor einem Wechsel muss die laufende Instanz vollständig geschlossen sein. Der Fork startet seinen lokalen Server unter `http://localhost:3001`; ein bereits belegter Port verhindert den Start. Der Fork verwendet eigene Authentifizierungs-, Synchronisierungs-, Geräte- und Electron-Profildaten unter `state`; dort liegen auch seine Startstatusdatei und Protokolle. Beim Schließen des Fork-Fensters beendet der Supervisor den Server.

Die Laufzeiten, gebaute Anwendung, ausführbare Starterdatei, Lern- und Profildaten sowie Protokolle und Zugangsdaten sind nicht Bestandteil dieser Quellen.
