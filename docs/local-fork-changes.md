# Lokale Windows- und Antigravity-Anpassungen

Dieser Fork sichert den am 28. November 2026 installierten LearnHarness-Quellstand. Er basiert auf [JoaoLuz-pixel/learnharness v0.7.4](https://github.com/JoaoLuz-pixel/learnharness/tree/v0.7.4), Commit `e7ff76282e219808aa77452dd1433668a41cd618`. Das ursprüngliche Projekt stammt von [Amos Blomqvist und seinen Mitwirkenden](https://github.com/amosblomqvist/learnharness). Die AGPL-3.0-only-Lizenz bleibt erhalten.

## Branches und Vergleich

- `baseline/joao-v0.7.4`: unveränderte Ausgangsbasis.
- `custom/windows-antigravity`: installierter angepasster Quellstand und zusätzliche Dokumentation; Standardbranch dieses Forks.
- `main`: beim Forken übernommener Joao-Stand; kein automatischer Abgleich mit unseren Änderungen.

[Alle Änderungen gegenüber der Ausgangsbasis](https://github.com/LukasMRiedl/learnharness/compare/baseline/joao-v0.7.4...custom/windows-antigravity) · [Commit-Verlauf](https://github.com/LukasMRiedl/learnharness/commits/custom/windows-antigravity)

## Getrennte Änderungen

| Commit | Inhalt und Herkunft |
| --- | --- |
| `b023a021` | Port der opt-in Antigravity-ACP-Anbindung aus [PR #761 von Ignacio Ledesma](https://github.com/amosblomqvist/learnharness/pull/761), PR-Head `40278d7c6f709beac6ede83f5f545de93181e2b4`. Enthält die Anpassungen an Joao v0.7.4, unter anderem TypeBox-Importe, Einstellungen, Tracing und Build-Abhängigkeiten. |
| `2e723efc` | Vorhandene lokale ACP-Kennung: `clientInfo.name = "zed"`, Version `1.30.2`, konsistent für Initialisierung, Anmeldung und Runtime-Probe. Das ist eine festgeschriebene lokale Anpassung, keine automatische Erkennung einer Zed-Installation. |
| `a1914477` | Bereits vorhandene Windows-Testanpassungen: Fake-ACP über Node starten und Arbeitsverzeichnis für seine Kindprozesse setzen. |
| `e50ac869` | Windows-Anmeldestatus: zusätzlich zum Dateiprofil den Credential-Manager-Eintrag `gemini:antigravity` auf Vorhandensein prüfen; gemeinsame Verwendung für Status und Provider-Zulassung. Es werden nur Metadaten gelesen. Die Präsenzprüfung bestätigt weder Kontoidentität noch die Gültigkeit eines Modellaufrufs. |
| `b5efebaf` | Vier unverändert übernommene Windows-Starterquellen samt Beschreibung des bestehenden Installationslayouts. |

Die Änderungen wurden nachträglich aus dem installierten Quellstand rekonstruiert. Diese Commit-Reihenfolge trennt die Übertragungsschritte; sie behauptet keine ursprüngliche Entwicklungshistorie. Vor den Dokumentationsergänzungen stimmen alle 71 fachlich geänderten App-Dateien im Windows-Arbeitsverzeichnis per SHA-256 mit der installierten Anwendung überein. Die vier Starterquellen sind ebenfalls bytegleich. Git normalisiert bei diesen Textdateien gegebenenfalls CRLF zu LF; auch die gespeicherten Git-Inhalte wurden unter Berücksichtigung dieser Zeilenenden geprüft. Erzeugte Build-Dateien gehören nicht zu diesem Vergleich.

Die aktuelle Anleitung unter [Antigravity](antigravity.md) beschreibt die feste Kennung und die Windows-Anmeldung. Die ADRs dokumentieren die ursprünglichen Entscheidungen des übernommenen PRs; ihre Aussagen zur damaligen Kennung sind durch die oben aufgeführte lokale Anpassung überholt.

## Windows-Desktop

Siehe [Windows-Wechselstarter](../tools/windows-launcher/README.md) für Verzeichnislayout, Node/Electron-Versionen, Kompilierung und gemeinsamen Lernstand. Die Quellen sind kein neuer Installer. Laufzeiten, fertige EXE, Lernstand, Profile, Zugangsdaten, Backups und lokale Protokolle sind nicht veröffentlicht.

Dieses Repository veröffentlicht zunächst nur Quellcode. Es gibt keinen eigenen Binärrelease. Die geerbte Electron-Paketkonfiguration verweist weiterhin auf Joao als Updatequelle und verwendet die bisherige App-ID. Vor einem eigenen Installer oder Updatekanal muss diese Konfiguration gesondert geprüft werden; sie wurde für die Sicherung der bestehenden Anpassungen nicht verändert.

## Später auf das Original übertragen

Die lokale Arbeitskopie verwendet `origin` für diesen Fork, `joao` für JoaoLuz-pixel/learnharness und `upstream` für amosblomqvist/learnharness. Bei einem neuen Clone sind die beiden zusätzlichen Remotes lokal einzurichten:

```sh
git remote add joao https://github.com/JoaoLuz-pixel/learnharness.git
git remote add upstream https://github.com/amosblomqvist/learnharness.git
```

Für die spätere Portierung auf den dann aktuellen Originalstand:

```sh
git fetch upstream
git switch -c port/original-antigravity upstream/main
git cherry-pick b023a021
git cherry-pick 2e723efc
git cherry-pick a1914477
git cherry-pick e50ac869
# Optional: das bisherige Windows-Installationslayout mit übernehmen.
git cherry-pick b5efebaf
```

Vor jedem Schritt prüfen, ob die jeweilige Funktion inzwischen im Original vorhanden ist. Konflikte müssen gegen dessen aktuelle Schnittstellen aufgelöst und getestet werden. Der erste Port-Commit enthält Anpassungen an Joao v0.7.4 und ist daher nicht als konfliktfrei auf beliebige Originalversionen übertragbar ausgewiesen. Anschließend mit einer Kopie des Lernstands testen, einschließlich gespeicherter Bildantworten, bevor die installierte Anwendung umgestellt wird.

## Prüfung dieser Veröffentlichung

Geprüft am 28. November 2026 unter Windows x64 mit Node.js 26.13.1 in einer separaten Arbeitskopie und mit getrennten Daten-/Authentifizierungspfaden:

- `npm ci`: erfolgreich, einschließlich der festgeschriebenen neuen ACP-Abhängigkeiten. Der Electron-Binärdownload wurde für diese reine Quellcode-/Serverprüfung mit `ELECTRON_SKIP_BINARY_DOWNLOAD=1` ausgelassen.
- `npm run plugins:setup`: alle fünf Plug-in-Pakete erfolgreich vorbereitet.
- `npm run typecheck`: erfolgreich nach abgeschlossenem Plug-in-Setup.
- `npm run build`: erfolgreich, einschließlich Core-Plug-ins, Authoring-Paket, Next.js-Kompilierung, TypeScript-Prüfung und Routengenerierung.
- Windows-Starter: PowerShell-Parser und `node --check` erfolgreich; C#-Quelle mit dem vorhandenen .NET-Framework-Compiler erfolgreich als temporäre Windows-EXE kompiliert, ohne sie zu starten.

Die fokussierte Testsuite umfasst alle `antigravity*.test.ts`/`.tsx` sowie `empty-response-guard.test.ts`, `provider-tracing.test.ts` und `settings-body.test.ts`. Ausgeführt mit `NODE_ENV=test`, `node --import tsx --test --test-reporter=tap --test-timeout=45000 --test-concurrency=3 --test-force-exit`, derselben Node-Version und denselben festgeschriebenen Abhängigkeiten für alle Vergleichsstände:

| Stand | Bestanden | Fehlgeschlagen |
| --- | ---: | ---: |
| Ursprünglicher Port `b023a021` | 100 | 59 |
| Vor Keyring-Korrektur `a1914477` | 108 | 51 |
| Veröffentlichter Anwendungscode | 108 | 51 |

Die 51 fehlgeschlagenen Testnamen sind vor und nach der Keyring-Korrektur identisch. Es gibt in diesem Vergleich keine neu fehlgeschlagenen Tests. Acht zuvor fehlgeschlagene ACP-Client-Tests bestehen durch die bereits vorhandenen Windows-Fixture-Anpassungen. Alle zehn ACP-Client-Tests bestehen im Endstand. Die verbleibenden Fehler betreffen unter anderem Windows-Fixtures mit `spawn EFTYPE`; dies ist ausdrücklich kein vollständig grüner Testlauf und kein Ergebnis der gesamten Repository-Testsuite.

Die Installation des unveränderten `ui-showcase`-Plug-ins meldete drei npm-Audit-Funde mit Schweregrad „high“. Abhängigkeiten wurden für diese Quellstandsicherung nicht aktualisiert. Sandbox-bedingte Installationsfehler wurden durch Wiederholung derselben Installation außerhalb der Sandbox behoben; der anfängliche Typecheck vor vollständigem Plug-in-Setup zählt nicht als abgeschlossene Validierung.

Es wurden keine echten Modellanfragen durchgeführt. Kontoidentität, erfolgreiche Inferenz, Tokenablauf und Logout sind durch diese Veröffentlichung nicht neu geprüft. Die produktive Installation und der echte Lernstand wurden nicht verändert.
