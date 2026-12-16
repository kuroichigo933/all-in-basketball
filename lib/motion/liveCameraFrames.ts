// Separate the media clock from render and inference timing. Keep the browser
// preview on the original track and consume, at most, two queued frames.
type Processor = new (options: { track: MediaStreamTrack; maxBufferSize: number }) =>
  { readable: ReadableStream<VideoFrame> };

export class LiveFrameClock {
  private origin?: number;
  private previous = -1;
  private lastPose = -Infinity;
  private sampled = false;

  next(timestampUs: number, elapsedMs: number) {
    if (!Number.isFinite(timestampUs)) return null;
    const source = timestampUs / 1000;
    this.origin ??= source - elapsedMs;
    const timeMs = Math.round(source - this.origin);
    const age = elapsedMs - timeMs;
    if (timeMs <= this.previous || age > 100 || age < -50) return null;
    this.previous = timeMs;
    const delta = timeMs - this.lastPose;
    if (delta >= 60) {
      this.lastPose = timeMs;
      this.sampled = false;
      return { timeMs, kind: "pose" as const };
    }
    if (delta < 20 || this.sampled) return null;
    this.sampled = true;
    return { timeMs, kind: "marker" as const };
  }
}

/** Drive the video-element fallback from newly presented media rather than
 * the display refresh rate. Keep the same pose/marker clock as the reader. */
export function readPreviewFrames(video: HTMLVideoElement, onFrame: (timestampUs: number) => void) {
  if (typeof video.requestVideoFrameCallback !== "function") return null;
  let handle: number | null = null;
  let active = true;
  function next(_now: number, frame: VideoFrameCallbackMetadata) {
    if (!active) return;
    try {
      // Subscribe before synchronous inference. Registering afterwards
      // loses the marker frame when a model pass spans one presentation.
      handle = video.requestVideoFrameCallback(next);
      onFrame(frame.mediaTime * 1_000_000);
    } catch (error) {
      stop();
      console.warn("[AI tracker] Reverting to animation-frame sampling", error);
    }
  }
  function stop() {
    active = false;
    if (handle !== null) video.cancelVideoFrameCallback(handle);
    handle = null;
  }
  try { handle = video.requestVideoFrameCallback(next); }
  catch { return null; }
  return stop;
}

export function readLiveFrames(track: MediaStreamTrack, onFrame: (frame: VideoFrame) => void) {
  const Processor = (globalThis as { MediaStreamTrackProcessor?: Processor }).MediaStreamTrackProcessor;
  if (!Processor) return null;
  let reader: ReadableStreamDefaultReader<VideoFrame>;
  try {
    reader = new Processor({ track, maxBufferSize: 2 }).readable.getReader();
  } catch { return null; }
  let active = true;
  function stop() {
    if (!active) return;
    active = false;
    void reader.cancel().catch(() => {});
  }
  async function pump() {
    try {
      while (active) {
        const { done, value } = await reader.read();
        if (done) return;
        try { if (active) onFrame(value); }
        finally { value.close(); }
      }
    } catch (error) {
      if (active) console.warn("[AI tracker] Reverting to video sampling", error);
    } finally {
      stop();
      reader.releaseLock();
    }
  }
  void pump();
  return stop;
}
