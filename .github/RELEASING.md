# Publishing Cutroom

Keep dist/client/version.json, both HTML cutroom-version metadata values, asset query versions and the two README headings in sync. Test an upgrade on the same origin with a disposable project. Verify hosted deployment separately after GitHub promotion. The linked Sites schedule checks for verified external releases hourly.

For each verified Browser Edition update, start from the current `latest` commit. Preserve the workflow, launch badge, and documentation. Update the app files, README headings, bundled notes and version-specific instructions. Never commit user projects, footage, tokens or owner files.

Publish the new branch `cutroom-vX.Y.Z` and annotated tag `vX.Y.Z` together at the same commit using an atomic push. Each version must be newer than the last. Do not reuse or move previous release refs.

The Publish Cutroom workflow runs on new stable version tags. It verifies the version, branch, tag, app files and ancestry. It packages a Browser ZIP, publishes a GitHub Release, and advances the rolling branch `latest` by fast-forward only. It never deploys the hosted app. If a run fails, inspect the log and retry the same tag from Actions after resolving the cause. Keep `latest` as the permanent default. Verify the release branch, tag, ZIP and default all identify the same release. Compare all previous branch and tag targets with the pre-publication snapshot. Only `latest` may advance.

The first publication uses the existing v3.9.3 tag. The Browser ZIP includes corrected documentation. GitHub’s automatically generated source archives retain the original tagged documentation.
