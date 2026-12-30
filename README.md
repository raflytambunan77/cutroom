# Cutroom 3.9.4 · Browser Edition

[![Launch Cutroom](.github/launch.svg)](https://cutroom-ember-v3-rafly.regal-frost-7736.chatgpt.site/)

[Download the latest release](https://github.com/raflytambunan77/cutroom/releases/latest) · [Previous versions](https://github.com/raflytambunan77/cutroom/tags) · [Latest source](https://github.com/raflytambunan77/cutroom/tree/latest)

**Use the launch button to edit in your browser.** No download is required. For a source download, choose the Cutroom Browser ZIP under Releases. The default branch is `latest`. Bookmarks to `main` or a numbered branch open older versions.

## Staying up to date

From 3.9.4 onward, visible editor and review tabs check their host every 15 seconds and on return. Choose **Update** after saving or **Later** to keep working. Older tabs need one refresh after saving. Keep the same browser profile and site address to retain projects. Make a Transfer backup before changing devices or clearing browser storage.

For a Git clone, run `node watch-latest.mjs` with Node 22+ and Git from a clean `latest` checkout. Keep it running to check every minute or add `--once` for a single check. It only fast-forwards when the official version branch, tag and latest commit agree. It skips local changes and other branches. Serve the same folder and port without a live-reload tool. Deployments that copy files need their own deployment step. ZIP downloads are snapshots.

## Playback and editing

Press **Space** to play or pause the preview. Press **Enter** to select a focused transcript word. Text fields keep their usual keyboard behavior.

1. Drop a video onto Transcript. Choose cleanup settings, then review the cut.
2. Assign scenes and typography. Drag the mint handles to resize a highlight.
3. Prepare assets, music, color and subtitles.
4. Share a review draft and review feedback.
5. Export a video or a Final Cut Pro 7 XML package.

## Project history

Use History on the Transcript page to jump to First, Current, Latest or a numbered point. History has no fixed edit count. Making a change from an earlier point preserves later work. Older projects start at their earliest retained state.

Projects and history live in the browser on the site where you created them. Clearing that site’s data removes its local projects and history. Transfer copies start an independent history. Storage can clear generated proxies and local renders separately.

## Hosting and versions

Serve `dist/client` at the origin root over HTTPS. Link reviews require the worker in `dist/server/index.js` with an R2 bucket bound as BUCKET. See the [deployment notes and library credits](dist/client/README.txt).

The launch button opens the hosted app. A GitHub release archives the source separately. [Publishing instructions](.github/RELEASING.md) describe how verified updates advance `latest` and preserve past releases.
