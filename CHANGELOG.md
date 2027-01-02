# Changelog

## 1.3.4 - 2027-01-03

- Keep saves and restores on the branch selected in each tab; do not overwrite history if that branch changed elsewhere.
- Open presentations with sections without counting slides twice. Recognize blank and sparsely edited slides, flips, moved text emphasis, hidden slides and page-size changes.
- Keep independent slide edits and presentation show settings in the actual merged PPTX. Remove parts belonging only to a deleted slide from the new file; earlier versions remain unchanged.
- Publish Pages and Release from one verified build, with retry-safe artifact handling, validated tags/assets and a Windows-to-Linux check. Refresh browser-test and deployment tools; the offline renderer stays at 1.4.0.

## 1.3.3 - 2026-12-31

- Match the left and right slides to their labels in Split. Move the divider by dragging or using arrow keys, Home and End.
- Keep the two version lists in sync with their branches when changing both sides of a comparison in quick succession.
- Show change markers for placeholders that inherit their position, including the sample revenue comparison.
- Restore slide previews and visual comparisons in WebKit for PPTX files whose XML parts begin with a UTF-8 byte order mark.
- Distinguish a saved merge that needs to be reopened from a failed save. Wait for IndexedDB transactions to complete when reading project records.
- Avoid a WebKit read error when reloading during an automatic comparison after saving a version.
- Check the 600 MiB size limit for newly selected PPTX files before reading them. Keep the current presentation open when a file is too large.

## 1.3.2 - 2026-12-27

- The app name stays available as the main heading while you work. The slide list now has a name for assistive technology. The PPTX picker has a separate keyboard-accessible button. The project import control now has an accessible name.

## 1.3.1 - 2026-12-26

- Save version history and restore .pptxvc backups in browsers that reject Blob storage. Existing projects and backup files remain compatible.
- Roll back partial writes if storage fails. Keep the unsaved presentation and note available for retry.
- Check storage for unused objects without loading all saved presentations at once.
- Explain when to export a backup before closing a private tab.

## 1.3.0 - 2026-12-25

- Show the version and license in the desktop footer. Include offline app details, source and licenses in Help, with a manual fallback for copying version information.
- Rework Home, the saved version list and the comparison workspace. The comparison leads with the slide title and single numeric change. Navigation and filters leave the slide unobstructed on phones.
- Report slide background color changes under Formatting and allow visual review before saving whenever the PPTX bytes differ.
- Recognize full-width Japanese amounts and percentages in the Numbers filter. The comparison displays the original spelling and units.
- Apply the same 600 MiB file-size limit when exporting and importing project backups. Show the required size if a backup exceeds the limit.
- Open a read-only revenue comparison directly from the home screen, including offline, without creating a project.
- Save a filtered HTML report from the sample. Formatting reports now include the previous and new slide background colors.
- Return focus to the HTML export button when the report dialog closes, including after a pointer click in WebKit.
- Keep Help open while using Enter or Space to read About this app and its license notices.
- Collapse filters and slide navigation when opening the phone sample after a project review.

## 1.2.1 - 2026-12-17

- Keep the selected workspace tab when a background comparison finishes after a save. An explicit comparison takes precedence.
- On phones, pin the same Save button only when it is outside the view, without duplicating it or covering text input.
- Save filtered slide changes as a standalone HTML report. Speaker-note changes are opt-in for each export; source decks and thumbnails are not included.
- Make the active comparison filter apply to markers and the current slide’s change details as well as to the slide list.
- Use lighter separators in the comparison toolbar and keep the green selection states.
- Separate the initial PPTX picker from saved projects and backup import. Show drag hints on desktop and keep file selection within reach on phones.
- Move version information out of the header. Show the version, UTC build time and offline license texts at the end of Help, and add a desktop source link.
- Show a storage warning and keep the form available for retry when the browser rejects a version save instead of displaying “null”.
- Keep the full app name visible at 320px, reset Help when reopened and correct singular English version counts.

