# Premiere Pro API notes (reference)

> Distilled 2026-11-09 from the research of [IsaiahDupree/premiere-pro-mcp](https://github.com/IsaiahDupree/premiere-pro-mcp)
> (MIT, its `RESEARCH.md`), which itself builds on ppro-scripting.docsforadobe.dev,
> community QE DOM docs, Adobe's CEP PProPanel samples and the UXP-based adb-mcp.
> **This is third-party knowledge, not our live verification** — everything not
> yet probed on this machine is marked **[needs live probe on 26.2.2]**.
> Facts we already verified ourselves carry a pointer into the handoffs
> (docs/HANDOFF-COMMANDS.md — command scripts, by command name;
> ARCHITECTURE.md — apply chain and mailbox).

## 1. QE DOM essentials

* QE DOM is undocumented by Adobe; entry point is **`app.enableQE()`**, then the
  `qe` global appears. Our `jsx/ppro.jsx` already uses it.
* A sequence is visible to QE only while it is `proj.activeSequence` (confirmed
  by our own probe, HANDOFF-COMMANDS.md → Smart Nest).

**QE global (`qe`)** [needs live probe]:
`qe.project`, `qe.getSequencePresets()`, `qe.newProject(path)`, `qe.open(path, showUI)`,
`qe.startPlayback()`, `qe.stopPlayback()`, `qe.stop()`, `qe.exit()`,
`qe.wait(ms)`, `qe.getModalWindowID()`, `qe.executeConsoleCommand(cmd)`.

**QE project (`qe.project`)** [needs live probe]:
`getActiveSequence()`, `getVideoEffectList()`, `getVideoEffectByName(name)`,
`getAudioEffectList()`, `getAudioEffectByName(name)`, `getVideoTransitionList()`,
`getVideoTransitionByName(name)`, `getAudioTransitionList()`,
`getAudioTransitionByName(name)`, `undo()`.
Not implemented by premiere-pro-mcp: `newSequence(name, presetPath)`,
`importFiles(paths)`, `importAEComps(path, compNames)`.

**QE sequence (`qeSeq`)** [needs live probe]:
`getVideoTrackAt(idx)`, `getAudioTrackAt(idx)`,
`addTracks(vNum, aNum, aMono, a5_1, aAdaptive)` — our own probe (Smart Nest) found a
different live signature on 26.2.2: `addTracks(videoCount, audioCount)`, inserting
at **index 0**; trust the probe, not this list.
`removeTracks(vIdx, aIdx, aMonoIdx, a5_1Idx)` — listed as unimplemented/removed
(the doc excludes `qeSeq.removeTracks()` as risky).
Also (our own probes): `removeEmptyAudioTracks`, `removeEmptyVideoTracks` (Smart Nest).

## 2. Track item editing

DOM `trackItem` (officially documented; our Smart Nest / Remove Transitions experience in parens):

| Method | Notes |
|---|---|
| `seq.insertClip(item, time, vTrack, aTrack)` | insert (ripple) |
| `seq.overwriteClip(item, time, vTrack, aTrack)` | 4-arg form verified by us (Smart Nest); `-1` track index silently fails |
| `clip.remove(inRipple, inAlignToVideo)` | matches our probe: `remove(false, false)` = non-ripple (Smart Nest); 0/1-arg forms throw "Not Enough Parameters" |
| `clip.move(newInPoint)` | **live-verified 26.2.2: a RELATIVE shift** — `start += arg`, `end += arg` (an "absolute" target landed at `start + target`; consecutive moves add up). Place at P with `move(Time(P − start))`. No current command uses it |
| `clip.getSpeed()` / `clip.isSpeedReversed()` | [needs live probe] |

QE `trackItem` (all **[needs live probe]** unless noted):

| Method | Notes |
|---|---|
| `addVideoEffect(effect)` / `addAudioEffect(effect)` | the doc applies effects via QE with match-name objects; our `apply` uses the same path |
| `addTransition(transition, …)` | see transition names below |
| `removeEffects()` | **live-verified 26.2.2**: strips the injected effects and KEEPS the fixed `AE.ADBE Opacity`/`AE.ADBE Motion` components — the only removal path (DOM `components[i].remove` is `undefined`, Remove Transitions); implemented as Remove Effects |
| `remove()`, `rippleDelete()` | `rippleDelete()` = remove and close the gap — candidate base for a gap-closing command |
| `roll(newTime)`, `slide(offset)`, `slip(offset)` | trim edits [needs live probe] |
| `setSpeed(speed, …)`, `setReverse(reverse)` | speed control [needs live probe] |
| `setName(name)` | [needs live probe] |
| `setFrameBlend(enable)`, `setTimeInterpolationTypeType(type)` | time interpolation (optical flow etc.) [needs live probe] |
| not implemented by premiere-pro-mcp | `move`, `setScaleToFrameSize`, `setStartPercent/setEndPercent`, `setBorderColor/setBorderWidth`, multicam controls, `getComponentAt`, `getProjectItem` |

**ComponentParam keyframes** [needs live probe]:
`getValueAtTime(time)` (interpolated), `setValueAtKey(time, val, updateUI)`,
`addKey(time)`, `removeKey(time)`, `removeKeyRange(start, end)`, `getKeys()`,
`setTimeVarying(bool)`, `setInterpolationTypeAtKey(time, type, updateUI)`.
Interpolation type codes: **0 = Linear, 4 = Hold, 5 = Bezier**.

**More 26.2.2 probe facts (2026-11-09, Remove Effects session; the gap-closing probe session is retired with its command):**

* `seq.selection` READ throws `TypeError: undefined is not an object` —
  selection is written via `setSelection`/`setSelected` (Remove Transitions) but read back
  per clip with `clip.isSelected()` (a function).
* DOM `component.name` and `component.enabled` are `undefined` on 26.2.2 —
  only `matchName` identifies a component.
* 26.x can emit new-style match names: a QE effect resolved by the name
  "Gaussian Blur" landed as `AE.Impact_Blur_FX`, not the classic
  `AE.ADBE Gaussian Blur 2` from the catalogue above — never hardcode
  match-name expectations across versions.

## 3. Catalogues

**Known effect match names** (for QE effect application by name; the AGENTS.md rule stays: never hardcode the visible list — the panel always reads names from
Premiere; match names are only for scripted `qe.project.getVideoEffectByName` style calls):

| Match name | Effect | Properties |
|---|---|---|
| `AE.ADBE Black & White` | Black & White | — |
| `AE.ADBE Gaussian Blur 2` | Gaussian Blur | `Blurriness`, `Blur Dimensions` |
| `AE.ADBE Tint` | Tint | `Map Black To`, `Map White To`, `Amount to Tint` |
| `AE.ADBE Motion Blur` | Directional Blur | `Direction`, `Blur Length` |

**Transition names** (ADBE family): `ADBE Additive Dissolve`, `ADBE Cross Zoom`,
`ADBE Cube Spin`, `ADBE Film Dissolve`, `ADBE Flip Over`, `ADBE Gradient Wipe`,
`ADBE Iris Cross`, `ADBE Iris Diamond`, `ADBE Iris Round`, `ADBE Iris Square`,
`ADBE Page Peel`, `ADBE Push`, `ADBE Slide`, `ADBE Wipe`.
(AE.ADBE family): `AE.ADBE Center Split`, `AE.ADBE Inset`,
`AE.ADBE Cross Dissolve New`, `AE.ADBE Dip To White`, `AE.ADBE Split`,
`AE.ADBE Whip`, `AE.ADBE Non-Additive Dissolve`, `AE.ADBE Dip To Black`,
`AE.ADBE Barn Doors`, `AE.ADBE MorphCut`.

**Blend modes** (27): `NORMAL`, `DISSOLVE`, `DARKEN`, `MULTIPLY`, `COLORBURN`,
`LINEARBURN`, `DARKERCOLOR`, `LIGHTEN`, `SCREEN`, `COLORDODGE`, `LINEARDODGE`,
`LIGHTERCOLOR`, `OVERLAY`, `SOFTLIGHT`, `HARDLIGHT`, `VIVIDLIGHT`,
`LINEARLIGHT`, `PINLIGHT`, `HARDMIX`, `DIFFERENCE`, `EXCLUSION`, `SUBTRACT`,
`DIVIDE`, `HUE`, `SATURATION`, `COLOR`, `LUMINOSITY`.

## 4. Gotchas (third-party; probe before relying)

* Transitions require no gap between clips; keep them ≤ 2 s.
* Higher video track index renders above lower ones.
* Images default to 5 s duration; **the first clip placed into a sequence
  determines the sequence resolution**.
* Recommended ordering: clips first, then effects, then transitions.
* `app.newProject()` is not usable via CEP ExtendScript (severe limitations;
  project creation needs UXP).
* Deliberately excluded by premiere-pro-mcp as dangerous: `app.quit()`,
  `qeSeq.removeTracks()`.

## 5. CEP vs UXP (context for the strategic risk)

* CEP + ExtendScript: broad API coverage (incl. QE DOM), but no project
  creation. Adobe's September 2026 announcement ([UXP Comes to Our Flagship
  Applications](https://blog.developer.adobe.com/en/publish/2026/09/investing-in-the-future-of-creative-cloud-extensibility-uxp-comes-to-our-flagship-applications)):
  ExtendScript is **not**
  affected by the CEP retirement. CEP (Premiere): new Marketplace submissions
  stop December 2027, disabled by default December 2028, removed from the
  apps starting December 2029. Source: Adobe Developer Blog, 2026-09-24,
  "UXP Comes to Our Flagship Applications".
* UXP (Premiere 25.6+): action-based API, enables project creation; the
  adb-mcp project is a working UXP-based reference implementation (Python +
  proxy). QE DOM is not available there — anything QE-based needs a UXP
  replacement strategy.
* premiere-pro-mcp chose CEP **because of** the QE DOM (effects by name, ripple
  deletes, advanced trims) — the same reasoning behind our architecture.

## 6. premiere-pro-mcp bridge notes (for our own bridge work)

Their transport is the same shape as ours (`cmd_<id>.jsx` → `res_<id>.json` in a
temp dir, CEP poller, `evalScript`). Where their implementation is stronger than
ours and worth borrowing (adopted 2026-11-09, see launcher.js):

* startup sweep of stale `req-*`/`res-*` files;
* an age-based housekeeping pass over old response files;
* an additive `ok`/`error` envelope on results (errors surfaced as data, not
  silent empty strings);
* server-side guards when a programmatic client drives the mailbox: script size
  cap (500 KB), blocking `System.callSystem`, a response timeout with a
  structured timeout error (their default: 30 s) — all implemented in
  `tools/mcp-server.js`.

Where ours is stronger (keep): 50 ms poll, heartbeat file, CEF
throttling flags, request deleted before execution.

## 7. leancoderkavy/premiere-pro-mcp field reports (2026-11-09)

> From the limitation ledger and docs of [leancoderkavy/premiere-pro-mcp](https://github.com/leancoderkavy/premiere-pro-mcp)
> (MIT, npm v1.30.0, 447 tools / 68 modules; the project that also supplied
> the Remove Transitions removal path). Third-party host reports, not our verification — treat the
> same way as §1–5. Their verification vocabulary is worth adopting as
> terminology: `verified` (readback confirmed), `committed_unverified`
> (accepted, readback unavailable), `requested_unverified` (dispatched, no
> acceptance evidence — "inspect the host before retrying"), `failed`.

* **Speed/reverse setters are API-locked** in their ledger ("Speed/reverse,
  unreadable setters, unsupported APIs keep explicit boundaries") — this
  **conflicts** with IsaiahDupree's RESEARCH.md (§2 above lists
  `setSpeed`/`setReverse` as implemented). Stay `[needs live probe]` before
  ever relying on them.
* **`qe.project.getVideoTransitionList()` returns an EMPTY list on
  PPro 2026** while by-name lookup still works (their report; our 26.2.2
  machine is unaffected — the `vtr` cache builds). Watchpoint for
  `listKind('vtr')`: if the list ever comes back empty on a newer host, the
  fallback is by-name probing of a candidate set. (Adopted 2026-11-09: our
  `listKind` refuses to cache an empty enumeration — the stale cache and the
  version stamp survive instead of an empty list stamped as fresh;
  `tools/test-ppro-listkind.js`.)
* **Transition placement recipe** (their probed facts): QE
  `qeClip.addTransition(transitionQE, headFlag, timecode, "0", 0.5, false,
  true)` — arg 2 is the **clip edge: true = head, false = tail** (confirmed
  on 26.3.2); a cut point given to a few decimals snaps to the frame grid /
  nearest clip edge within half a frame; stacking is refused (a transition
  already covering the edge is an error); clips without handles can push the
  transition to one side of the cut. Rendered appearance is never verified
  by placement readbacks.
* **#735: an effect can sit in the component chain while the renderer
  ignores it** (26.5.2). Consequence for us: our `apply` verification
  (component/transition count readbacks, ppro.jsx) proves presence, never
  the rendered picture — same caveat they document.
* Negative knowledge: caption-track styles and caption TEXT have **no
  scripting API at all** (CEP or UXP); there is **no poster-frame setter**
  (set it in the Project panel); **CEP relink via `changeMediaPath` can hang
  Premiere** (#729 — we never relink, keep it that way); `exportFramePNG`
  writes straight-alpha RGBA, so stills must be composited over black before
  any brightness measurement.
* UXP intel (for the strategic risk in docs/HANDOFF.md): even in this most-mature project
  the UXP surface is narrow — 98 of 543 tools (work area, transcripts,
  encoder, markers, subclips, AAF export…); QE/CEP remains the workhorse.
  Their `uxp-plugin/` + `docs/uxp-capability-foundation.md` are the map for
  a future migration; `docs/adobe-uxp-26.3/26.5-coverage.md` track the
  documented-API drift per release.
* Engineering patterns adopted into `tools/mcp-server.js` (ARCHITECTURE.md, mailbox):
  idempotency replay (`operationId` → LRU cache of completed results,
  `replayed: true` on repeat, cap 256 — their constant) and an
  expected-identity guard (their `expected_project_path`/`expected_target`;
  ours is the lighter `expectSequence` name check).

## 8. hetpatel-11/adobe_premiere_pro_mcp field reports (2026-11-10)

> From [hetpatel-11/adobe_premiere_pro_mcp](https://github.com/hetpatel-11/adobe_premiere_pro_mcp)
> (MIT, npm `adobe-premiere-pro-mcp`, 841 stars — the most popular of the
> three), mainly its `KNOWN_ISSUES.md` (live sweep 2026-03-04 on Premiere
> 26.0.2: 43 tools live-executed). The same CEP file-bridge shape as ours;
> their UXP panel is an experimental preview that does not even load
> (see below). This author also reported the `components[i].remove`-undefined
> fact used by Remove Transitions.

* **QE can address open NON-active sequences** [needs live probe 26.2.2] —
  a refinement of our Smart Nest note ("QE sees a sequence only while it is
  active"): `qe.project.getSequenceAt(i)` exists, its `guid` equals the DOM
  `sequenceID`, and mutating a non-active sequence works. The invisible ones
  are sequences **never opened in a timeline** (our fresh-subsequence case —
  the same class, but the discriminator is "opened in a timeline", not just
  "active"). Gotchas: `qe.project.numSequences` over-reports and
  `getSequenceAt()` can throw "Unknown error exception" on some indices —
  guard each index. If confirmed on 26.2.2, commands could stop switching
  `proj.activeSequence` back and forth.
* **QE track items ≠ DOM clip list — the index mechanics**: QE items include
  GAPS (and transitions): 3 clips + 1 gap = 5 QE items, so
  `qeTrack.getItemAt(domClipIndex)` misaddresses once anything precedes the
  target. Recipe: match `start.ticks` and skip items whose `type` is not
  `"Clip"`. Our `EF_qeClipAt` (ppro.jsx) already works this way; Remove
  Effects used to look the QE clip up by raw index — fixed 2026-11-10
  (Remove Effects).
* **No audio analysis in ExtendScript at all** — no RMS/level reading via
  DOM or QE; their `detect_silence` shells out to ffmpeg's `silencedetect`
  on the media file (Node-side — impossible from ExtendScript).
* **Their UXP panel does not load (26.0.2)** — three concrete faults, for
  our migration map (§5/§7 above): `require('premiere')` instead of
  `premierepro`; `uxp.entrypoints.setup()` never called (required for
  manifestVersion 5); manifest uses `permissions` instead of
  `requiredPermissions`. CEP stays the only working bridge there too.
* **Discrepancy resolved in our favour**: they REMOVED their remove_effect
  tools because "Premiere 26 lacks `components.remove` and QE
  `removeVideoEffect`" — true, but they missed the no-argument QE
  **`clip.removeEffects()`** that we live-verified on 26.2.2 (Remove Effects);
  effect removal is possible, our Remove Effects command stands.
* **Native-dialog avoidance recipes** (next to our `createNewSequence` taboo,
  Remove Transitions): sequence creation via a real `.sqpreset` + non-interactive
  `newSequence`; footage-driven work via `create_sequence_from_clips`;
  same-settings work via `duplicate_sequence`; `import_edl` is
  interactive-only and refused — convert to FCP7 XML first.
* Confirmations of ours: ExtendScript ships no `JSON` object (they polyfill
  `stringify` in a prelude — we hand-build JSON); caption text is often
  unreadable; 14 of their tools once applied edits via
  `getActiveSequence()` instead of the resolved clip's sequence — the
  exact bug class our `expectSequence` guard prevents.
* Engineering references (not adopted): progressive discovery (283 catalog
  tools but only 5 advertised by default — `search_tools` with BM25 +
  `invoke_tool`; `PREMIERE_MCP_TOOLSET=full` for the flat list; overkill for
  our 4 tools), and a `live-tool-sweep.mjs` release gate (run every tool on
  a scratch project before release claims).
