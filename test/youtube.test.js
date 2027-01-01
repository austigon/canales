import test from "node:test";
import assert from "node:assert/strict";
import { parseLink, playerResponse, readPlayer } from "../youtube.js";

const ID = "4t4AQ15yj1M";
const WATCH = `https://www.youtube.com/watch?v=${ID}`;

test("video links", () => {
  for (const link of [WATCH, `youtube.com/watch?v=${ID}&t=5`, ` https://youtu.be/${ID}?si=x `,
    `https://m.youtube.com/live/${ID}?feature=share`, `https://www.youtube.com/embed/${ID}`]) {
    assert.deepEqual(parseLink(link), { page: WATCH, channel: false }, link);
  }
});

test("channel links", () => {
  for (const link of ["https://www.youtube.com/@NASA", "youtube.com/@NASA/live", "https://www.youtube.com/@NASA/streams"]) {
    assert.deepEqual(parseLink(link), { page: "https://www.youtube.com/@NASA/live", channel: true }, link);
  }
});

test("bad links", () => {
  for (const link of ["", "hello there", "https://", "ftp://youtube.com/watch?v=" + ID, "https://vimeo.com/1",
    "https://youtube.com.evil.com/watch?v=" + ID, "https://www.youtube.com/watch?v=short", "https://www.youtube.com/watch",
    "https://www.youtube.com/", "https://www.youtube.com/playlist?list=PL1"]) {
    assert.ok(parseLink(link).error, link);
  }
});

test("player JSON with braces and quotes in strings", () => {
  const data = { a: 'x } " {', b: { c: 1 } };
  assert.deepEqual(playerResponse(`var ytInitialPlayerResponse = ${JSON.stringify(data)};var x = {};`), data);
  assert.equal(playerResponse("<html></html>"), null);
});

const player = (live, video = {}, play = {}) => ({
  videoDetails: { videoId: ID, title: "T", author: "A", ...video },
  playabilityStatus: { status: "OK", playableInEmbed: true, ...play },
  microformat: { playerMicroformatRenderer: live === null ? {} : { liveBroadcastDetails: { isLiveNow: live } } },
});

test("live or not", () => {
  assert.deepEqual(readPlayer(player(true)), { status: "live", id: ID, title: "T", channel: "A" });
  assert.match(readPlayer(player(false, { isLiveContent: true })).message, /ended/);
  assert.match(readPlayer(player(false, { isLiveContent: true, isUpcoming: true })).message, /started/);
  assert.match(readPlayer(player(null)).message, /regular video/);
  assert.match(readPlayer(player(true, {}, { playableInEmbed: false })).message, /other sites/);
  assert.equal(readPlayer(null, true).status, "not-live");
  assert.equal(readPlayer(null, false).status, "unknown");
});