## 1.2.0 - 2026-11-23

- Add a search for saved version names, original notes and filenames within the active branch; avoid rebuilding comparison pickers for each keystroke.
- Refresh both README screenshots from actual bilingual Chromium comparison sessions and check documentation links before release.
- Add Previous change / Next change buttons that jump between changed slides matching current comparison filters.
- Reveal selected mobile tabs automatically, show scroll-edge hints and support Arrow/Home/End keyboard navigation without activating hidden tabs before the first save.

- Hide the introductory copy and local-processing badge after opening a PPTX, while keeping them on the home screen.
- Simplify preview and comparison labels, retain preview progress/errors, and align the merge heading at the top.
- Replace heavy history/project-action button outlines with compact grouped controls, including two-column phone layouts.

- Detect object stacking-order changes even when PowerPoint regenerates object IDs.
- Report line-break and full-width/half-width changes in the text-diff category.
- Validate project-backup references and PPTX structure before saving an imported history.
- Warn before navigation discards a loaded PPTX that has not been saved as a version.
- Align the standalone app and GitHub Release under the new minor version.
- Standardize the phone footer, Help build metadata, and local-processing badge.
- Replace the hero heading and separate description with a single concise bilingual introduction; retain an accessible page heading and tighten mobile spacing.
- Remove the Browser Kitty brand reference from Help privacy text in both languages.
- Simplify Project Management, File and Analysis Details, and Comparison Results: retain section boundaries, replace nested cards with dividers and aligned data rows, and group project actions.
- Extend native Chromium checks for expanded sections and horizontal overflow at narrow widths.
- Reduce the comparison header to three slide totals and an optional breakdown of detailed change categories; preserve all filters and visual comparison modes.
- Wait for asynchronous branch/version options before swapping comparison sides and re-running the comparison, including cross-branch and unsaved working versions.
- Refresh primary, secondary, destructive, icon, filter, and mode buttons with consistent focus and touch affordances.

- Add a standalone, local slide preview tab alongside History / Compare / Branches / Merge, available before the first version is saved.
- Render one slide at a time with slide navigation, mobile horizontal slide chooser, and clear preview fallbacks; reuse the bundled renderer without runtime data uploads.

## 1.1.8 - 2026-11-13

- Update the bundled @aiden0z/pptx-renderer from 1.2.4 to 1.4.0 for Visual Compare (side-by-side, overlay, split and blink).
- Explicitly block external PPTX media relationships when rendering slides; bundled media still works offline.
- Remove the renderer's obsolete 1.2.4-specific minified text-color compatibility patch and refresh renderer/cache regression tests.
- Preserve the single-file, no-runtime-network behavior and validate the upgraded renderer in Chromium.


## 1.1.7 - 2026-11-11

- Allow a new version when PPTX bytes changed but the supported semantic model is unchanged.
- Include hyperlink targets and shape/image stacking order in comparisons and Git-friendly exports.
- Validate the real CRC of every ZIP part, bound decompression, and verify content before PPTX export.
- Merge independently edited formatting properties and protect text formatting when materializing mixed slide changes.
- Keep manually resolved multiline text as separate DrawingML paragraphs.
- Add focused regression checks for data integrity and semantic diff/merge.
- Prevent legacy semantic hashes from marking byte-identical PPTX as changed; align the working comparison action with its eligibility check.
- Wait for IndexedDB transaction commit before reporting local write success.
- Preserve independent run formatting and paragraph alignment in safe mixed-slide merges; reject table-wide manual text rewrites, linked-node copies and duplicate PowerPoint object IDs.
- Compare unsupported slide-level XML and relationships before choosing an automatic result, then reparse the output PPTX and verify the supported semantic merge plan before saving.
- Add native Chromium DrawingML merge cases and explicit fail-closed checks for links, transitions, tables, and IDs.
- Replace the next-action panel gradient with a flat neutral surface and cover it with UI regression tests.
- Prepare an automatic post-merge release workflow: validate main, create a version tag and publish standalone HTML, self-extracting HTML, ZIP and SHA-256 checksums, without changing existing tags.
- Block stale merge results after branch/source changes and recheck both branch heads before committing a merge.
- Detect unsupported per-shape effects (including shadows and glow) in package comparisons and require an explicit slide choice when automatic merging would discard them.


