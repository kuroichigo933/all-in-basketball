---
name: api-wan
description: Generate and retrieve Wan2GP media through its Deepy HTTP API when repeatable local video creation is needed.
---

# Wan2GP API

## Clients

Use `clients/direct_generate.py` when exact generation settings matter. It drives Wan2GP's documented Gradio generation chain and bypasses Deepy prompt planning. Use `clients/generate.py` only for conversational Deepy tasks. Both clients use only the Python standard library.

## Operations

- `submit`: submit one natural-language Deepy request and return its submission ID plus the starting cursor and gallery size.
- `status`: print a concise snapshot containing busy state, chat status, progress, and gallery media.
- `wait`: poll until Deepy and the video generator are idle, then download newly added gallery media when an output directory is supplied.
- `run`: combine `submit` and `wait` for interactive command-line use.
- `direct_generate.py`: submit explicit prompt, model mode, resolution, frame count, inference steps, and seed values; save the raw operation record and any returned media. When Wan2GP omits gallery paths, pass its runtime output folder through `--wan-output-dir` so the client imports only media created after the request began.

## Runtime Inputs

Pass the reachable app base URL with `--base-url`; never save it in this folder. Pass generation instructions with `--prompt` or `--prompt-file`. For `wait`, pass the cursor and initial gallery size returned by `submit` so unrelated existing outputs are not mistaken for results.

The direct client defaults to the tested `t2v` mode and a five-second, portrait request. Override generation settings at runtime rather than editing the client.

## Outputs

The client prints JSON status to standard output. When `--output-dir` is supplied, it downloads only gallery media added after submission and prints the saved paths.

## Notes

Deepy generation is asynchronous and may perform large one-time model downloads. Synthetic outputs are calibration/debug material only and must not be treated as independent release evidence.

Deepy may reinterpret explicit dimensions, frame counts, and seeds. Prefer direct generation for reproducible validation assets.
