import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Exercise the scheduling helpers directly without API credentials or dependencies.
const source = await readFile(new URL('../scripts/manage-event-broadcasts.mjs', import.meta.url), 'utf8');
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

test('automatic creation includes day six but excludes day seven', async () => {
  const { sandbox, calls } = context('create-only', [
    { start: '2027-01-06T10:15:00', end: '2027-01-06T13:00:00' },
    { start: '2027-01-07T10:15:00', end: '2027-01-07T13:00:00' },
  ]);
  sandbox.runtime.targetDateInput = '';
  const result = await sandbox.loadOccurrences(profile);
  assert.equal(result.length, 1);
  assert.equal(result[0].eventDate, '2027-01-06');
  assert.equal(new URL(calls[0]).searchParams.get('to'), '2027-01-06');
});

test('automatic publication waits until event date minus one day', async () => {
  const occurrence = [{ start: '2027-01-03T10:15:00', end: '2027-01-03T13:00:00' }];
  const { sandbox } = context('publish', occurrence);
  sandbox.runtime.targetDateInput = '';
  sandbox.today = '2027-01-01';
  sandbox.now = new Date('2027-01-01T00:00:00Z');
  assert.equal((await sandbox.loadOccurrences(profile)).length, 0);
  sandbox.today = '2027-01-02';
  sandbox.now = new Date('2027-01-02T00:00:00Z');
  assert.equal((await sandbox.loadOccurrences(profile)).length, 1);
  // A missed day-minus-one run can catch up before the stream starts.
  sandbox.today = '2027-01-03';
  sandbox.now = new Date('2027-01-02T15:00:00Z');
  assert.equal((await sandbox.loadOccurrences(profile)).length, 1);
});
