# Cutroom 3.9.3 · Browser Edition

[Open Cutroom](https://cutroom-ember-v3-rafly.regal-frost-7736.chatgpt.site/?version=393&build=8f262d0)

This branch contains the deployed Browser Edition. Earlier versions remain on their own branches and tags.

## Playback shortcut

Press Space to play or pause the preview. Use Enter to select a focused transcript word. Text fields keep their normal typing behavior.

## Editing

1. Drop a video onto Transcript. Choose import cleanup settings, then review the cut.
2. Assign scenes and typography. Drag the mint handles to adjust a highlight.
3. Prepare assets, music, color and subtitles.
4. Share a review draft and review feedback.
5. Export a video or a Final Cut Pro 7 XML package.

## Project history

Open History on the Transcript page to jump to First, Current, Latest or a numbered point. History has no fixed edit count. Editing from an earlier point preserves later work. Older projects start at their earliest retained state.

Projects and history live in browser storage on the site origin. Clearing that data removes the local project and history. Transfer copies start an independent history. Storage can clear generated proxies and local renders separately.

## Deployment

Serve dist/client at the origin root over HTTPS. Link reviews require the worker in dist/server/index.js with an R2 bucket bound as BUCKET. The hosting manifest is in .openai/hosting.json. See [the bundled reference](dist/client/README.txt) for the original 3.8 workflow and library credits.

This snapshot contains the browser app and review worker. It excludes local projects, user footage, credentials and review storage.
