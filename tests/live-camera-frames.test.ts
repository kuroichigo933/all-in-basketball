import assert from "node:assert/strict";
import test from "node:test";
import { LiveFrameClock, readLiveFrames, readPreviewFrames } from "../lib/motion/liveCameraFrames.ts";

test("preview fallback uses media time, ignores repeated presentations and cancels its next callback", () => {
  let callback: VideoFrameRequestCallback;
  let requests = 0;
  const cancelled: number[] = [];
  const video = {
    requestVideoFrameCallback(next: VideoFrameRequestCallback) { callback = next; return requests++; },
    cancelVideoFrameCallback(id: number) { cancelled.push(id); },
  } as HTMLVideoElement;
  const clock = new LiveFrameClock();
  const samples: string[] = [];
  let callbacks = 0;
  const stop = readPreviewFrames(video, timestamp => {
    callbacks++;
    assert.equal(requests, callbacks + 1, "subscribe before synchronous inference");
    const result = clock.next(timestamp, requests * 22);
    if (result) samples.push(result.kind);
  });
  for (const mediaTime of [4, 4, 4.033, 4.067]) callback!(0, { mediaTime } as VideoFrameCallbackMetadata);
  stop?.();
  stop?.();
  callback!(0, { mediaTime: 4.1 } as VideoFrameCallbackMetadata);
  assert.deepEqual(samples, ["pose", "marker", "pose"]);
  assert.deepEqual(cancelled, [4]);
  assert.equal(requests, 5);
  assert.equal(readPreviewFrames({} as HTMLVideoElement, () => {}), null);
});

test("camera timestamps, not delayed callbacks, place the ball between poses", () => {
  const clock = new LiveFrameClock();
  assert.deepEqual(clock.next(7000000, 12), { kind: "pose", timeMs: 12 });
  assert.deepEqual(clock.next(7033333, 77), { kind: "marker", timeMs: 45 });
  assert.equal(clock.next(7033333, 78), null);
  assert.equal(clock.next(7000000, 79), null);
  assert.deepEqual(clock.next(7066666, 80), { kind: "pose", timeMs: 79 });
  assert.deepEqual(clock.next(7166666, 180), { kind: "pose", timeMs: 179 });
});

test("fast cameras get one marker per full pass; stale and invalid frames are dropped", () => {
  const clock = new LiveFrameClock();
  assert.equal(clock.next(NaN, 0), null);
  assert.equal(clock.next(0, 0)?.kind, "pose");
  assert.equal(clock.next(16667, 17), null);
  assert.equal(clock.next(33333, 34)?.kind, "marker");
  assert.equal(clock.next(50000, 50), null);
  assert.equal(clock.next(66667, 200), null);
  assert.equal(clock.next(5000000, 201), null);
  assert.equal(clock.next(200000, 205)?.kind, "pose");
});

test("camera reader closes every delivered frame and stops without stopping the preview", async () => {
  let closed = 0;
  let cancelled = 0;
  let reads = 0;
  const scope = globalThis as { MediaStreamTrackProcessor?: unknown };
  const original = scope.MediaStreamTrackProcessor;
  try {
    delete scope.MediaStreamTrackProcessor;
    const track = {} as MediaStreamTrack;
    assert.equal(readLiveFrames(track, () => {}), null);
    scope.MediaStreamTrackProcessor = class {
      readable = new ReadableStream({
        start(controller) { controller.enqueue({ close() { closed++; } }); },
        cancel() { cancelled++; },
      });
    };
    const stop = readLiveFrames(track, () => { reads++; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(stop);
    stop();
    stop();
    assert.equal(reads, 1);
    assert.equal(closed, 1);
    assert.equal(cancelled, 1);
  } finally {
    if (original === undefined) delete scope.MediaStreamTrackProcessor;
    else scope.MediaStreamTrackProcessor = original;
  }
});

test("stopping inside inference closes the current frame and prevents another read", async () => {
  const scope = globalThis as { MediaStreamTrackProcessor?: unknown };
  const original = scope.MediaStreamTrackProcessor;
  let processed = 0;
  const closed: number[] = [];
  try {
    scope.MediaStreamTrackProcessor = class {
      readable = new ReadableStream({
        start(controller) {
          for (const i of [1, 2]) controller.enqueue({ close() { closed.push(i); } });
        },
      });
    };
    const stop = readLiveFrames({} as MediaStreamTrack, () => {
      processed++;
      stop?.();
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(processed, 1);
    assert.deepEqual(closed, [1]);
  } finally {
    if (original === undefined) delete scope.MediaStreamTrackProcessor;
    else scope.MediaStreamTrackProcessor = original;
  }
});
