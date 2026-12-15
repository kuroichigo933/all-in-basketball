import asyncio
import json
import os
import sys
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
VIDEOS = ROOT / "validation" / "local" / "videos"
DEFAULT_OUTPUT = ROOT / "validation" / "observations"
LOCAL_ROOT = (ROOT / "validation" / "local").resolve()

def option(name):
    if name not in sys.argv:
        return None
    index = sys.argv.index(name)
    if index + 1 >= len(sys.argv):
        raise ValueError(f"{name} requires a value")
    return sys.argv[index + 1]

output_option = option("--output-dir")
OUTPUT = Path(output_option).resolve() if output_option else DEFAULT_OUTPUT
if output_option and not OUTPUT.is_relative_to(LOCAL_ROOT):
    raise ValueError("Custom observation output must stay under validation/local/")
video_root_option = option("--video-root")
VIDEO_ROOT = Path(video_root_option).resolve() if video_root_option else VIDEOS
if video_root_option and not VIDEO_ROOT.is_relative_to(LOCAL_ROOT):
    raise ValueError("Custom video root must stay under validation/local/")
FORCE = "--force" in sys.argv
value_indexes = set()
for value_option in ("--output-dir", "--video-root"):
    if value_option in sys.argv:
        value_indexes.add(sys.argv.index(value_option) + 1)
FILTERS = {argument for index, argument in enumerate(sys.argv[1:], start=1)
           if not argument.startswith("--") and index not in value_indexes}
BASE_URL = os.environ.get("VALIDATION_BASE_URL", "http://127.0.0.1:3000").rstrip("/")

async def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as playwright:
        print(f"launching analyzer at {BASE_URL}", flush=True)
        browser = await playwright.chromium.launch(executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", headless=True)
        page = await browser.new_page(accept_downloads=True)
        page.on("console", lambda message: print(f"browser console [{message.type}]: {message.text}", flush=True))
        page.on("pageerror", lambda error: print(f"browser page error: {error}", flush=True))
        page.on("requestfailed", lambda request: print(
            f"browser request failed: {request.url} ({request.failure})", flush=True
        ))
        videos = sorted(VIDEO_ROOT.rglob("*.mp4"))
        if FILTERS:
            videos = [video for video in videos if video.stem in FILTERS]
        await page.goto(f"{BASE_URL}/validation-runner", wait_until="domcontentloaded", timeout=60_000)
        print(f"loaded {page.url}", flush=True)
        await page.wait_for_timeout(2_000)
        await page.get_by_role("button", name="Upload benchmark").click()
        print("selected upload benchmark mode", flush=True)
        video_input = page.locator('input[accept^="video/"]')
        await video_input.wait_for(state="attached", timeout=60_000)
        for video in videos:
            target = OUTPUT / f"{video.stem}.json"
            if target.exists() and not FORCE:
                print(f"skipping existing {video.name}", flush=True)
                continue
            print(f"processing {video.name}", flush=True)
            await video_input.set_input_files(str(video))
            print(f"loaded {video.name} into the browser", flush=True)
            analyze = page.get_by_role("button", name="Analyze clip")
            await analyze.wait_for(state="visible")
            await analyze.click(timeout=60_000)
            print(f"started analysis for {video.name}", flush=True)
            await page.get_by_text("Analysis complete.").wait_for(timeout=600_000)
            print(f"completed analysis for {video.name}", flush=True)
            async with page.expect_download() as download_info:
                await page.get_by_role("button", name="Export observations").click()
            download = await download_info.value
            temporary_path = Path(await download.path())
            payload = json.loads(temporary_path.read_text(encoding="utf-8"))
            sampling = payload.get("sampling") or {}
            if (
                sampling.get("coverage", 0) < 0.95
                or sampling.get("skippedSlots", 1)
                or sampling.get("maximumGapMs", 9999) > 175
                or sampling.get("maximumFrameOffsetMs", 9999) > 50
            ):
                raise RuntimeError(f"invalid sampling cadence for {video.name}: {sampling}")
            await download.save_as(target)
        await browser.close()

asyncio.run(main())
