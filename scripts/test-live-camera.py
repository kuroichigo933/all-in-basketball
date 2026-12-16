import asyncio
import json
import os
import re
import sys
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
VIDEO = (Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "validation" / "local" / "fake-camera.y4m").resolve()
EXPORT_PATH = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else None
MIN_STREAM_SECONDS = float(os.environ.get("LIVE_CAMERA_MIN_SECONDS", "0"))
INDEXED = os.environ.get("LIVE_CAMERA_INDEXED") == "1"
OVERLAY_AUDIT = os.environ.get("LIVE_CAMERA_OVERLAY_AUDIT") == "1"
CANDIDATES = os.environ.get("LIVE_CAMERA_CANDIDATES") == "1"
VIDEO_ONLY = os.environ.get("LIVE_CAMERA_VIDEO_ONLY") == "1"
ANIMATION_ONLY = os.environ.get("LIVE_CAMERA_ANIMATION_ONLY") == "1"
CPU_SLOWDOWN = float(os.environ.get("LIVE_CAMERA_CPU_SLOWDOWN", "1"))

async def main():
    if OVERLAY_AUDIT and (not INDEXED or not EXPORT_PATH):
        raise ValueError("Overlay audit requires an indexed webcam and a session export.")
    async with async_playwright() as playwright:
        diagnostics = {"consoleErrors": [], "pageErrors": [], "failedRequests": []}
        browser = await playwright.chromium.launch(
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            headless=True,
            args=["--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={VIDEO}"],
        )
        context = await browser.new_context(permissions=["camera"])
        page = await context.new_page()
        if VIDEO_ONLY or ANIMATION_ONLY:
            await page.add_init_script("delete window.MediaStreamTrackProcessor;")
        if ANIMATION_ONLY:
            await page.add_init_script("delete HTMLVideoElement.prototype.requestVideoFrameCallback;")
        if CPU_SLOWDOWN > 1:
            cdp = await context.new_cdp_session(page)
            await cdp.send("Emulation.setCPUThrottlingRate", {"rate": CPU_SLOWDOWN})
        if INDEXED:
            # Test-only 13-bit frame index in the top four rows of the Y4M.
            # Read it from the existing vision canvas without another video draw.
            await page.add_init_script("""
                const read = CanvasRenderingContext2D.prototype.getImageData;
                window.validationFrames = [];
                window.previewFrames = [];
                CanvasRenderingContext2D.prototype.getImageData = function(...args) {
                    const image = read.apply(this, args);
                    if (image.width === 320 && image.height > 2 && !this.canvas.dataset.displayOnly) {
                        const width = document.querySelector('video').videoWidth;
                        const y = Math.floor(2*320/width);
                        let id = 0;
                        for (let bit = 0; bit < 13; ++bit) {
                            const x = Math.floor((bit*4+2)*320/width);
                            if (image.data[(y*320+x)*4] > 128) id += 1 << bit;
                        }
                        const samples = this.canvas.dataset.ballPreview ? window.previewFrames : window.validationFrames;
                        samples.push([performance.now(), id-1]);
                    }
                    return image;
                };
            """)
        if OVERLAY_AUDIT:
            # Pair the last circle drawn with the video element's current
            # pixels at animation ticks. Do not infer alignment from the
            # timestamp of the frame originally passed to the detector.
            await page.add_init_script("""
                window.overlayFrames = [];
                const proto = CanvasRenderingContext2D.prototype;
                const arc = proto.arc, clear = proto.clearRect;
                let marker = null, previous = -1;
                proto.clearRect = function(...args) {
                    if (this.canvas.dataset.trackingOverlay) marker = null;
                    return clear.apply(this, args);
                };
                proto.arc = function(x, y, radius, ...args) {
                    if (this.canvas.dataset.trackingOverlay && radius === 14) {
                        marker = {x:x/this.canvas.width, y:y/this.canvas.height};
                    }
                    return arc.call(this, x, y, radius, ...args);
                };
                const stamp = document.createElement('canvas');
                stamp.width = 52; stamp.height = 4;
                const ctx = stamp.getContext('2d', {willReadFrequently:true});
                function inspect() {
                    requestAnimationFrame(inspect);
                    const video = document.querySelector('video');
                    if (!video?.srcObject || video.paused || video.readyState < 2 ||
                        !document.querySelector('canvas[data-tracking-overlay="on"]')) return;
                    ctx.drawImage(video, 0,0,52,4, 0,0,52,4);
                    const row = ctx.getImageData(0,2,52,1).data;
                    let n = 0;
                    for (let bit=0; bit<13; ++bit) if (row[4*(bit*4+2)] > 128) n += 1 << bit;
                    if (n-1 <= previous) return;
                    previous = n-1;
                    window.overlayFrames.push([previous,marker]);
                }
                requestAnimationFrame(inspect);
            """)
        page.on("console", lambda message: diagnostics["consoleErrors"].append(message.text) if message.type == "error" else None)
        page.on("pageerror", lambda error: diagnostics["pageErrors"].append(str(error)))
        page.on("requestfailed", lambda request: diagnostics["failedRequests"].append({"url": request.url, "failure": request.failure}))
        runner = f"{os.environ.get('LIVE_CAMERA_BASE_URL', 'http://127.0.0.1:3000')}/validation-runner"
        await page.goto(runner + ("?candidates=1" if CANDIDATES else ""), wait_until="domcontentloaded", timeout=60_000)
        await page.wait_for_timeout(2_000)
        await page.get_by_role("button", name="Start front camera").click()
        try:
            await page.get_by_text("Live tracking active", exact=False).wait_for(timeout=120_000)
        except Exception:
            status_text = await page.locator("body").inner_text()
            print(json.dumps({"startupFailed": True, "status": status_text[-2_000:], "diagnostics": diagnostics}, indent=2))
            raise
        await page.wait_for_timeout(7_000)
        before_expanded_time = await page.locator("video").evaluate("video => video.currentTime")
        before_expanded_tracking = await page.get_by_role("heading", name="Tracking confidence").locator("..").inner_text()
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.get_by_role("button", name="Full screen").click()
        await page.wait_for_timeout(500)
        preview = page.locator("video").locator("..")
        for width, height in [(390, 844), (844, 390)]:
            await page.set_viewport_size({"width": width, "height": height})
            await page.wait_for_timeout(300)
            rect = await preview.bounding_box()
            assert rect and abs(rect["x"]) < 1 and abs(rect["y"]) < 1, rect
            assert abs(rect["width"] - width) < 1 and abs(rect["height"] - height) < 1, rect
            hud = page.get_by_test_id("tracking-hud")
            assert await hud.is_visible() and "Pose" in await hud.inner_text(), "Missing live overlay"
            assert await page.locator("video").evaluate("video => video.srcObject.active && !video.paused")
        await page.locator("video").evaluate("video => video.pause()")
        await page.evaluate("window.dispatchEvent(new Event('pageshow'))")
        await page.wait_for_timeout(8_000)
        expanded_time = await page.locator("video").evaluate("video => video.currentTime")
        expanded_tracking = await page.get_by_role("heading", name="Tracking confidence").locator("..").inner_text()
        await page.get_by_role("button", name="Exit full screen").last.click()
        await page.set_viewport_size({"width": 1280, "height": 720})
        if INDEXED:
            overlay = page.get_by_role("checkbox", name="Debug overlay")
            await overlay.uncheck()
            hidden_from = await page.evaluate("window.previewFrames.length")
            await page.wait_for_timeout(3_000)
            hidden_until = await page.evaluate("window.previewFrames.length")
            await overlay.check()
            assert hidden_until > hidden_from, "Ball sampling stopped while overlay was off."
        await page.wait_for_timeout(10_000)
        if MIN_STREAM_SECONDS > 0:
            # For full-length camera replays, wait for the stream clock, not
            # just the Playwright wall clock. Pad the fixture to avoid looping.
            await page.wait_for_function(
                "t => document.querySelector('video').currentTime >= t",
                arg=MIN_STREAM_SECONDS, timeout=int((MIN_STREAM_SECONDS + 15) * 1000),
            )
        final_time = await page.locator("video").evaluate("video => video.currentTime")
        tracking = await page.get_by_role("heading", name="Tracking confidence").locator("..").inner_text()
        repetitions = await page.get_by_role("heading", name="Repetitions").locator("..").inner_text()
        events = await page.get_by_role("heading", name="Recent moves").locator("..").inner_text()
        assert expanded_time > before_expanded_time + 5, "Camera video time did not advance in expanded view."
        assert final_time > expanded_time + 7, "Camera video time did not advance after leaving expanded view."
        before_samples = re.search(r"Samples\s+(\d+)", before_expanded_tracking)
        expanded_samples = re.search(r"Samples\s+(\d+)", expanded_tracking)
        final_samples = re.search(r"Samples\s+(\d+)", tracking)
        assert before_samples and expanded_samples and int(expanded_samples.group(1)) > int(before_samples.group(1)), \
            "Live inference did not advance while the camera was expanded."
        assert expanded_samples and final_samples and int(final_samples.group(1)) > int(expanded_samples.group(1)), \
            "Live inference did not resume after leaving the expanded camera."
        assert "in and out" not in events.lower() and "hesitation" not in events.lower(), "Unsupported live move reached the event feed."
        measured_match = re.search(r"Measured ball frames\s+(\d+)%", tracking)
        samples_match = re.search(r"Samples\s+(\d+)", tracking)
        if not measured_match or int(measured_match.group(1)) == 0:
            print(json.dumps({"trackingDuringExpandedView": expanded_tracking, "tracking": tracking, "repetitions": repetitions, "events": events, "diagnostics": diagnostics}, indent=2))
        assert measured_match and int(measured_match.group(1)) > 0, "No measured ball frames were reported."
        assert samples_match and int(samples_match.group(1)) > 0, "No live inference samples were reported."
        await page.get_by_role("button", name="Stop camera").click()
        await page.get_by_text("Camera stopped.").wait_for(timeout=10_000)
        assert await page.locator("video").evaluate("video => !video.srcObject")
        async with page.expect_download() as download_info:
            await page.get_by_role("button", name="Export live observations").click()
        download = await download_info.value
        payload = json.loads(Path(await download.path()).read_text(encoding="utf-8"))
        assert all(("ballCandidates" in o) == CANDIDATES for o in payload["observations"]), "Unexpected candidate export mode"
        moves = payload["result"]["moves"]
        paths = payload["runtime"]["cameraSamples"]
        print("camera samples", paths)
        assert sum(paths.values()) == len(payload["observations"])
        if VIDEO_ONLY or ANIMATION_ONLY:
            assert paths["timestamped"] == 0
        assert all(m["endMs"] <= m["emittedAtMs"] for m in moves)
        counts = await page.get_by_role("heading", name="Repetitions").locator("..").locator("strong").all_inner_texts()
        assert [int(value) for value in counts] == [sum(m["move"] == name for m in moves)
            for name in ["crossover", "between-the-legs", "behind-the-back"]], "Camera counters disagree with export"
        assert not diagnostics["pageErrors"], diagnostics
        assert not any("live frame failed" in line or "marker refresh failed" in line for line in diagnostics["consoleErrors"]), diagnostics
        if EXPORT_PATH:
            await download.save_as(EXPORT_PATH)
            if OVERLAY_AUDIT:
                overlay_frames = await page.evaluate("window.overlayFrames")
                assert any(marker for _, marker in overlay_frames), "No ball overlay drawn"
                EXPORT_PATH.with_suffix(".overlay.json").write_text(json.dumps(overlay_frames), encoding="utf-8")
                print("overlay frames", len(overlay_frames))
            if INDEXED:
                samples = await page.evaluate("window.validationFrames")
                print("indexed frames", len(samples), samples[:3], samples[-3:], flush=True)
                EXPORT_PATH.with_suffix(".frames.json").write_text(json.dumps(samples), encoding="utf-8")
                preview = await page.evaluate("window.previewFrames")
                full_ids = {f for _, f in samples}
                reused = sum(f in full_ids for _, f in preview)
                print("marker frames reused across full passes", reused)
                if not paths["videoElement"]:
                    assert not reused, "Reused camera frame"
                elif VIDEO_ONLY and not ANIMATION_ONLY:
                    # The video element may advance between the callback and drawImage.
                    # Report even a single repeat, but catch systematic resampling
                    # separately from the direct reader's strict no-reuse contract.
                    assert preview and reused / len(preview) < 0.01, "Frequent video callback frame reuse"
                assert len(preview) == len(payload.get("previewSamples", [])), "Preview and sampled frame counts disagree"
                # Preserve the actual attempted frames even if a detector
                # regression leaves every marker empty. Do not infer indices.
                if preview:
                    print("preview samples", len(preview), "updates", sum(bool(item["ball"]) for item in payload["previewSamples"]))
                    EXPORT_PATH.with_suffix(".preview.json").write_text(json.dumps(preview), encoding="utf-8")
                history = {o["intermediateBall"]["timeMs"] for o in payload["observations"] if "intermediateBall" in o}
                assert any(s["timeMs"] in history for s in payload["previewSamples"][hidden_from:hidden_until]
                           if s["ball"]), "No intermediate readings reached the move history while overlay was off."
        stopped = True
        print(json.dumps({"trackingBeforeExpandedView": before_expanded_tracking, "trackingDuringExpandedView": expanded_tracking, "tracking": tracking, "repetitions": repetitions, "events": events, "videoTimes": {"beforeExpanded": before_expanded_time, "expanded": expanded_time, "final": final_time}, "export": str(EXPORT_PATH) if EXPORT_PATH else None, "diagnostics": diagnostics, "cameraStopped": stopped}, indent=2))
        await browser.close()

asyncio.run(main())
