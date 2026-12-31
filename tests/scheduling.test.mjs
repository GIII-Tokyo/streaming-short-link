import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Exercise the scheduling helpers directly without API credentials or dependencies.
const source = await readFile(new URL('../scripts/create-weekly-broadcast.mjs', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('function localDate('), source.indexOf('await writeGitHubOutputs(results);'));
const dateHelpers = source.slice(source.indexOf('function addDaysToIsoDate('), source.indexOf('function formatIndonesianDate('));
function context(mode, data) {
  const calls = [];
  const sandbox = {
    Date, Intl, URL, URLSearchParams, Map, Set, AbortSignal,
    runtime: { timeZone: 'Asia/Tokyo', targetDateInput: '2027-01-03', processMode: mode },
    today: '2026-12-31', now: new Date('2026-12-31T00:00:00Z'),
    process: { env: { CHMEETINGS_API_KEY: 'fake' } },
    readNamedEnvironmentVariable: () => '[123]',
    fetch: async url => { calls.push(String(url)); return { ok: true, json: async () => ({ data }) }; },
  };
  vm.createContext(sandbox);
  vm.runInContext(functions + dateHelpers, sandbox);
  return { sandbox, calls };
}
const profile = { durationMinutes: 30, eventSource: {
  eventIdsVariable: 'IDS', startOffsetMinutes: -45, createDaysBefore: 6, publishDaysBefore: 1,
} };
test('test stream is 45 minutes before occurrence; pagination request uses parent ID', async () => {
  const { sandbox, calls } = context('create-only', [{ start: '2027-01-03T10:00:00', end: '2027-01-03T12:00:00' }]);
  const [result] = await sandbox.loadOccurrences(profile);
  assert.equal(result.start, '2027-01-03T00:15:00.000Z');
  assert.equal(result.end, '2027-01-03T00:45:00.000Z');
  assert.match(calls[0], /events\/123\/occurrences/);
});
test('main broadcast uses event start and end; publish selects nearest occurrence', async () => {
  const { sandbox } = context('publish', [
    { start: '2027-01-03T18:00:00', end: '2027-01-03T20:00:00' },
    { start: '2027-01-03T10:00:00', end: '2027-01-03T12:00:00' },
  ]);
  const result = await sandbox.loadOccurrences({ ...profile, eventSource: { ...profile.eventSource, startOffsetMinutes: 0 } });
  assert.equal(result.length, 1);
  assert.equal(result[0].start, '2027-01-03T01:00:00.000Z');
  assert.equal(result[0].end, '2027-01-03T03:00:00.000Z');
});
test('offset can cross midnight while retaining event date', async () => {
  const { sandbox } = context('create-only', [{ start: '2027-01-03T00:15:00', end: '2027-01-03T01:00:00' }]);
  const [result] = await sandbox.loadOccurrences(profile);
  assert.equal(result.start, '2027-01-02T14:30:00.000Z');
  assert.equal(result.eventDate, '2027-01-03');
});
test('malformed occurrence fails without creating anything', async () => {
  const { sandbox } = context('create-only', [{ start: null, end: null }]);
  await assert.rejects(sandbox.loadOccurrences(profile), /Expected ChMeetings/);
});
