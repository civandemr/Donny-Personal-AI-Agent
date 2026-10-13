# Implemented Core + Mini visual QA

This fixture imports the actual AppShell, StoreProvider, application CSS and native
window layout controller. Only Electron, persistence and data APIs are replaced
with in-memory adapters. It never opens a database, calls AI, or accesses production.
It is not an application entry point and is not included in app packaging.

Build from the repository root:

```sh
node design-studies/core-mini-implementation/build.mjs
python3 -m http.server 8770 --bind 127.0.0.1 --directory design-studies/core-mini-implementation/rendered
```

The PNGs are 1× crops of browser captures of real application components with
synthetic tasks. JPEGs retain the full surrounding browser viewport. They are not
macOS native-window screenshots; the surrounding shadow is supplied by this fixture.
Native dimensions displayed below the frame come from the real layout controller
through its in-memory BrowserWindow adapter.

Verified: 390×92 default; 390×376 panel; all three task rows fit (165px client and
content height); one Chat entry, no New chat quick action; Add task → 390×640 editor
→ cancel → 390×376; Chat → 760×560 → Back → 390×376; Escape → 390×92 with disclosure
focused; Collapsed → 390×48; Collapsed task shortcut → 390×640 → cancel → 390×92.

Native macOS corners/shadow/dragging and live AI streaming require the Dev app.
