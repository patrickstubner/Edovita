# Edovita – Klick-Prototyp v5.4.1 (Referenz)

**Nicht produktiver Code.** Dieser Ordner ist die eingefrorene Design-Referenz für die echte Edovita-App. Er wird nicht weiterentwickelt und nicht in die App übernommen; die App entsteht neu (React + TypeScript + Rsbuild, siehe künftig `docs/architektur/`).

- **Version:** v5.4.1 (Stand 6./7.11.2026), identisch mit der Live-Fassung
- **Live:** als Cloudflare-Worker-Demo veröffentlicht (URL bewusst nicht im Repo)
- **Technik:** statisches HTML/CSS/Vanilla-JS, keine Laufzeit-Abhängigkeiten ausser `vendor/qrcode-generator.js` (MIT), keine Netzwerkaufrufe, strenge CSP
- **Daten:** nur erfundene Demo-Daten. Es werden keine Gesundheitsdaten gespeichert (localStorage nur Sprache, Darstellung, Ton, Region)
- **Starten:** im Ordner `python3 -m http.server` und `http://localhost:8000/` öffnen (Handy-Breite, z. B. 390×844)

## Inhalt

| Pfad | Zweck |
|---|---|
| `index.html`, `styles.css`, `logo-anim.css`, `theme.js` | Screens, Layout, Dark Mode, Logo-Animation |
| `app.js`, `v1-features.js`, `data/v1-data.js` | Klicklogik, Schutzregeln, V1-Features mit Beispieldaten |
| `i18n.js`, `locales/`, `locales.js` | Übersetzungen (7 Sprachen, `locales.js` aus `tools/build-locales.py` generiert) |
| `tools/` | Werkzeuge für Übersetzungen (Python, nur Standardbibliothek) |
| `audio/` | Erkennungsmelodie und Töne (KI-generiert, ACE-Step v1, Apache-2.0) |
| `screenshots/` | Bildschirmfotos 390×844 |
| `ENTWICKLUNG.md`, `SECURITY.md` | Versionsverlauf und Sicherheitsprüfungen des Prototyps |
| `_headers`, `worker.tpl.mjs`, `build-worker.py` | Auslieferung als Cloudflare Worker (das erzeugte `worker.mjs` ist nicht eingecheckt) |

Nicht eingecheckt: `worker.mjs` (Build-Artefakt, 2,2 MB) und `shots/` (alte Screenshots, 15 MB).

## Variant E (draft, December 2026)

On the branch `proto/variant-e-receive-filters` the prototype shows variant E: receive shares in place instead of an inbox (filter «From <name>», take-over with confirmations), an infinite plan as a tab, a plan-share dropdown («Alle geplanten Tage» by default, today and future only, optional past days with an «Ab» start date, or today / 2–7 days), Progress reached from Today, and the second language only for food names. Details in `ENTWICKLUNG.md` (v5.6-e and v5.6-e-filters) and `SECURITY.md`. On `proto/recipe-filters-v2` the Recipes filter sheet is the v2 panel (icon + badge, tri-state chips, calorie and meal multi-select); see `FILTERS-SPEC.md`. New files also include `filter-core.js` and `data/recipe-facets.js`. The UI stays German.
