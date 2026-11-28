# Full mobile reaction experience

Implementation design for coding agents. Do not treat this as a suggestion list. The decisions below are locked.

Branch to implement on: `mobile-create-reaction` (pull request [#510](https://github.com/animyrch/pure-reactions/pull/510), base `prod`). Do not start from `prod`. That branch already lets a signed-in phone open `/backend` and record. Starting from `prod` brings back the login redirect.

Repo: `animyrch/pure-reactions`.

## Outcome

A creator on a phone can do the whole job that already works on a computer:

1. Paste a YouTube or TikTok URL on `/react` and continue.
2. On `/backend`, start the reaction, start and pause the original, duck or release audio, scrub, change speed, finish.
3. Land on `/edit-reaction/:slug` and edit general settings (source, remix, timing, audio, layout, publish).
4. Open fine-tune and add, edit, and delete cues on every track the desktop editor shows.

Desktop mouse behavior stays. This is not a second editor.

## Screens

These are the phone layouts the packages produce. They use the app's colors (recorder stays slate and blue; the editor stays `#0f1115` / `#5cb2ff`). They are not a new visual language. Source for the mockups: [mobile-screens/mockups.html](mobile-screens/mockups.html).

![All five phone screens](mobile-screens/board.png)

### Recorder — package 5

![Recorder on a phone](mobile-screens/01-recorder.png)

While a take is running. Descriptions and keyboard chips are gone. Focus React is the active control and the original player is muted. The scrubber and volume slider are tall enough to grab. The note no longer says fine-tune needs a computer.

### Theater — package 5

![Theater layout](mobile-screens/02-theater.png)

What fullscreen becomes when the phone rejects the Fullscreen API. The 16:9 player sits at the top, the scrubber and the same actions pin to the bottom, and Exit theater returns the page. Focus React still shows as on.

### Editor, settings — package 2

![Editor settings](mobile-screens/03-editor-settings.png)

Settings is the selected side of the switch. The player is 16:9, not half the screen. General sections stack under it and the page scrolls. View live leaves the editor.

### Fine-tune — package 3

![Fine-tune timeline](mobile-screens/04-fine-tune.png)

Fine-tune is the selected side. Track names sit above the rails, not in a side column. The playhead is a line through every track. Zoom in, Zoom out, and Reset replace drag-to-zoom. Markers are big enough to tap. The bar under the tracks pans once you are zoomed in.

### Cue sheet — package 4

![Cue bottom sheet](mobile-screens/05-cue-sheet.png)

A tap on Original video opens this sheet. The time you tapped is filled in. Play and Pause are full-width. Close writes nothing. The timeline stays visible above the sheet.

## Already done on `mobile-create-reaction`

Do not redo or revert this.

- `/backend` no longer calls `handlePrivateRoute()` when `window.innerWidth < 640`. Signed-in phones stay on the recorder. Logged-out visitors still go to login.
- YouTube `playerVars.playsinline` is `1`.
- `startOriginalVideo()` calls `unMute()` inside the Start Video tap.
- Volume and speed sliders use a 2.25rem hit area (`.backend-touch-range`).
- Action buttons use two columns from 340px (`min-[340px]:grid-cols-2`).
- If the Fullscreen API is missing or rejects, a toast says the controls under the player still work.
- A note above the action grid says fine-tune stays on a computer. **Delete that sentence in package 1.** After this design, it is false.
- `isHandheldDevice()` in `src/lib/helpers/system.js` is the only device check to use. It is true when `(hover: none) and (pointer: coarse)` matches, or when `innerWidth` is between 1 and 639. Matching CSS: `(hover: none) and (pointer: coarse), (max-width: 639px)`.
- Fine-tune is currently blocked in three places. Package 1 removes all three:
  - `src/routes/edit-reaction/[slug]/+page.svelte`: `.fine-tune-desktop-only` / `.fine-tune-handheld-note`, `fineTuneBlocked`, the `matchMedia` listener, and the reactive `actions.toggleFineTuneMode()` that forces fine-tune off.
  - `src/lib/composables/useTwinPlayers.ts`: `toggleFineTuneMode` returns early and toasts when `isHandheldDevice()` is true.
- Tests that skip or expect the block:
  - `tests/e2e/edit-reaction/remix-finetune.spec.js` skips mobile except `keeps general editing and blocks fine-tune on a phone`.
  - `tests/e2e/reaction/remix-mode.spec.js` returns early on mobile before clicking Enable fine-tune.

## Out of scope

- Sync-engine changes (`twinPlayersSyncTick.ts`, mobile audio arbitration during **playback**). Recording still writes the same cue documents desktop writes.
- Login, ownership, remix rules, TikTok mute-or-full volume model.
- A native app, camera capture inside the site, or a new route.
- Restyling general settings accordions. They already stack and are usable. Only the editor chrome around them changes.
- Replacing drag-to-zoom for mouse users.

## Locked interaction rules

| Action | Mouse (keep) | Handheld (new) |
|---|---|---|
| Zoom into a span | Press-drag across a track. `startZoomSelection` in `InteractiveSynchronizer.svelte`. | Do not start a zoom drag. Tap the track to drop a cue at that time. |
| Zoom controls | Hint text "Drag across a track to zoom in". Reset zoom button when zoomed. | Hint text "Tap a track to add a cue". Buttons: Zoom in, Zoom out, Reset zoom. |
| Pan a zoomed timeline | Existing scroll thumb, mouse and touch. | Same thumb, but the initial grab must use the touch point (bug below). |
| Add a cue | Click empty track (`handleTimelineClick`). | Same click, after a touch that was not a scroll. |
| Edit a cue | Click marker. | Same, with a 44px hit target. Hover-to-grow must not be required to see or hit it. |
| Scrub playhead | Drag the top strip (`startPlayheadDrag`, already listens to touch). | Same, strip at least 44px tall, aligned to the rail not the label column. |
| Cue form | Inline in the timeline header. | One bottom sheet. Same inputs, ids, and confirm handlers. |
| Fine-tune layout | Player stage `50dvh` (`.edit-finetune-stage`), timeline full width under it. | Do not use `50dvh`. Player keeps `aspect-video`. Page scrolls. Timeline is full width under the player. |
| Focus React while recording | Writes original volume 20 and reaction volume 100. YouTube `setVolume` is audible. | Write the same cue pair. Also `mute()` the live player while Focus React is on, `unMute()` plus `setVolume(soundLevel)` when it turns off. iOS ignores `setVolume`. |
| Fullscreen while recording | Fullscreen API on the player host. | If the API works, use it. If it rejects, enter theater layout (defined below) instead of only a toast. |

Handheld is `isHandheldDevice()` at runtime. Also style with the CSS media query above so the first paint is right. Do not add a second breakpoint.

## Package 1 — Remove the fine-tune gate

Nothing else in this package. Layout and touch come next, but the button must work before those land so the other packages can be tested.

### Delete

In `src/routes/edit-reaction/[slug]/+page.svelte`:

- Import of `isHandheldDevice` if nothing else in the file needs it.
- `fineTuneBlocked`, `onMount` sync listener, and `$: if (fineTuneBlocked && $state.isFineTuneModeOn)`.
- Wrappers `div.fine-tune-desktop-only` around the tip and the Enable fine-tune button. Render both directly, as they were on `prod`.
- The paragraph `.fine-tune-handheld-note`.
- The `@media (hover: none) and (pointer: coarse), (max-width: 639px)` rules that hide `.fine-tune-desktop-only`.

In `src/lib/composables/useTwinPlayers.ts`:

- Remove the `isHandheldDevice` import, `showToast`, and `TOASTS` imports if this was their only use.
- `toggleFineTuneMode` goes back to flipping `isFineTuneModeOn` with no device check.

In `src/routes/backend/+page.svelte`, replace the handheld note with:

> Pause the video when you want to talk. On a phone, Focus React mutes the original while you record. The saved cue still ducks it to 20% for viewers.

That copy is only true after package 5. Until package 5 lands, use:

> Pause the video when you want to talk. Volume changes are saved, but this phone may keep the original loud while you record.

Do not say fine-tune requires a computer.

### Tests

- Delete `keeps general editing and blocks fine-tune on a phone` or rewrite it: on the mobile project, Enable fine-tune mode is visible, clicking it shows the timeline (`Original video timeline` or `Live reaction timeline`), and View Live Page is still there.
- Remove the `beforeEach` skip in `tests/e2e/edit-reaction/remix-finetune.spec.js` that skips mobile unless the title includes `blocks fine-tune`.
- In `tests/e2e/reaction/remix-mode.spec.js`, remove the mobile early return. The existing fine-tune click must run. Leave the `project.name !== 'mobile'` guard around the mouse-move hover check. That hover check stays desktop-only.

### Done when

On an iPhone-sized viewport, Enable fine-tune mode is visible, turns the timeline on, and Disable fine-tune mode turns it off. No toast about needing a computer. Desktop tests in `remix-finetune.spec.js` still pass without changes to drag behavior.

## Package 2 — Editor shell on a phone

File: `src/routes/edit-reaction/[slug]/+page.svelte`.

### Header

Current header is one wrapping row: title, tip, fine-tune button, View Live Page.

On handheld, stack it:

```
Edit Reaction                         View live
[ Settings ] [ Fine-tune ]
```

- "Settings" means fine-tune off (general panels). "Fine-tune" means fine-tune on. One control, `aria-pressed` on the active side. Both call the existing `actions.toggleFineTuneMode` only when switching. Do not add a second store.
- The desktop button label stays "Enable fine-tune mode" / "Disable fine-tune mode" outside the handheld media query, so current desktop tests that click that name keep working.
- On handheld the segmented control's fine-tune side must also expose an accessible name `Enable fine-tune mode` or `Disable fine-tune mode` (use `aria-label` or visible text) so the same tests can click it.
- View Live Page keeps `handleExitEditor`.

### Stage

`.edit-finetune-stage` is `height: 50dvh` whenever fine-tune is on and the page is not fullscreen. On a phone that leaves a tiny player and pushes the timeline under the fold.

Inside the handheld media query:

- Do not apply `50dvh` / `50vh`.
- The stage is the normal `ReactionStage` height (`aspect-video`), full width of the page padding (`px-4`).
- General settings stay under the stage, not in a side column. The `lg:` two-fifths split already does this below 1024px. Do not change it.
- When fine-tune is on, panels render under the stage (they already do via `fineTuneHalf`). The page scrolls. No nested vertical scroll region that traps the timeline.

### Player controls

Do not redesign `ReactionStage` playback controls in this package. Portrait fullscreen is already blocked in `VideoControl.svelte` (`isMobilePortrait`). Leave that. Creators edit in the page, not in phone fullscreen.

### Done when

At 390×844 with fine-tune on: the player is a 16:9 frame, not half the screen, the timeline is on the page under it, and Settings / Fine-tune switches back to the general accordions. At 1280×800 the current half-screen fine-tune layout is unchanged.

## Package 3 — Timeline touch model

File: `src/lib/components/Video/InteractiveSynchronizer.svelte`. Pass a prop `handheld` from the edit page (`isHandheldDevice()`, updated on resize and on the coarse-pointer media query). Do not read `window` inside every pointer handler; read the prop. Tests can force it.

### Do not zoom from a press on handheld

`startZoomSelection` is `on:mousedown` on each track. A finger can emit a compatible mouse event and start a zoom, then `suppressNextClick` swallows the tap that should create a cue.

When `handheld` is true, do not call `startZoomSelection`. The track's `mousedown` listener is absent or returns immediately. `handleTimelineClick` still opens the cue at the tapped time.

When `handheld` is false, drag-to-zoom is unchanged, including `suppressNextClick`.

### Zoom buttons

When `handheld` is true, replace the sentence "Drag across a track to zoom in" with "Tap a track to add a cue".

Show three buttons, always visible on handheld (not only after a zoom):

- **Zoom in.** Center on `safeCurrentTime`. New span is `max(2, currentSpan / 2)` seconds, clamped to `[seekMin, seekMax]` (use the same bounds `resetZoom` uses: `seekMin` and `seekMax` or `effectiveDuration`). Set `hasManualZoom = true`. Do not close an open cue.
- **Zoom out.** New span is `min(fullSpan, currentSpan * 2)`, same center, same clamps. If the span equals the full range, set `hasManualZoom = false`.
- **Reset zoom.** Call the existing `resetZoom`. It may keep closing popups. That is existing desktop behavior. Do not change `resetZoom` itself.

Zoom in and Zoom out must be no-ops at the limits (already at 2 seconds, or already showing the full range) rather than drifting the window.

Desktop keeps drag-to-zoom and the existing Reset zoom control that appears when zoomed. Do not show Zoom in / Zoom out on desktop.

### Pan scroller bug

`startTimelineScroll` uses `event.clientX` for the first hit test. On `touchstart`, `clientX` is often 0, so the thumb jumps. Use `timelineScrollClientX(event)` for that initial `pointerRatio`. Mouse behavior stays the same because that helper falls back to `clientX`.

### Track geometry

Each track is a row: a `w-28` (112px) label plus the rail. `left-31` (7.75rem) on the playhead strip and the disabled-section overlay assumes that label column. On a 390px screen the rail is about 200px. Too small.

When `handheld`:

- Label sits above the rail, full width, not in a 112px column. One line, existing uppercase label.
- Rail is the full content width.
- Playhead strip and disabled overlay span the rail (`left-0 right-0`), not `left-31`.
- Playhead strip height is 44px. The visible triangle stays 20px. The hit target is the strip.
- Track rail vertical padding makes the row at least 44px tall so a tap does not require aiming at the 8px line.

Desktop rows stay label-left, `w-28`, `left-31`.

### Markers

Editable markers are `h-4 w-4` (16px) and grow on hover. Hover does not exist on a phone.

When `handheld`, every editable marker button has a box of at least 44×44px. The icon or text can stay visually small and centered. Do not require `:hover` to reach that size. `on:mousedown|stopPropagation` stays so a marker tap does not also create a new cue.

### Time readout

The header already shows `formatTimecode(safeCurrentTime)`. That is the finger substitute for the hover chip. On handheld, hide the hover chip (`hoverIndicatorLeft`). Do not add a second time label.

### Done when

- Desktop: drag across a track still zooms, a short click still creates a cue, marker hover styles unchanged.
- Handheld prop on: drag does not zoom, tap creates a cue, Zoom in halves the window around the playhead, Reset zoom restores `[seekMin, seekMax]`, markers are 44px targets, labels are above the rails.
- A touch on the zoom scroller does not jump to the left edge.

## Package 4 — Cue sheet

Same file. The cue UI is the `{#snippet cueForm()}` block, rendered in the header grid when `cueEditorOpen`. It is a `role="dialog"` with `aria-modal="false"` and stable ids:

- `pending-reaction-minutes`, `pending-reaction-seconds`
- `pending-target-minutes`, `pending-target-seconds`
- `pending-playback-rate`
- Buttons "Play original here", "Pause original here", and the volume / speed / overlay confirms already in the snippet.

There is a second copy of some of this markup for the marker editor. Keep both. Do not merge them in this work.

### Handheld presentation

When `handheld` and a cue is open (new or existing marker):

- Do not render the form in the header grid.
- Render that same snippet once in a panel fixed to the bottom of the visual viewport:
  - `position: fixed; left: 0; right: 0; bottom: 0; z-index` above the timeline.
  - Padding `16px` plus `env(safe-area-inset-bottom)`.
  - Max height `70dvh`, internal scroll if the form is taller.
  - Solid surface, top radius 16px, a grab-free header with the dialog label and a Close control that calls the existing close (`closeConfigPopup` or `closeMarkerEditor`).
- The timeline remains visible above the sheet but must not sit under it. Add bottom padding on the timeline column equal to the sheet height while it is open (a CSS variable set from the sheet's height, or a fixed `padding-bottom: min(70dvh, 420px)` while open). A tap on the timeline behind the sheet must not create another cue. The sheet already stops click propagation. Also ignore `handleTimelineClick` while the sheet is open on handheld.
- Inputs stay `type="number"` with `inputmode` already set. Give each input a height of at least 44px on handheld. Confirm buttons stack full width, height at least 44px. Do not invent new fields.
- Opening the sheet seeks, using the existing seek that a new cue already performs. Do not add another seek.

Desktop keeps the inline header form. E2E that fills `#pending-reaction-minutes` must still find one element.

### Done when

On handheld, tapping a track opens the sheet at the bottom with the tapped time filled in, Pause / Play (or the track's real confirm) saves the same event the desktop form saves, and Close dismisses without writing. On desktop the form stays in the header and `remix-finetune.spec.js` cue tests pass.

## Package 5 — Recorder is practical on a phone

File: `src/routes/backend/+page.svelte`. Helpers already used: `getAudioLeadVolumes`, `AUDIO_LEAD`, `logAudioLeadChange`, `setVolumeForOriginalVideo`.

### Focus React actually mutes on a phone

`onClickFocusReact` only flips `isFocusReactOn` and logs the lead. Desktop hears the duck because `setVolume(20)` works. iPhone YouTube ignores `setVolume` and honors `mute` / `unMute`.

When `isHandheldRecording` is true and the original is YouTube (`!isTikTokOriginal`):

- Focus React on: call `playerOriginal.mute()` if it exists, then `logAudioLeadChange(AUDIO_LEAD.REACTION)` (original 20, reaction 100). Do not write a different cue.
- Focus React off, or Pause Video (`onClickStopVideo` already logs `AUDIO_LEAD.REACTION` when pausing… check before changing): when focus turns off while video is still playing, `unMute()` and `setVolume(soundLevel)`.
- TikTok already only supports mute or full. Do not double-mute. Leave the TikTok path on `logAudioLeadChange` only.

Update the note above the buttons to the package 1 final copy.

### Compact actions

The six cards (icon, title, description) are tall. On handheld, hide `.description` text (`action.description`) and the shortcut chip. Keep the accessible name as the label. Minimum control height 44px. Grid stays two columns. Desktop cards keep descriptions and hover shortcuts.

Order stays: Start Reaction, Start Video, Focus React, Pause Video, Fullscreen, Finish Reaction.

### Theater instead of a dead fullscreen button

`enterPlayerFullscreen` toasts when `requestFullscreen` is missing or throws.

When that happens and `isHandheldRecording`:

- Do not stop at the toast.
- Set a local `isTheater` flag.
- Theater: the page header, upcoming videos, tips, and the side stack hide. The player is the first viewport-height region (`100dvh` minus the control bar). The scrubber and the compact action buttons pin under the player (`position: sticky; bottom: 0` with safe-area padding). Exit control is the same Fullscreen button, label "Exit theater", which clears `isTheater`.
- If the Fullscreen API succeeds, do not also set theater.
- Esc still leaves real fullscreen through the existing listener. Esc also clears theater.

### Scrubber

`BackendScrubber.svelte` hit height is 28px. On handheld, 44px. Do not change the compact fullscreen-dock variant's layout more than the hit height.

### Done when

On a coarse pointer, Focus React mutes the YouTube player and still writes the 20/100 pair. Exit restores sound. Fullscreen failure enters theater and Exit theater returns the page. Desktop Focus React does not call `mute()`.

## Package 6 — Tests

Run what you touch. Do not require the whole e2e suite unless you change shared player code.

| Change | Test |
|---|---|
| Gate removed | Mobile playwright: fine-tune button visible and toggles. Update the two specs in package 1. |
| Zoom buttons | Unit or component test if one exists for viewport math. Otherwise a small pure function test. Put `zoomAroundTime({ start, end, center, fullStart, fullEnd, direction })` in a helper next to the existing pan helpers if `startZoomSelection` math is hard to test in the Svelte file. Return the next `{ start, end }`. Zoom in halves, zoom out doubles, clamp to the full range, minimum span 2 seconds. |
| Touch scroll | Unit test is unnecessary if you only switch the initial X to `timelineScrollClientX`. Manually reason that a touch with `clientX: 0` and `touches[0].clientX` inside the thumb does not jump. |
| Cue ids | Existing `remix-finetune.spec.js` still finds `#pending-reaction-minutes` once. |
| Focus React mute | A unit test around a tiny function `liveOriginalMuteWhileFocused({ handheld, focused, isTikTok })` returning `'mute' \| 'unmute' \| 'leave'`. Wire the page to it. Do not boot YouTube in the test. |
| Desktop drag | `tests/e2e/edit-reaction/remix-finetune.spec.js` stays on the desktop project for drag, pause-cue, and play-cue cases. Those tests already skip non-desktop where they write shared documents. Do not make them depend on Zoom in buttons. |

`tests/integration/handheld-device.test.js` stays. Do not change the signal rules.

## Agent handoff

Implement in order. Each package is one change set. Do not start package 3 before package 1 is on the branch. Packages 2 and 5 can run in parallel after package 1. Package 4 needs package 3's `handheld` prop. Package 6 is part of each package, not a final dump.

Paste one block to an agent:

### Agent prompt — package 1

```
Repo animyrch/pure-reactions, branch mobile-create-reaction.
Read docs/designs/mobile-full-reaction-experience.md. Implement only Package 1.
Remove the handheld fine-tune gate in edit-reaction/+page.svelte and useTwinPlayers.ts.
Keep isHandheldDevice() in system.js. Update the two e2e specs named in the package.
Do not change timeline layout, zoom, or the recorder mute behavior.
Desktop drag-to-zoom must stay.
```

### Agent prompt — package 2

```
Repo animyrch/pure-reactions, branch mobile-create-reaction.
Read docs/designs/mobile-full-reaction-experience.md. Implement only Package 2.
On handheld, stack the edit header into Settings | Fine-tune plus View live, and do not force the fine-tune player to 50dvh.
Desktop half-screen fine-tune layout and the button name "Enable fine-tune mode" stay.
The handheld control must still be findable as Enable fine-tune mode / Disable fine-tune mode.
```

### Agent prompt — package 3

```
Repo animyrch/pure-reactions, branch mobile-create-reaction.
Read docs/designs/mobile-full-reaction-experience.md. Implement only Package 3.
Add a handheld prop to InteractiveSynchronizer.svelte.
On handheld: no drag-to-zoom, tap adds a cue, Zoom in / Zoom out / Reset zoom, labels above rails, 44px playhead and markers.
On desktop: keep startZoomSelection exactly.
Fix startTimelineScroll so the first touch sample uses timelineScrollClientX.
Extract zoomAroundTime if you need a unit test. Do not change resetZoom's side effects.
```

### Agent prompt — package 4

```
Repo animyrch/pure-reactions, branch mobile-create-reaction.
Read docs/designs/mobile-full-reaction-experience.md. Implement only Package 4.
On handheld, show the existing cueForm snippet in one bottom sheet with safe-area padding and 44px controls.
Keep the same input ids. Desktop form stays in the timeline header.
Do not merge the new-cue form and the marker editor.
```

### Agent prompt — package 5

```
Repo animyrch/pure-reactions, branch mobile-create-reaction.
Read docs/designs/mobile-full-reaction-experience.md. Implement only Package 5.
On handheld recording, Focus React mutes the YouTube player and still writes the existing 20/100 lead cues.
Failed fullscreen enters theater layout instead of only a toast.
Hide action descriptions on handheld. Scrubber hit area 44px on handheld.
Desktop must not call mute() for Focus React.
```

## Definition of done for the whole design

A phone user, signed in, can:

- Open `/react`, paste a link, and land on `/backend` without being sent to login.
- Record start, pause, focus (original goes silent on the phone), scrub, and finish.
- Open fine-tune, tap a track, save a pause cue, zoom in with a button, pan, edit the marker, and turn fine-tune off.
- Still use general settings and View Live Page.

A desktop user sees no change in drag-to-zoom, the inline cue form, the 50dvh fine-tune stage, or Focus React volume (no forced mute).

