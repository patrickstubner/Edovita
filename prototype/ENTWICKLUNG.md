# Edovita – Klick-Prototyp v5
Statischer, mobile-first Klick-Prototyp (HTML/CSS/Vanilla-JS, keine Laufzeit-Abhängigkeiten, keine echten Daten). Einstieg: **`index.html`** (Startbildschirm `#/start`). Für Töne über einen lokalen Server öffnen (z. B. `python3 -m http.server`), per Doppelklick geht alles ausser Audio je nach Browser.

## v5.6-e-filters – Recipe filters v2 (7 Dec 2026, branch `proto/recipe-filters-v2`, draft, not deployed)

**Base:** `main` (this branch). **Refs:** [#129](https://github.com/patrickstubner/Edovita/issues/129). **Spec:** `FILTERS-SPEC.md`. **UI stays German.**

- **Filter icon + badge + compact chips** above the recipe list. The icon opens a nearly full-height bottom sheet with all groups. Selected filters show as small chips (include green, exclude red). Tapping the chip text pauses it (struck through); X removes it. From a sixth chip onwards the bar shows four chips plus «+N».
- **More filters, include or exclude.** Meal is multi-select (lunch and dinner can be on together). Calories are a range behind the checkbox «Kalorien eingrenzen»: «von» and «bis», each with a slider (step 10, bounds 100–800 kcal from the catalog) and a number field kept in sync (since 8 December 2026, owner feedback). Time (up to 15 / 30 min) is a single-choice upper limit. Properties (vegetarian, vegan, high protein, saved) are AND. Ingredient groups are tri-state (neutral / with / without): meat–fish–protein, sides, taste (onions kept). Allergens are exclude-only and strict (`allergensToCheck` counts as present). Cuisine uses four regions.
- **Combinatorics:** OR within a group, AND across groups; excludes always remove. Pure model in `filter-core.js` with 23 Node tests. Facets for the 15 prototype recipes are generated from the 200-recipe app catalog (`tools/build-recipe-facets.py`).
- **Empty result** has its own copy and a «Reset all filters» button. The sheet footer shows the match count («Show N recipes» or «No matches – apply anyway»). Close, Escape and the backdrop discard a draft; Apply commits it.
- **Persistence (default):** only exclusions (allergies and «Ohne …») are stored on the device in `edovita.filters.exclusions.v1`, through `sanitize` + `exclusionsOnly`. Meal, calories, time, includes, cuisine, sender and paused flags stay in the session.
- **Unchanged:** sender filter on Recipes, Plan and Shopping list; no `src/` changes; CSP, no new dependencies, no `innerHTML`, no inline styles.

## v5.6-e – Variant E: receive shares in place (7 Dec 2026, branch `proto/variant-e-receive-filters`, draft PR #125, not deployed)

**Base:** `main` `f4d4522`.

- **No inbox:** Received recipes, plan days and shopping lists appear on Recipes, Plan and the Shopping list. New files: `receive-e.js`, `receive-e.css`.
- **Filter icon + chips** (Recipes: meal, properties, «Mag ich nicht», From …; Plan and Shopping list: From … only). Tapping the chip text pauses any filter type (struck through); X removes it. Chips wrap inline next to the top-aligned filter button.
- **Shared link:** stored on the device right away (survives onboarding) and opens the shared items with only the «From <name>» filter on. The banner has its own copy when that filter is paused, plus a short line «This name has not been verified …».
- **Take-over:** a recipe into the plan (day + meal); a shared plan meal by meal (Overwrite / Keep existing); a shopping list with a quantity question (keep 4 eggs or make it 8). Removal asks «Really remove?».
- **Infinite plan** as its own tab (Today, Recipes, Plan, Profile). Plan share length is a dropdown (closed value centred): «Alle geplanten Tage» (default; today and future days with dishes, empty days skipped), «Nur heute», or 2–7 days. A checkbox «Auch vergangene Tage teilen» (off by default) appears only for «Alle geplanten Tage». When it is on, an optional «Ab» date field (native `input type=date`, max = today) can limit the start; if it is empty, all past days with dishes plus today and the future are shared. Invalid or future values are ignored, with a hint. The cap is 12 days, always filling today and the next days first, then the most recent past days; left-out days are named in one line (e.g. «Mo 1.12.»). A `dates` payload lists unique, sorted ISO dates (not a range). If no day has a dish, Teilen is disabled with a hint.
- **Progress from Today** (card on Today, back to Today, Today tab stays active). **Honest dates:** «today» is the real date, start is 6 Oct (80.5 kg), the weight change is counted from the start, the photo from 3 Nov is labelled «Latest photo».
- **Second language** only for food names (catalog, never machine-translated). The switcher appears only on Recipes, Recipe detail and the Shopping list; the setting is also under Profile → Language. Status, topbar and the plan head stay above the scrolling body with a solid background, so the language flags do not sit over scrolled content.
- Tests: `node --test tests/share-core.test.mjs` (21). Screenshots `screenshots/e-01` to `e-21`.

## v5.5-share – Rezepte und Pläne teilen (28.11.2026, lokal auf Branch `proto/share-recipes-plans`, nicht deployt)

**Basis:** `main` `ae06d69e`.

- **Teilen:** Rezept (Link-Symbol an jeder Rezeptkarte), Tagesplan und Wochenplan (neuer Bildschirm «Essensplan», erreichbar über Rezepte → Essensplan). Dialog: Für wen (nur lokal), eigener Name (optional, wird gemerkt), Portionen bei Rezepten; danach Link und QR, «Link kopieren», «Teilen …».
- **Verlauf (nur lokal):** «Geteilt mit Person A am 28.11.2026», Hinweis «Geändert, seit du es … geteilt hast», Knopf «Aktualisierung teilen» (gleiche Share-ID, Version +1).
- **Empfang:** Link `#/geteilt#import=…` öffnet eine Vorschau «Geteilt mit dir» mit «Von <Name>» und Hinweis «nicht geprüft». Zutaten antippen = schon zu Hause; «Fehlendes auf die Einkaufsliste» öffnet einen Bestätigungsdialog, erst danach wird die Einkaufsliste ergänzt. Kein Planimport.
- **Testen ohne zweites Gerät:** Link kopieren und in einem privaten Fenster öffnen. Die Dateien liegen unter `share-core.js` (Logik, Tests: `node --test tests/share-core.test.mjs`), `share-ui.js`, `share.css`, `data/share-data.js` (erfundene Zutatenmengen für 15 Rezepte).
- Einkaufsliste: Verlauf/Absender kommt später (Entscheidung Q4).

## Neu in v5 (6. November 2026)
- **Mehrsprachig: DE (Quelle), EN (Fallback), FR, IT, ES, JA.** Struktur `locales/<code>/{meta,ui,legal,recipes,store}.json` + `locales/languages.json` (aktive und geplante Sprachen). Übersetzungen sind Entwürfe (`reviewed=false`), `legalApproved=true` ist simuliert (`legalNote`).
  - **Wo ändern:** Startbildschirm (mit Erkennung der Gerätesprache), Sprach-Chip oben im Onboarding, Profil → Sprache und Ton → Sprache.
  - **Wann:** jederzeit, sofort, ohne Neustart; Ziele, Mahlzeiten, Bewertungen, Einkaufsliste bleiben erhalten. Zahlen/Datum folgen der Sprache (de-CH, en-GB, fr-CH, it-CH, es-ES, ja-JP).
  - **Nicht freigegeben (ausgegraut):** PT, HI, KO, BN (geplant), TR (nur ohne Backup, Registrierung offen), ID (gesperrt, Registrierungspflicht).
  - Werkzeuge: `tools/extract-i18n.py` (HTML → Schlüssel, einmalig), `tools/build-locales.py` (prüft fehlende Schlüssel, Platzhalter, Klammern, HTML; erzeugt JSON und `locales.js`). Quelltexte in `tools/i18n-src/`.
- **Töne:** Erkennungsmelodie H1/H5/H4 (KI-generiert, ACE-Step) und Stings Aufbruch/Erfolg/Zusammen; Ton-Schalter auf Start, Heute und Profil → Töne. Melodie läuft mit der Start-Animation, Erfolg bei Belohnungen, Zusammen beim Partner-Verbinden.
- **Animationen:** Logo-Animation zusätzlich als Endlosschleife (Profil → Darstellung).
- **Erfassen:** Text- und Sprach-Eingabe (Simulation) mit Portion klein/mittel/gross; Foto-Erkennung als «Später».
- **Rezepte:** Filter getrennt nach Mahlzeit (eine) und Eigenschaften (mehrere), Sterne, Merkliste, Vorschläge nach Bewertung mit Abwechslung (auch Thai, Vietnamesisch, Japanisch …).
- **Einkaufsliste:** drei klare Zustände: offen, im Korb (antippen), schon zu Hause («Hab ich»); Aktionen der Läden als «Nach V1».
- **Partnermodus:** Sam sieht Rezepte, Liste, Restkalorien, Mahlzeiten; Gewicht standardmässig privat; Verbinden per QR, 6-stelligem Code oder WhatsApp-Link; Trennen jederzeit.
- **Datenschutz:** lokal, Backup standardmässig aus, Einschalten nur mit ausdrücklicher Einwilligung (EU, verschlüsselt); Export/Löschen; Rechtliches mit Gesundheitshinweis und Credits.
- Screenshots v5 (390×844): `screenshots/01-start-sprachwahl-de.png`, `02-sprache-einstellungen-fr.png`, `03-heute-ja.png`, `04-rezepte-en.png`, `05-toene-de.png`.

---

# Stand v4
Statischer, mobile-first Klick-Prototyp (HTML/CSS/Vanilla-JS, keine Laufzeit-Abhängigkeiten, keine echten Daten). Einstieg: **`index.html`** (per Doppelklick im Browser öffnen, am besten Handy-Breite; Navigation per `#/screen`).

## Neu in v4 (5. November 2026)
- **Finales Logo** aus `edovita-docs/logos/final/` (Kopien in `assets/`): App-Kopfzeile, Splash, Profil-Fusszeile, Favicon. Gruppen-IDs `#symbol #fork #leaf #midrib #veins #heart #pulse #wordmark` bleiben im Splash-SVG erhalten.
- **Dunkelmodus:** Wahl «System / Hell / Dunkel» im Profil (Abschnitt Darstellung) und Schnellschalter (Mond/Sonne) oben auf «Heute». Standard = Geräteeinstellung (`prefers-color-scheme`). Grund reines Schwarz, Karten leicht angehoben. Symbol bleibt unverändert (weisses Blatt, rotes Herz, weisser Puls, grüner Verlauf), der Schriftzug «Edovita» wird weiss. Diagramme, Banner, Toast, Benachrichtigung sind angepasst. Einzige gespeicherte Einstellung: `localStorage["edovita.theme"]` (`light`/`dark`, fehlt = System). Dunkle Logo-Varianten: `edovita-docs/logos/final/edovita_logo_dark.svg/.png` (schwarzer Grund) und `edovita_logo_dark_transparent.svg/.png`.
- **Start-Animation (Splash):** Das Logo setzt sich Stück für Stück zusammen (Kachel, Gabel, Blatt, Adern, Herz, Puls, Schriftzug), danach schlägt das Herz zweimal im Lub-Dub-Rhythmus, ein EKG-Strahl läuft durch die Pulslinie. Tippen, Enter, Esc oder Leertaste überspringen. Wiederholbar über Profil → «Start-Animation ansehen». Mit `prefers-reduced-motion` erscheint das fertige Logo ohne Bewegung.
  Die Animation ist dieselbe wie in der Standalone-Datei (`edovita-docs/logos/animation/`, dort als Endlosschleife mit Zerfall). Die Keyframes entstehen aus `build_animation.py` und liegen hier als `logo-anim.css`.
- **Native Capacitor-Variante:** Das Native Launch Screen (iOS Storyboard / Android Splash) zeigt nur die einfarbige Fläche (hell `#FFFFFF`, dunkel `#000000`, passend zum Splash). Die WebView startet dieselbe Animation (`@capacitor/splash-screen` mit `launchAutoHide: false`, `SplashScreen.hide()` sobald das erste Bild der Animation steht, sonst blitzt die Fläche). Mindestdauer ca. 2.8 s (Zusammenbau), danach sofort ausblenden, sobald die App bereit ist. Die Animation wird also wiederverwendet, nicht neu gebaut.
- **Belohnungs-Animation (Lottie-artig):** Herz mit Puls, Fortschrittsring und Konfetti aus Blättern/Punkten, ausgelöst bei Mahlzeit gespeichert, Wasserziel erreicht und Training geschafft (Demo: Profil → «Belohnungs-Animation ansehen»). Umsetzung als Vektor-Keyframes (SVG/CSS) ohne Bibliothek. In der nativen App kann sie durch eine echte Lottie-Datei ersetzt werden (nur gebündelte, geprüfte JSON-Dateien, siehe SECURITY.md).
- **SVG-Loader:** schlagendes Herz mit EKG-Strahl (Klasse `.loader`), im Rhythmus der Logo-Animation; ersetzt den runden Spinner bei der KI-Analyse.

## Ziel-abhängige Eingaben und Texte (Fehlerbehebung 5. November 2026)
- **Gewichtseingabe:** bei «Zunehmen» und «Gewicht halten» ab 25 kg, bei «Abnehmen» ab 40 kg (zusätzlich ist Abnehmen bei BMI unter 18.5 gesperrt).
- **Hinweise je Ziel (Abnehmen / Halten / Zunehmen):** Bei Zunehmen und niedrigem BMI erscheint ein unterstützender Hinweis (Hausarzt, Ernährungsberatung, ärztlich begleiteter Aufbau), nie «Abnehmen»-Wortlaut. Kalorienziel bei Zunehmen = Bedarf plus leichter Überschuss; Heute, Wochenrückblick, Gewichtsverlauf (Demodaten steigend) und Rezept-Texte passen sich dem Ziel an.
- **Für die echte App:** Dieselben Regeln gehören in die V1-Spezifikation (Untergrenzen je Ziel, Texte je Ziel, medizinische Prüfung der Grenzen und Formulierungen).

## Offline-first (nur für die Produkt-App, V1-Pflicht)
Im Prototyp gibt es bewusst **kein** Service Worker, kein Manifest und keine Offline-Funktion. **Für V1 ist Offline-first eine Pflichtanforderung:** App-Shell, Rezeptdaten, Sounds und Animationen werden nach dem ersten Start vorab geladen (Precache, versioniert); nur Backup und Partner-Sync brauchen Netz, Änderungen werden bei fehlendem Netz in eine Warteschlange gelegt und später synchronisiert (siehe `architektur-hosting.md`, Local-first). In der Capacitor-App liegen die Dateien ohnehin im Bundle; ein Service Worker ist nur für die Web-Version nötig. Sicherheitsvorgaben dafür stehen in `SECURITY.md` (Abschnitt «Vorgaben für V1»).

## Bestehende Funktionen (unverändert)
- Onboarding: `onboarding` (Ziel) → `onboarding2` (Körperdaten) → `onboarding3` (Zielgewicht und Tempo) → `onboarding4` (Allergien und Vorlieben) → `heute`.
- Screens: heute (inkl. Wasser, Plananpassung), details, erfassen (Foto, Barcode, Favoriten), rezepte, einkauf, restaurant, woche, kraft, fortschritt (Gewicht + BMI-Bänder, Körperfett), koerper, profil, daten, ziel, vorlieben, erinnerungen, hilfe, partner, arzt.
- Schutzmechanismen: kein Abnehmen-Ziel bei BMI unter 18.5, kein Zielgewicht unter BMI 18.5, Tempo-Obergrenze 1 kg/Woche, Mindest-Tagesziel 1'500 kcal (Männer) / 1'200 kcal (Frauen), Hinweis mit Hilfsangeboten (Screen `hilfe`).
- Sprache: Deutsch mit Schweizer Schreibweise (ss statt ß). Schrift: System-Schrift, Fliesstext 17 px.

## Dateien
`index.html` (Einstieg) · `styles.css` · `logo-anim.css` · `app.js` · `theme.js` (läuft synchron im `<head>`, verhindert Aufblitzen) · `assets/` (Logos) · `shots/` (Screenshots) · `SECURITY.md` · `worker.tpl.mjs` + `build-worker.py` (erzeugt `worker.mjs` für Cloudflare; deployt auf die Live-Demo (Stand v5.4)).

## Screenshots (`shots/`)
- `v4-uebersicht-hell.png`, `v4-uebersicht-dunkel.png` (Überblick)
- `v4-splash-hell-ablauf.png`, `v4-splash-dunkel-ablauf.png` (Splash in 5 Phasen) und Einzelbilder `v4-splash-<hell|dunkel>-<phase>.png`
- `v4-<hell|dunkel>-<onboarding|heute|rezepte|fortschritt|koerper|loader|erfassen-ergebnis|profil-darstellung|belohnung>.png`
- `v4-system-dunkel-heute.png` (Gerät dunkel, keine Wahl gespeichert → App dunkel)
- ältere Screenshots (ohne Logo, nur hell): `00-…` bis `14-…`

## Logo-Animation (Standalone)
`edovita-docs/logos/animation/`: `edovita_logo_animation.html` (Endlosschleife, `?theme=dark|light`, `?bare=1` ohne Schaltflächen), Vorschauen `edovita_logo_animation_<light|dark>.mp4/.gif` und `…_filmstrip.png`, Generator `build_animation.py`.

## Deployment / Prüfung
`python3 build-worker.py` erzeugt `worker.mjs` (alle Dateien eingebettet, PNGs ausgenommen). Sicherheit: siehe `SECURITY.md`.

## v5.1 (6.11.2026, lokal, nicht deployt)
- Portugiesisch (pt, Basis pt-BR) als 7. Sprache, gesperrt «In Prüfung» wie FR/IT/ES/JA; nur DE/EN wählbar.
- «Erzähl uns von dir» / Körperdaten: Grösse/Gewicht mit Minus/Plus (halten beschleunigt), Wert antippbar, Slider grob; Geburtsdatum statt Alter (Tag/Monat/Jahr je Sprache, Alter berechnet, Plausibilitätsprüfung).
- Grössere Tap-Flächen für Schalter, Sterne, Radios, Chips; Statuszeilen der Schalter jetzt übersetzt.
- Screenshots: `screenshots/07-erzaehl-mir-mehr.png`, `08-vorschau-pt-br-nur-testfreigabe.png`.


## v5.3 (6.11.2026, deployt auf die Live-Demo)
Entscheid Ideen-Scout (6.11.): zehn V1-Features im Klick-Prototyp. Backup: lokale Sicherung v52.

1. **Resteverwertung** (`#/reste`) – Zutaten + Mengen → lokale Rezeptvorschläge (kein Foto/KI).
2. **Saisonkalender** (`#/saison`) – Regionen CH/DE/AT/IT/ES/FR/PT/BR/JP, Beispieldaten Gemüse/Obst.
3. **Ein-Tipp-Mahlzeiten** (`#/eintipp`) – wie gestern, Favoriten, Vorlagen.
4. **Portionen mit der Hand** (`#/portionen`) – Handfläche/Faust/Daumen usw.
5. **Barcode-/Lebensmittel-DB** (`#/bardb`) – gebündelte Beispieldaten; optional `BarcodeDetector`; Lizenzhinweis (keine OFF-Daten).
6. **Essensfenster** (`#/fenster` + Profil) – optional, **standardmässig aus**.
7. **Sport/Aktivität** (`#/aktivitaet`) – Padel, Pingpong, Tennis, Volleyball, Beachvolleyball, Kraft, Gehen, «nur rumgelegen» … MET-basiert, Protein-Hinweis bei Kraft.
8. **QR-Einkaufsliste** (`#/qrshop`) – Liste im URL-Fragment, gebündeltes MIT `qrcode-generator`, strikte Import-Validierung.
9. **Reisemodus** (`#/reise`) – vereinfachte Erfassung, Restaurant, Saison-/Regionswechsel.
10. **Hausmarken** (`#/marken`) – Migros, Coop, Lidl, Denner, Aldi, Spar (beschreibend, keine Logos).

**Nicht V1:** Abend-Check-in; Arzt-Export nur «bald»-Platzhalter; Foto-KI später.
**i18n:** 1020 UI-Schlüssel, 7 Sprachen 100 %, Sprachwahl weiter nur DE/EN.
**Tests:** Headless-Klicktest `v53.js` (nicht im Repo) – 0 Konsolenfehler, keine Roh-Schlüssel.
**Screenshots:** `screenshots/10-reste.png` … `19-hausmarken.png`.
**Deploy:** ja (später am 6.11.2026 nach Freigabe; aktuelle Live-Version siehe v5.4).

## v5.2 (6.11.2026, deployt auf die Live-Demo)
- Zielgewicht/Tempo: Optionen Nachhaltig / Eigenes Tempo / **Eigenes Kalorienziel** (Minus/Plus 50 kcal, Presets, Tempo + Zieldatum berechnet); Leitplanken: ärztliche Begleitung unter 1'200/1'500 kcal bzw. Grundumsatz (mit Bestätigung), harte Untergrenze 800 kcal.
- Zielgewicht und Tempo mit Minus/Plus; Primärgrün #0B7F6B; Rahmen ≥3:1; Fokus auf Titel beim Screenwechsel; Vorlieben «Später festlegen».
- Screenshot: `screenshots/09-kalorienziel.png`.

## v5.4 (6.11.2026, deployt auf die Live-Demo)
- Hauptaktions-Buttons immer fix unten (`.actions`); Inhalt in `.screen-body` scrollbar.
- Safe-Area, Tabbar-Abstand, visualViewport-Höhe für Tastatur.
- Status: «Prototyp v5.4». Screenshot: `screenshots/20-fixe-buttons.png`.
- Backup: lokale Sicherung v53.
- Tests: Headless-Klicktest `v54.js` (nicht im Repo) live — 0 Konsolenfehler, fixe Buttons kurz/lang/Desktop OK.
- Deploy: Freigabe des Projektinhabers, bestehender Worker aktualisiert, keine neuen Ressourcen/Bindings.