## 1.1.6 - 2026-10-27

- Keep the header version badge visible at narrow widths by truncating only the app title.
- Remove redundant language-switching instructions from Japanese and English Help.


## 1.1.5 - 2026-10-11

- Stop background scrolling while native dialogs are open, preserving their existing scrolling and Close/Cancel controls.
- Let short Conflict Resolver dialogs scroll as a single surface so choices and manual editing are not squeezed under the footer.
- Repair merge adapters after matcher results became cloned objects, retaining slides and objects and reporting real conflicts instead of producing an empty presentation.
- Add exact synthetic three-commit merge and modal regressions across source and shipped HTML forms; check the current configured release badge.

## 1.1.4 - 2026-10-09

- Normalize icon brand color and exact 25% background corner radii without changing artwork.
- Rebuild matching header, favicon, download alias, and self-extract representations.

## [1.1.3] - 2026-10-07

- Add **Compare with latest** to older History rows. Compare with the saved branch HEAD captured at click time while preserving the working file and checkout.
- Ignore duplicate requests and stale results when changing comparisons, versions, projects or branches. Keep failed saves retryable and prevent delayed reads or writes from overwriting another version’s details.
- Add comparison and dialog regression checks and verify that the standalone download matches the build.
- Normalize the language switch to EN / JA and describe the target language in localized accessible names and tooltips.
- Preserve localized Help labels, privacy wording, and header layout; document the language controls in Help.
- Add source, readable, root-alias, and self-extract header regressions for repeated switching and saved language restoration.

## [1.1.2] - 2026-09-16

### Fixed
- Aligned slide matching with PPTX Diff so inserted slides do not cascade into false slide-to-slide matches when PowerPoint slide IDs are renumbered or reused.
- Exact semantic content is anchored first; slide IDs are now treated as supporting evidence and require content/structure similarity before being trusted.
- Improved fallback slide matching using title, text, object profile, embedded resources, and coarse geometry.
- Improved object matching by using shape source IDs only when supported by type/content/geometry evidence, reducing false Text/Object/Layout/Formatting differences after slide insertion.
- Added visible chevron icons to Visual Compare slide navigation on desktop and mobile.

## [1.1.0] - 2026-09-15

### Added
- Added PPTX Diff-style Visual Compare for saved versions, branch-to-branch comparisons, and HEAD-to-unsaved-PPTX review.
- Added Side by side, Overlay, Split, and Blink visual modes with lazy high-fidelity rendering.
- Added comparison filters for Text, Number, Object, Image, Layout, Formatting, and Speaker notes, plus a changed-slides-only view.
- Added Semantic Diff-linked visual markers, marker visibility controls, Previous / Next navigation, and mobile Visual Compare navigation.
- Added a pre-save **Visual Compare** action after loading an edited PPTX so changes can be reviewed before a new version is committed.

### Changed
- Renamed the project Diff tab to **Compare** and expanded it with read-only Branch / Version selectors.
- Kept Semantic Diff as the source of truth while using the embedded renderer only for visual confirmation.
- Kept branch comparison read-only: comparing another branch never switches the active branch or moves symbolic HEAD.

## [1.0.3] - 2026-09-15

### Added
- Added read-only branch-to-branch comparison inputs without switching the active branch or symbolic HEAD.
- Added HEAD-to-unsaved-working-PPTX comparison sessions for the upcoming pre-commit visual review flow.
- Added lazy Visual Compare render planning around only the selected slide and nearby slides.
- Added explicit Added / Removed-side rendering states, stale-render guards, pair-scoped handle cleanup, and renderer-view memory cleanup.

### Changed
- Hardened the embedded renderer pipeline before exposing the public Visual Compare UI in v1.1.0.

