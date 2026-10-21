#!/usr/bin/env python3
"""Small standard-library client for Wan2GP's Deepy HTTP API."""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any


def request_json(base_url: str, path: str, body: dict[str, Any] | None = None) -> Any:
    url = f"{base_url.rstrip('/')}/deepy/deepy_api/{path.lstrip('/')}"
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"} if data is not None else {},
        method="POST" if data is not None else "GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Wan2GP returned HTTP {error.code}: {detail}") from error


def parse_chat(state: dict[str, Any]) -> dict[str, Any]:
    raw = state.get("chat")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return {}
    if not isinstance(raw, dict):
        return {}
    event = raw.get("event")
    return event if isinstance(event, dict) else raw


def gallery_items(state: dict[str, Any]) -> list[dict[str, Any]]:
    gallery = state.get("gallery")
    if isinstance(gallery, list):
        return [item for item in gallery if isinstance(item, dict)]
    if isinstance(gallery, dict):
        items = gallery.get("items")
        if isinstance(items, list):
            return [item for item in items if isinstance(item, dict)]
    return []


def concise_state(state: dict[str, Any]) -> dict[str, Any]:
    chat = parse_chat(state)
    status = chat.get("status") if isinstance(chat.get("status"), dict) else {}
    generation = state.get("generation_state")
    if not isinstance(generation, dict):
        generation = {}
    return {
        "cursor": state.get("cursor"),
        "instance": state.get("instance"),
        "busy": bool(state.get("busy")),
        "chat_status": status.get("text"),
        "progress": state.get("progress"),
        "generation_pending": bool(generation.get("pending")),
        "gallery_count": len(gallery_items(state)),
        "gallery": gallery_items(state),
    }


def prompt_from_args(args: argparse.Namespace) -> str:
    if args.prompt_file:
        return Path(args.prompt_file).read_text(encoding="utf-8").strip()
    return (args.prompt or "").strip()


def submit(base_url: str, prompt: str) -> dict[str, Any]:
    if not prompt:
        raise ValueError("A non-empty --prompt or --prompt-file is required.")
    before = request_json(base_url, "state")
    submission_id = uuid.uuid4().hex
    response = request_json(
        base_url,
        "messages",
        {"text": prompt, "submission_id": submission_id, "steering": False},
    )
    return {
        "submission_id": submission_id,
        "cursor": before.get("cursor", 0),
        "initial_gallery_count": len(gallery_items(before)),
        "response": response,
    }


def media_url(item: dict[str, Any]) -> str | None:
    candidates: list[Any] = [item.get("url"), item.get("src"), item.get("path")]
    for key in ("video", "image", "media", "file"):
        nested = item.get(key)
        if isinstance(nested, str):
            candidates.append(nested)
        elif isinstance(nested, dict):
            candidates.extend((nested.get("url"), nested.get("path")))
    for candidate in candidates:
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    return None


def download_new_media(
    base_url: str,
    items: list[dict[str, Any]],
    initial_count: int,
    output_dir: str | None,
) -> list[str]:
    if not output_dir:
        return []
    destination = Path(output_dir)
    destination.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []
    for index, item in enumerate(items[initial_count:], start=initial_count + 1):
        source = media_url(item)
        if not source:
            continue
        url = urllib.parse.urljoin(f"{base_url.rstrip('/')}/", source)
        parsed = urllib.parse.urlparse(url)
        name = Path(urllib.parse.unquote(parsed.path)).name or f"wan2gp-{index}"
        if not Path(name).suffix:
            content_type = item.get("mime_type") or item.get("content_type")
            name += mimetypes.guess_extension(content_type or "") or ".mp4"
        target = destination / name
        stem, suffix = target.stem, target.suffix
        duplicate = 1
        while target.exists():
            target = destination / f"{stem}-{duplicate}{suffix}"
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


def wait_for_result(
    base_url: str,
    initial_gallery_count: int,
    timeout: float,
    interval: float,
    output_dir: str | None,
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    last_signature: tuple[Any, ...] | None = None
    while True:
        state = request_json(base_url, "state")
        summary = concise_state(state)
        signature = (
            summary["busy"],
            summary["chat_status"],
            summary["generation_pending"],
            summary["gallery_count"],
        )
        if signature != last_signature:
            print(json.dumps(summary, ensure_ascii=False), flush=True)
            last_signature = signature
        has_new_media = summary["gallery_count"] > initial_gallery_count
        idle = not summary["busy"] and not summary["generation_pending"]
        if idle:
            summary["saved"] = download_new_media(
                base_url, gallery_items(state), initial_gallery_count, output_dir
            )
            summary["has_new_media"] = has_new_media
            return summary
        if time.monotonic() >= deadline:
            raise TimeoutError(f"Wan2GP did not become idle within {timeout:g} seconds.")
        time.sleep(interval)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    def add_base_url(command: argparse.ArgumentParser) -> None:
        command.add_argument("--base-url", required=True)

    submit_parser = subparsers.add_parser("submit")
    add_base_url(submit_parser)
    submit_parser.add_argument("--prompt")
    submit_parser.add_argument("--prompt-file")

    status_parser = subparsers.add_parser("status")
    add_base_url(status_parser)

    wait_parser = subparsers.add_parser("wait")
    add_base_url(wait_parser)
    wait_parser.add_argument("--initial-gallery-count", type=int, required=True)
    wait_parser.add_argument("--timeout", type=float, default=3600)
    wait_parser.add_argument("--interval", type=float, default=2)
    wait_parser.add_argument("--output-dir")

    run_parser = subparsers.add_parser("run")
    add_base_url(run_parser)
    run_parser.add_argument("--prompt")
    run_parser.add_argument("--prompt-file")
    run_parser.add_argument("--timeout", type=float, default=3600)
    run_parser.add_argument("--interval", type=float, default=2)
    run_parser.add_argument("--output-dir")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.command == "status":
        print(json.dumps(concise_state(request_json(args.base_url, "state")), indent=2))
        return 0
    if args.command == "submit":
        print(json.dumps(submit(args.base_url, prompt_from_args(args)), indent=2))
        return 0
    if args.command == "wait":
        result = wait_for_result(
            args.base_url,
            args.initial_gallery_count,
            args.timeout,
            args.interval,
            args.output_dir,
        )
        print(json.dumps(result, indent=2))
        return 0
    submission = submit(args.base_url, prompt_from_args(args))
    print(json.dumps(submission, indent=2), flush=True)
    result = wait_for_result(
        args.base_url,
        submission["initial_gallery_count"],
        args.timeout,
        args.interval,
        args.output_dir,
    )
    print(json.dumps(result, indent=2))
    return 0 if result["has_new_media"] else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, TimeoutError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        raise SystemExit(1)
