# Panorama projector bridge

`embedded_projector.js` and `hideout_keys.js` drive the DMM package. This
document covers `projector.js`, the Panorama bridge for the browser prototype. It is
included after the generated `$.DeadlockDoomProjectorConfig` assignment. The
default build waits for the Activate button or F8 before starting the page.

## Layout contract

The generated layout should declare these stable IDs under the gated host:

- `DeadlockDoomProjectorHTML`: a `CitadelHTMLPanel` for a non-empty HTTPS page URL.
- `DeadlockDoomProjectorPattern`: a hidden native `Panel` or `Label` used by
  the empty-URL native probe.
- `DeadlockDoomProjectorActivate` and `DeadlockDoomProjectorClose`: controls.

The stock target must be the `Watch` branch of the shared hideout label. The
script also accepts a child whose ancestor has both `hideoutLabel` and `watch`
classes. It will not navigate a Play or another shared world label.

The dedicated target finds `DeadlockDoomProjectorSurface` below or above its
layout context. An ancestor with class `doom-projector-surface` also identifies
the host. The panel fills its world surface.

The dedicated surface shows a native `DOOM` button across the full screen.
The button and F8 start the browser navigation and request input focus.
`--preview-on-load` shows the configured HTTPS page on entry and waits for F8
before enabling the browser's mouse and keyboard input. F8 closes a focused
page and returns input to Deadlock. The stock Watch layout uses a compact
control so it fits the existing label.

For the project's web page, add `mode=doom&bridge=1` to the HTTPS URL to
enable Panorama keyboard control. F8 sends `start` after the page reports
readiness. Use the arrows to move and turn, A/D to strafe, Space to fire and
E to use doors or switches. W/S also move forward/backward. Each input changes
the fragment of the original page URL, for example `#dp=2,forward`. The bridge
waits for F8 before sending commands and leaves CEF's native key focus alone.

## Generated configuration

The builder may provide the following object before including the script:

```js
$.DeadlockDoomProjectorConfig = {
  mode: "stock-watch", // or "dedicated-surface"
  pageUrl: "https://example.invalid/doom/index.html?mode=probe&view=screen",
  htmlId: "DeadlockDoomProjectorHTML",
  activationId: "DeadlockDoomProjectorActivate",
  closeId: "DeadlockDoomProjectorClose",
  patternId: "DeadlockDoomProjectorPattern",
  pageParams: {source: "deadlock"}
};
```

`htmlId` is also accepted as `htmlPanelId` or `panelId`. Existing query and
fragment text is preserved; the bridge adds only `projector=deadlock-doom`,
`panel_id`, and caller-supplied `pageParams`. It does not add or overwrite a
web app's `mode=probe|doom` parameter. Non-empty URLs must use HTTPS.

With an empty `pageUrl`, activation shows the declared native Pattern panel.
This measures world-surface visibility and button interaction independently.

## Page handshake and close

On opening the browser panel, the bridge calls `SetFocus()` and dispatches
`SetInputFocus`. The page may set `document.title` to `DOOM_PROJECTOR|READY`
after its host initializes, then request a close with `DOOM_PROJECTOR|EXIT`.
The Panorama close button and the HTML panel's `oncancel` close the page too.
Closing dispatches `DropInputFocus`, hides the panel, and navigates it to
`about:blank` when `clearOnClose` is enabled (the default).

Search the game console for `[DOOM_PROJECTOR]`. `armed` confirms the panel
and controls were found, `opened` confirms activation, `focus_requested`
confirms a focus request was dispatched, and `page_ready` confirms the
projector page's title reached Panorama. `input_capture` records the selected
input path and layout size. `bridge_send` records the input action and its
sequence. The webpage's title can confirm receipt separately through `page_title`.

The public API is `$.DeadlockDoomProjector.activate(cause)`, `.close(reason)`,
`.state()`, and `.diagnostics()`. A test-only `activateEvent` or `closeEvent`
may be supplied, but production layouts should leave both empty.

Run the mock tests from `modules/doom-projector`.

```powershell
node panorama/projector.mock.test.js
node panorama/embedded_projector.mock.test.js
```
