# Streaming short links

Creates YouTube placeholders from occurrences of selected ChMeetings parent events and publishes the nearest upcoming occurrence through Short.io. Both workflows run hourly and share a concurrency group.

## Configuration

Add the GitHub Actions secret `CHMEETINGS_API_KEY` with Events Read access. Set repository variable `CHMEETINGS_LIVE_EVENT_IDS` to a JSON array of parent event IDs, for example `[12345,23456]`. Both profiles use these same events. Existing Google, YouTube and Short.io credentials remain required.

Set `YOUTUBE_TIME_ZONE` to the church's ChMeetings timezone (default `Asia/Tokyo`). ChMeetings occurrence timestamps are local church times.

In `config/youtube-broadcasts.json`, `main-service` handles all selected service events and `test-stream` handles their test broadcasts. Existing `sunday-service` date history is migrated automatically on a successful real run.

Profile timing:

- Main stream starts and ends at the occurrence's start and end.
- Test stream starts 45 minutes before the occurrence and lasts 30 minutes.
- `createDaysBefore: 6` prepares links starting on event date minus six calendar days (less than a week away). Later runs reuse existing links or catch up on missed creation.
- `publishDaysBefore: 1` makes the nearest upcoming event eligible on event date minus one calendar day. It applies the profile's visibility (main public, test unlisted), updates Short.io, and demotes the previous recorded event. Missed publication can catch up on the event day before the stream starts.

For a Sunday event, links are prepared on Monday and published on Saturday. These are calendar dates in `YOUTUBE_TIME_ZONE`, rather than exact 144-hour and 24-hour countdowns. The hourly workflows check these windows; preparing a link does not publish it early.

Manual `target_date` selects the ChMeetings event date (`YYYY-MM-DD`), including when the test stream falls on the preceding day. Dry runs still read ChMeetings but do not change YouTube, Short.io or date files. They do not need Google credentials.

## Committed dates

`LATEST` contains the latest successfully processed **event date**, `yyyyMMdd`, and starts empty until the first successful run. It never moves backward. `PREVIOUS` retains the preceding latest date. `STREAM_DATES.json` retains successful dates per profile so that preparing multiple events ahead does not lose the previous-event lookup.

Publication finds the preceding recorded event date for that profile, finds its YouTube broadcast, and demotes it to unlisted after updating Short.io. It falls back to `LATEST`/`PREVIOUS` when importing existing state. On migration, seed `LATEST` with the previous event date if its broadcast should be demoted on the first publication. With no recorded previous date, demotion is skipped.

Date-based lookup requires at most one matching broadcast per profile per date; ambiguous matches fail rather than selecting arbitrarily. Existing broadcast matching uses profile title prefix and schedule; rescheduling an already-created occurrence is not automatically reconciled.

The creation workflow commits date changes using `GITHUB_TOKEN` (`contents: write`) on the default branch. Repository rules must permit the bot to push. Regular successful events generate repository activity; an extended period without new events does not generate keepalive commits. A disabled schedule must be re-enabled manually.

Run `npm ci` then `npm test`. API operations require a configured account; tests use mocked ChMeetings responses.

## Manual creation and publication handoff

In Actions, select **Create event YouTube broadcasts → Run workflow**. Choose a profile, optionally enter an event date, and disable `dry_run` to create streams. Dry runs remain the manual default.

After a successful real creation on the default branch, the creation workflow commits and pushes date changes, then explicitly dispatches the publication workflow with the selected profile. It dispatches even if dates did not change, so retries can still check publication. The publication check uses its normal date window; a manually chosen future creation date does not force early publication.

Only creation commits state. Publication has read-only repository permissions and retains its hourly schedule and manual trigger so a prepared stream can become eligible later without another date commit. No PAT is needed: creation has `actions: write` to dispatch publication with `GITHUB_TOKEN`. GitHub does not trigger `push` workflows for pushes made with this token.
