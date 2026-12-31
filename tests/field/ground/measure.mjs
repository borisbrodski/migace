#!/usr/bin/env node
/**
 * measure.mjs — reads a JSON-lines record of HTTP requests and prints the numbers.
 *
 * Usage:
 *   node measure.mjs <record.jsonl> [--from <ms|ISO>] [--to <ms|ISO>]
 *
 * The record format: one JSON object per line, with at least:
 *   start    — when the request started (ms since epoch or ISO 8601)
 *   duration — how long it took in ms (number or null)
 *   kind     — "read" or "write"
 *   endpoint — the path, e.g. "/books/1"
 *   result   — HTTP status (number) or error string (e.g. "connect refused", "timeout")
 *
 * A request fails when the status is 500 or above, or when result is a string.
 *
 * What it prints:
 *   - the window (from/to, total ms)
 *   - number of requests
 *   - share failed (%)
 *   - p50, p95, p99 of the duration (successful requests only)
 *   - the longest stretch without a successful write, measured by the time
 *     when a write was answered (start + duration), not by the time when it
 *     started; a standstill of the application therefore shows up here
 */

import fs from 'node:fs';

const args = process.argv.slice(2);
if (args.length < 1 || args[0].startsWith('--')) {
  console.error('Usage: node measure.mjs <record.jsonl> [--from <ms|ISO>] [--to <ms|ISO>]');
  process.exit(1);
}

const recordPath = args[0];
let from = null;
let to = null;

// Parse --from and --to
for (let i = 1; i < args.length; i++) {
  if (args[i] === '--from' && args[i + 1]) {
    from = args[++i];
  } else if (args[i] === '--to' && args[i + 1]) {
    to = args[++i];
  }
}

// Parse a time value: either ms since epoch or ISO 8601
function parseTime(s) {
  if (typeof s === 'number') return s;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  return new Date(s).getTime();
}

// Parse the record
const lines = fs.readFileSync(recordPath, 'utf-8').split('\n').filter(line => line.trim());
const records = [];
for (let i = 0; i < lines.length; i++) {
  try {
    const rec = JSON.parse(lines[i]);
    rec.startMs = parseTime(rec.start);
    records.push(rec);
  } catch (e) {
    console.error(`Line ${i + 1}: invalid JSON: ${e.message}`);
    process.exit(1);
  }
}

if (records.length === 0) {
  console.error('No records in the file.');
  process.exit(1);
}

// Sort by start time
records.sort((a, b) => a.startMs - b.startMs);

// Determine window bounds: use --from/--to when given, otherwise use record times
const windowStart = from ? parseTime(from) : records[0].startMs;
const windowEnd = to ? parseTime(to) : records[records.length - 1].startMs + (records[records.length - 1].duration || 0);
const windowed = records.filter(r => r.startMs >= windowStart && r.startMs <= windowEnd);

// Count failures
function isFailed(rec) {
  return typeof rec.result === 'string' || (typeof rec.result === 'number' && rec.result >= 500);
}

const failed = windowed.filter(isFailed);
const failedShare = windowed.length > 0 ? (failed.length / windowed.length) * 100 : 0;

// Durations of successful requests
const durations = windowed.filter(r => !isFailed(r) && r.duration != null).map(r => r.duration);
durations.sort((a, b) => a - b);

function percentile(arr, p) {
  if (arr.length === 0) return null;
  const idx = Math.ceil((p / 100) * arr.length) - 1;
  return arr[Math.max(0, idx)];
}

const p50 = percentile(durations, 50);
const p95 = percentile(durations, 95);
const p99 = percentile(durations, 99);

// Longest stretch without a successful write.
// The gap goes by the time when a write was answered (start + duration), not by
// the time when it started: a request that is planned during a standstill of the
// application carries a planned start inside the standstill, but its answer comes
// only after it. The stretch from the beginning of the window to the first answer
// and from the last answer to the end of the window counts too.
const successfulWrites = windowed
  .filter(r => r.kind === 'write' && !isFailed(r) && r.duration != null)
  .map(r => r.startMs + r.duration)
  .sort((a, b) => a - b);

let longestGap = 0;
let gapStart = windowStart;
let gapEnd = windowEnd;

if (successfulWrites.length === 0) {
  // No successful writes at all: the gap is the whole window
  longestGap = windowEnd - windowStart;
  gapStart = windowStart;
  gapEnd = windowEnd;
} else {
  // From window start to first successful write
  const firstGap = successfulWrites[0] - windowStart;
  if (firstGap > longestGap) {
    longestGap = firstGap;
    gapStart = windowStart;
    gapEnd = successfulWrites[0];
  }

  // Between successful writes
  for (let i = 0; i < successfulWrites.length - 1; i++) {
    const gap = successfulWrites[i + 1] - successfulWrites[i];
    if (gap > longestGap) {
      longestGap = gap;
      gapStart = successfulWrites[i];
      gapEnd = successfulWrites[i + 1];
    }
  }

  // From last successful write to window end
  const lastGap = windowEnd - successfulWrites[successfulWrites.length - 1];
  if (lastGap > longestGap) {
    longestGap = lastGap;
    gapStart = successfulWrites[successfulWrites.length - 1];
    gapEnd = windowEnd;
  }
}

// Print the numbers
console.log(`window: ${new Date(windowStart).toISOString()} to ${new Date(windowEnd).toISOString()} (${windowEnd - windowStart} ms)`);
console.log(`requests: ${windowed.length}`);
if (windowed.length > 0) {
  console.log(`failed: ${failed.length} (${failedShare.toFixed(1)}%)`);
} else {
  console.log(`failed: no requests`);
}
if (p50 !== null) {
  console.log(`p50: ${p50} ms`);
  console.log(`p95: ${p95} ms`);
  console.log(`p99: ${p99} ms`);
} else {
  console.log(`p50: none`);
  console.log(`p95: none`);
  console.log(`p99: none`);
}
if (longestGap > 0) {
  console.log(`longest stretch without a successful write: ${longestGap} ms (between ${new Date(gapStart).toISOString()} and ${new Date(gapEnd).toISOString()})`);
} else {
  console.log(`longest stretch without a successful write: no gap (writes were frequent or continuous)`);
}
