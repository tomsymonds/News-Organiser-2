# News Organiser 2

Dashboards for working on news stories in Obsidian. The spec is "News Organiser 2.0" in the Dev vault.

- **Story dashboard:** drawn under the title of every note with `type: Story`. Nothing is written to the note.
- **Today dashboard:** a `news-today` code block, in any note.
- **Open or close dashboard:** Cmd+Shift+D.

`npm run build` type-checks and builds; `npm test` runs the tests.

`src/card.ts` and `src/noteIndex.ts` are the index of notes; `src/dashboard.ts` draws both dashboards.

Forms: `src/form.ts` is the one form for every type; `src/newNote.ts` decides what's saved; `src/eventDate.ts` finds dates in text; `src/similar.ts` finds similar titles. Categories are set in the plugin's settings.

File lists: `src/fileFilter.ts` filters, sorts and groups; `src/fileList.ts` draws a list. They're in the Story dashboard, and in a `news-files` code block, which can have `story:` and `type:` lines.

New tasks use MeTasks' own form (`openNewTask`), with the story filled in. MeTasks has to be in Work mode for tasks to have stories.

Saved views (`src/savedViews.ts`) belong to a story and are kept by its name in `data.json`, which syncs. How each list was left is kept on the device instead.

Timeline: `src/timeline.ts` reads Events, Log entries, finished MeTasks steps and tasks, and Daily Notes that link to the story, and puts them in weeks then months; `src/timelineList.ts` draws it.

## Releases

Raise the version in `manifest.json` and `package.json`, commit, then push a tag with the same number (for example `git tag 0.5.0 && git push origin 0.5.0`). GitHub builds it and publishes the release that BRAT installs.
