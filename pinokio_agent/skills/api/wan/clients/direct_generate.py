#!/usr/bin/env python3
"""Drive Wan2GP's explicit Gradio text-to-video generation chain."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any


def get_json(url: str, timeout: float = 30) -> Any:
    with urllib.request.urlopen(url, timeout=timeout) as response:
        return json.load(response)


class WanGradioClient:
    def __init__(self, base_url: str, timeout: float) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.session_hash = uuid.uuid4().hex
        self.config = get_json(f"{self.base_url}/config")
        self.info = get_json(f"{self.base_url}/gradio_api/info")
        self.components = {item["id"]: item for item in self.config["components"]}
        self.dependencies = {
            item.get("api_name"): item
            for item in self.config["dependencies"]
            if item.get("api_name")
        }
        self._heartbeat_stop = threading.Event()
        self._heartbeat_ready = threading.Event()
        self._heartbeat = threading.Thread(target=self._keep_alive, daemon=True)
        self._heartbeat.start()
        if not self._heartbeat_ready.wait(timeout=10):
            raise RuntimeError("Wan2GP session heartbeat did not start")

    def _keep_alive(self) -> None:
        url = f"{self.base_url}/gradio_api/heartbeat/{self.session_hash}"
        try:
            with urllib.request.urlopen(url, timeout=self.timeout) as response:
                self._heartbeat_ready.set()
                while not self._heartbeat_stop.is_set():
                    if not response.readline():
                        break
        except (urllib.error.URLError, TimeoutError):
            self._heartbeat_ready.set()

    def close(self) -> None:
        self._heartbeat_stop.set()

    def inputs(self, endpoint: str, overrides: dict[str, Any] | None = None) -> list[Any]:
        dependency = self.dependencies.get(endpoint)
        api = self.info["named_endpoints"].get(f"/{endpoint}")
        if dependency is None or api is None:
            raise RuntimeError(f"Wan2GP endpoint is unavailable: {endpoint}")
        overrides = overrides or {}
        parameters = iter(api.get("parameters", []))
        values: list[Any] = []
        for component_id in dependency["inputs"]:
            component = self.components[component_id]
            if component["type"] == "state":
                values.append(None)
                continue
            parameter = next(parameters, None)
            name = parameter.get("parameter_name") if parameter else None
            default = component.get("props", {}).get("value")
            values.append(overrides.get(name, default))
        return values

    def call(
        self,
        endpoint: str,
        overrides: dict[str, Any] | None = None,
    ) -> Any:
        dependency = self.dependencies[endpoint]
        payload = json.dumps(
            {
                "data": self.inputs(endpoint, overrides),
                "fn_index": dependency["id"],
                "session_hash": self.session_hash,
                "trigger_id": dependency["id"],
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            f"{self.base_url}/gradio_api/queue/join",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                event_id = json.load(response)["event_id"]
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"{endpoint} submission failed ({error.code}): {detail}") from error

        print(json.dumps({"endpoint": endpoint, "event_id": event_id}), flush=True)
        query = urllib.parse.urlencode({"session_hash": self.session_hash})
        stream_url = f"{self.base_url}/gradio_api/queue/data?{query}"
        deadline = time.monotonic() + self.timeout
        request = urllib.request.Request(stream_url, headers={"Accept": "text/event-stream"})
        last_data: Any = None
        try:
            with urllib.request.urlopen(request, timeout=min(self.timeout, 120)) as response:
                for raw_line in response:
                    if time.monotonic() > deadline:
                        raise TimeoutError(f"{endpoint} exceeded {self.timeout:g} seconds")
                    line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                    if not line.startswith("data:"):
                        continue
                    message = json.loads(line.partition(":")[2].strip())
                    message_event_id = message.get("event_id")
                    if message_event_id and message_event_id != event_id:
                        continue
                    kind = message.get("msg")
                    if kind in {"progress", "process_starts"}:
                        print(json.dumps({"endpoint": endpoint, "event": kind}), flush=True)
                    if kind == "process_completed":
                        output = message.get("output") or {}
                        last_data = output.get("data")
                        success = bool(message.get("success", output.get("success", True)))
                        print(
                            json.dumps(
                                {"endpoint": endpoint, "event": "complete", "success": success},
                                ensure_ascii=False,
                            ),
                            flush=True,
                        )
                        if not success:
                            raise RuntimeError(
                                f"{endpoint} returned an error: {output.get('error') or last_data}"
                            )
                        return last_data
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"{endpoint} stream failed ({error.code}): {detail}") from error
        raise RuntimeError(f"{endpoint} ended without a complete event; last data: {last_data}")


def collect_media(value: Any, found: list[str]) -> None:
    if isinstance(value, dict):
        for key in ("url", "path"):
            item = value.get(key)
            if isinstance(item, str) and item and item not in found:
                suffix = Path(urllib.parse.urlparse(item).path).suffix.lower()
                if suffix in {".mp4", ".webm", ".mov", ".mkv", ".gif", ".png", ".jpg", ".jpeg"}:
                    found.append(item)
        for item in value.values():
            collect_media(item, found)
    elif isinstance(value, list):
        for item in value:
            collect_media(item, found)


def download_media(base_url: str, sources: list[str], output_dir: Path) -> list[str]:
    output_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []
    for index, source in enumerate(sources, start=1):
        url = urllib.parse.urljoin(f"{base_url.rstrip('/')}/", source)
        name = Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).name
        if not name:
            name = f"wan2gp-{index}.mp4"
        target = output_dir / name
        duplicate = 1
        while target.exists():
            target = output_dir / f"{Path(name).stem}-{duplicate}{Path(name).suffix}"
            duplicate += 1
        try:
            with urllib.request.urlopen(url, timeout=120) as response, target.open("wb") as output:
                while chunk := response.read(1024 * 1024):
                    output.write(chunk)
        except (urllib.error.URLError, OSError) as error:
            print(f"warning: could not download {url}: {error}", file=sys.stderr)
            continue
        saved.append(os.fspath(target.resolve()))
    return saved


def import_generated_media(
    source_dir: Path | None,
    output_dir: Path,
    started_at: float,
    already_saved: list[str],
) -> list[str]:
    """Copy media created by this run when Gradio omits gallery file details."""
    if source_dir is None:
        return already_saved
    if not source_dir.is_dir():
        print(f"warning: Wan2GP output directory does not exist: {source_dir}", file=sys.stderr)
        return already_saved

    saved = list(already_saved)
    saved_names = {Path(item).name for item in saved}
    media_suffixes = {".mp4", ".webm", ".mov", ".mkv", ".gif"}
    candidates = sorted(
        (
            item
            for item in source_dir.iterdir()
            if item.is_file()
            and item.suffix.lower() in media_suffixes
            and item.stat().st_mtime >= started_at - 5
        ),
        key=lambda item: item.stat().st_mtime,
    )
    for source in candidates:
        if source.name in saved_names:
            continue
        target = output_dir / source.name
        duplicate = 1
        while target.exists():
            target = output_dir / f"{source.stem}-{duplicate}{source.suffix}"
            duplicate += 1
        shutil.copy2(source, target)
        saved.append(os.fspath(target.resolve()))
        saved_names.add(source.name)
    return saved


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    prompt = parser.add_mutually_exclusive_group(required=True)
    prompt.add_argument("--prompt")
    prompt.add_argument("--prompt-file")
    parser.add_argument("--negative-prompt", default="extra people, extra balls, cuts, camera movement, text, logo, watermark, cropped feet, cropped head")
    parser.add_argument("--resolution", default="480x832")
    parser.add_argument("--frames", type=int, default=81)
    parser.add_argument("--steps", type=int, default=10)
    parser.add_argument("--seed", type=int, default=12345)
    parser.add_argument("--fps", default="16")
    parser.add_argument("--model-choice", default="t2v", choices=("t2v", "moviigen", "t2v_fusionix", "t2v_sf"))
    parser.add_argument("--accelerator-profile", default="")
    parser.add_argument("--timeout", type=float, default=7200)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument(
        "--wan-output-dir",
        help="Optional Wan2GP outputs directory used when its API omits generated file paths",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    started_at = time.time()
    prompt = (
        Path(args.prompt_file).read_text(encoding="utf-8").strip()
        if args.prompt_file
        else args.prompt.strip()
    )
    if not prompt:
        raise ValueError("Prompt must not be empty")
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    client = WanGradioClient(args.base_url, args.timeout)
    record: dict[str, Any] = {
        "session_hash": client.session_hash,
        "request": {
            "prompt": prompt,
            "negative_prompt": args.negative_prompt,
            "resolution": args.resolution,
            "frames": args.frames,
            "steps": args.steps,
            "seed": args.seed,
            "fps": args.fps,
            "model_choice": args.model_choice,
            "accelerator_profile": args.accelerator_profile,
        },
        "operations": {},
    }
    overrides = {
        "prompt": prompt,
        "negative_prompt": args.negative_prompt,
        "resolution": args.resolution,
        "video_length": args.frames,
        "num_inference_steps": args.steps,
        "seed": args.seed,
        "force_fps": args.fps,
        "lset_name": args.accelerator_profile,
    }
    sequence: list[tuple[str, dict[str, Any] | None]] = [
        ("init_generate", None),
        ("validate_wizard_prompt_16", {"prompt": prompt}),
        ("save_inputs_16", overrides),
        (
            "process_prompt_and_add_tasks_1",
            {"current_gallery_tab": 0, "model_choice": args.model_choice},
        ),
        ("prepare_generate_media", None),
        ("activate_status", None),
        ("process_tasks", None),
        ("finalize_generation", None),
    ]
    try:
        for endpoint, endpoint_overrides in sequence:
            record["operations"][endpoint] = client.call(endpoint, endpoint_overrides)
            (output_dir / "generation.json").write_text(
                json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8"
            )
    finally:
        client.close()
    sources: list[str] = []
    collect_media(record, sources)
    record["media_sources"] = sources
    record["saved"] = download_media(args.base_url, sources, output_dir)
    record["saved"] = import_generated_media(
        Path(args.wan_output_dir) if args.wan_output_dir else None,
        output_dir,
        started_at,
        record["saved"],
    )
    (output_dir / "generation.json").write_text(
        json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(json.dumps({"saved": record["saved"], "media_sources": sources}, indent=2))
    return 0 if record["saved"] else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, TimeoutError, ValueError, urllib.error.URLError) as error:
        print(f"error: {error}", file=sys.stderr)
        raise SystemExit(1)
