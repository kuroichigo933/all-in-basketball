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

async def main():
    async with async_playwright() as playwright:
        diagnostics = {"consoleErrors": [], "pageErrors": [], "failedRequests": []}
        browser = await playwright.chromium.launch(
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            headless=True,
            args=["--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={VIDEO}"],
        )
        context = await browser.new_context(permissions=["camera"])
        page = await context.new_page()
        page.on("console", lambda message: diagnostics["consoleErrors"].append(message.text) if message.type == "error" else None)
        page.on("pageerror", lambda error: diagnostics["pageErrors"].append(str(error)))
        page.on("requestfailed", lambda request: diagnostics["failedRequests"].append({"url": request.url, "failure": request.failure}))
        await page.goto(f"{os.environ.get('LIVE_CAMERA_BASE_URL', 'http://127.0.0.1:3000')}/validation-runner", wait_until="domcontentloaded", timeout=60_000)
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
        await page.wait_for_timeout(10_000)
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
        moves = payload["result"]["moves"]
        assert all(m["endMs"] <= m["emittedAtMs"] for m in moves)
        counts = await page.get_by_role("heading", name="Repetitions").locator("..").locator("strong").all_inner_texts()
        assert [int(value) for value in counts] == [sum(m["move"] == name for m in moves)
            for name in ["crossover", "between-the-legs", "behind-the-back"]], "Camera counters disagree with export"
        assert not diagnostics["pageErrors"], diagnostics
        assert not any("live frame failed" in line for line in diagnostics["consoleErrors"]), diagnostics
        if EXPORT_PATH:
            await download.save_as(EXPORT_PATH)
        stopped = True
        print(json.dumps({"trackingBeforeExpandedView": before_expanded_tracking, "trackingDuringExpandedView": expanded_tracking, "tracking": tracking, "repetitions": repetitions, "events": events, "videoTimes": {"beforeExpanded": before_expanded_time, "expanded": expanded_time, "final": final_time}, "export": str(EXPORT_PATH) if EXPORT_PATH else None, "diagnostics": diagnostics, "cameraStopped": stopped}, indent=2))
        await browser.close()

asyncio.run(main())
