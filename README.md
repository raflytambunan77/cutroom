# Cutroom 3.10.7 · Browser Edition

[![Launch Cutroom](.github/launch.svg)](https://cutroom-ember-v3-rafly.regal-frost-7736.chatgpt.site/)

[Download the latest release](https://github.com/raflytambunan77/cutroom/releases/latest) · [Previous versions](https://github.com/raflytambunan77/cutroom/tags) · [Latest source](https://github.com/raflytambunan77/cutroom/tree/latest)

**Use the launch button to edit in your browser.** No download is required. For a source download, choose the Cutroom Browser ZIP under Releases. Numbered branches preserve individual releases. Follow `latest` for automatic source updates.

## New in 3.10.7

Select a phrase on the Transcript page, then open **Scene Library → Animation**. Choose **Hook zoom** for the opening, **Slow zoom in** for a reflective moment, or **Zoom out** for a realization. Click the preview to set the focus point, adjust strength, and choose **Render scene**. These moves use the full camera frame without speaker masking.

## New in 3.10.6

**Screen above speaker** eases the speaker into position as the panel appears and returns to the original framing as it fades out. Review and video export keep the camera on its original timeline for inset scenes with available source media. Reapply the style to refresh older rendered clips.

The launch button opens the separately hosted app. Check its displayed version before editing. The release ZIP contains the version named above.

## Continue on another device

Open **Devices → Enable device sync**. Wait for **Synced** and copy the private code. Open Cutroom on your other device, enter the code in **Devices** and choose **Open project**. Use **Sync now** when switching back. Work on one device at a time.

Sync uploads an encrypted copy of the original media, saved edits, assets and history. Proxies, exports and review owner credentials stay local. Anyone with the code can open, change or delete the cloud copy. Keep it private and save a separate backup through **Devices → File transfer**.

Choose **Share → Editing link** to give a trusted editor full access to the synced project. Anyone with the link can download footage, edit the project and remove its cloud copy. Choose **Share → Review link** to request feedback on a draft.

## Staying up to date

From 3.9.4 onward, visible editor and review tabs check their host every 15 seconds and on return. Choose **Update** after saving or **Later** to keep working. Older tabs need one refresh after saving. Keep the same browser profile and site address to retain projects. Make a Transfer backup before changing devices or clearing browser storage.

For a Git clone, switch to the rolling branch with `git switch latest` on a clean checkout. Run `node watch-latest.mjs` with Node 22+ and Git. Keep it running to check every minute or add `--once` for a single check. It only fast-forwards when the official version branch, tag and latest commit agree. It skips local changes and other branches. Serve the same folder and port without a live-reload tool. Deployments that copy files need their own deployment step. ZIP downloads are snapshots.

## Playback and editing

If native playback fails, Cutroom can prepare a local preview. If the browser cannot play audio, a warning appears and the original audio stays intact.

Clean gaps targets 0.02 seconds for pauses longer than 0.6 seconds. Cutroom keeps more time where a pause overlaps a retained word. Existing projects keep their saved target until you change it.

Start dragging in whitespace to select words. Delete or Backspace cuts a selection. At a caret on Mac, Delete cuts left and Fn + Delete cuts right.

Press **Space** to play or pause the preview. Press **Enter** to select a focused transcript word. Text fields keep their usual keyboard behavior.

1. Drop a video onto Transcript. Choose cleanup settings, then review the cut.
2. Assign scenes and typography. Drag the mint handles to resize a highlight.
3. Prepare assets, music, color and subtitles. Drag the middle of the waveform selection to move it while keeping its duration.
4. Share a review draft and review feedback.
5. Export a video or a Final Cut Pro 7 XML package.

## Project history

Use History on the Transcript page to jump to First, Current, Latest or a numbered point. History has no fixed edit count. Making a change from an earlier point preserves later work. Older projects start at their earliest retained state.

Projects and history live in the browser on the site where you created them. Clearing that site’s data removes its local projects and history. Transfer copies start an independent history. Storage can clear generated proxies and local renders separately.

## Hosting and versions

Serve `dist/client` at the origin root over HTTPS. Device sync and link reviews require the worker in `dist/server/index.js`, its sibling module `devices.js` and an R2 bucket bound as BUCKET. See the [deployment notes and library credits](dist/client/README.txt).

The launch button opens the hosted app. A GitHub release archives the source separately. [Publishing instructions](.github/RELEASING.md) describe how verified updates advance `latest` and preserve past releases.