## [1.0.2] - 2026-09-15

### Added
- Embedded the same high-fidelity PPTX renderer foundation used by PPTX Diff.
- Added renderer preparation for saved Commit and unsaved working-PPTX comparison inputs.
- Added renderer cache keys, small LRU presentation caching, and explicit render/media cleanup.

### Changed
- Kept the renderer foundation internal; the public Visual Compare UI is planned for v1.1.0.

## [1.0.1] - 2026-09-15

### Changed
- Added a normalized internal comparison-session layer for saved commits, empty/base inputs, and the currently loaded working PPTX.
- Routed existing parent and arbitrary-version Semantic Diff through the same Compare Core without changing user-facing results.
- Standardized comparison category IDs and deterministic slide-pair / future visual-marker IDs to match PPTX Diff terminology.
- Added exact PPTX package resolvers and stable renderer cache keys as the foundation for v1.1.0 Visual Compare.


## [1.0.0] - 2026-09-15

### Added
- Added release screenshots for Japanese and English UI.
- Added a small sample PPTX for first-run verification.

### Changed
- Promoted the workflow-first PPTX version-control experience to the first stable release.
- Replaced the favicon and upper-left app icon with the finalized PPTX + version-control artwork.
- Reworked the English and Japanese README files to match the established Browser Kitty repository format.
- Updated help text and release metadata for v1.0.0.

### Verified
- Version / Diff / Branch / 3-way Merge / Conflict Resolver workflows remain available from the v0.9.2 release candidate.
- Single-HTML packaging, CSP network blocking, project import/export validation, Git-friendly export, and PPTX round-trip foundations were rechecked for the stable release.

## [0.9.2] - 2026-09-15

### Changed
- The primary “Choose edited PPTX” workflow now also accepts drag and drop.
- Added a dedicated edited-PPTX drop target while keeping file selection available for touch and keyboard users.

## [0.9.1] - 2026-09-15

### Added
- Added deletion for locally saved projects with a destructive-action confirmation.
- Added deletion access both from the saved-project list and the current project management section.

### Changed
- Reworked the UI around a clear next-step workflow instead of exposing technical panels first.
- The home screen now separates starting a new project from continuing a saved project.
- After saving a version, the primary next step becomes loading the edited PPTX.
- History, Diff, Branches, and Merge are the primary project navigation; file/package internals are moved under details.
- Meaning-equivalent PPTX files are no longer saved as duplicate versions when only internal save noise differs.

## [0.9.0] - 2026-09-15

### Added
- Git-friendly ZIP export for the current HEAD or any saved version.
- Stable per-slide JSON files, presentation index, resolved relationships, and SHA-256-deduplicated media for ordinary Git review.
- Project-import validation for object IDs, sizes, commit topology, refs, and symbolic HEAD before writing imported data.

### Changed
- Reject duplicate ZIP entry names in addition to unsafe paths and package expansion limits.
- Git export uses deterministic uncompressed ZIP entry metadata to avoid export-only timestamp noise.
- Git export rejects duplicate output paths before writing the ZIP.
- Updated release documentation for the complete Version / Diff / Branch / Merge / Conflict Resolver workflow.

## [0.8.0] - 2026-09-15

### Added
- Conflict Resolver for semantic and package-level merge conflicts.
- BASE / OURS / THEIRS conflict comparison with per-conflict resolution.
- Use Ours / Use Theirs decisions and manual editing for text conflicts.
- Conflict navigation, resolved-state tracking, and merge commit creation after all conflicts are resolved.

## [0.7.0] - 2026-09-15

### Added
- Added a 3-way merge engine using BASE / OURS / THEIRS and automatic merge-base discovery.
- Added slide-, object-, and property-level conflict detection.
- Added a Merge view for selecting a source branch, previewing automatic merges, and listing conflicts.
- Added conflict-free merge commits with two parents while preserving the active branch as the first parent.
- Added PPTX materialization for safe non-conflicting slide and basic object/property changes while preserving the original OOXML package as the base.

### Changed
- Project semantic snapshots now retain slide source-part metadata needed to materialize merges.
- `.pptxvc` export/import continues to preserve multi-parent commit topology.
- Mobile tabs now scroll inside the tab strip instead of causing page-level horizontal overflow.

## [0.6.0] - 2026-09-15

### Added
- Git-like local branches backed by `refs/heads/*` and a symbolic `HEAD`.
- Create a branch from the current HEAD or any saved commit.
- Branch switching with independent per-branch version history and HEAD.
- Branch rename and deletion with protected current-branch behavior.
- Branches view showing branch heads, version counts, and fork points from `main`.
- Create-branch action directly from Version Details.

### Changed
- Save Version and Revert now advance the currently selected branch instead of always writing to `main`.
- Project export/import preserves all branch refs and the active symbolic HEAD.
- Storage optimization removes commits unreachable from all branch refs and then cleans unreferenced objects.
- Project export includes only commits reachable from current branch refs, so deleted-branch orphan history is not resurrected on import.
- Mobile branch controls stack safely without horizontal overflow.

## [0.5.0] - 2026-09-15

### Added
- Open any saved version without moving `main` / `HEAD`.
- Export any historical version directly as a PPTX.
- Read-only past-version mode with an explicit return-to-latest action.
- Revert workflow that preserves history by creating a new commit from an older tree.
- Arbitrary comparison between any two saved versions.
- Version detail dialog with optional display-name metadata.
- Repository object cleanup foundation for unreferenced local objects.

### Changed
- History rows now show stable version numbers and provide Open / View changes / Details actions.
- The Diff view now includes explicit From / To version selectors.

## [0.4.0] - 2026-09-14

### Added
- Semantic Diff between each saved version and its parent commit.
- Slide matching with stable IDs, semantic hashes, and similarity fallback.
- Text, number, image, object, layout, formatting, and speaker-note change detection.
- Added / removed / moved slide detection and a change-summary view.
- History actions for opening a version's semantic changes.

### Changed
- Replaced the Japanese UI term 「指紋」 with clearer 「内容ハッシュ」 / 「ハッシュ」 wording.

## [0.3.0] - 2026-09-14

### Added
- Local IndexedDB repository with projects, refs, commits, and content-addressed objects.
- Save Version workflow with project name and version notes.
- Local project list and reopening of the latest committed PPTX.
- History view for the main branch and HEAD.
- Portable `.pptxvc` project export and import with SHA-256 integrity verification.

## [0.2.0] - 2026-09-14

### Added
- Semantic presentation / slide / object model based on the completed PPTX Diff parser.
- Text, images/charts, geometry, formatting, text layout, theme and speaker-note extraction.
- Stable IDs and SHA-256 fingerprints for presentation, slides, objects, themes and referenced resources.
- Canonical XML with relationship-target normalization and volatile OOXML attribute filtering.
- Semantic model inspector with Semantic JSON, canonical XML and raw XML views.
- New PPTX + version-control favicon/header icon.

### Preserved
- v0.1.x safe package parsing and round-trip PPTX export.

## [0.1.1] - 2026-09-13

### Changed
- Matched the drop area styling more closely to PPTX Diff.
- Refined the PPTX file icon and added a centered P mark for clearer PowerPoint recognition.

## [0.1.0] - 2026-09-13

### Added

- Initial PPTX Version Control package foundation.
- Local `.pptx` file picker and drag-and-drop.
- Dependency-free ZIP central-directory parser.
- OOXML presentation / relationship parsing and ordered slide discovery.
- Slide-title and speaker-note detection.
- Package summary and internal-part browser.
- Round-trip ZIP reconstruction using original compressed payloads.
- Rebuilt-package entry verification before download for normal-sized files.
- ZIP64, encryption, malformed package, unsafe path, expansion-ratio, and XML safety guards.
- Japanese / English UI.
- Mobile bottom actions.
- Single-HTML build with runtime network access blocked.
