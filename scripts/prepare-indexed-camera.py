"""Join local 720p clips into a 30 FPS simulated camera, stamping n+1 in 13 bits."""
from pathlib import Path
import argparse
import subprocess

ROOT = (Path(__file__).resolve().parents[1] / "validation" / "local").resolve()
TIERS = {
    "easy": [],
    "medium": ["eq=brightness=-0.10:contrast=0.90:saturation=0.4"],
    # Horizontal optical smear, not a temporal blend: the ball center and
    # all event times must stay on their originally labeled source frames.
    "hard": ["eq=brightness=-0.18:contrast=0.8:saturation=0", "gblur=sigma=2.8:sigmaV=0.8",
             "noise=alls=7:allf=t+u:all_seed=219"],
}


def camera_command(output, clips, tier):
    suffix = output.suffix.lower()
    if suffix not in (".y4m", ".mjpeg") or not all(p.is_relative_to(ROOT) for p in [output, *clips]):
        raise ValueError("Use local clips and a new .y4m or .mjpeg file under validation/local/.")
    if output.exists():
        raise ValueError("Use a new output path.")
    inputs = []
    for clip in clips:
        inputs.extend(["-i", str(clip)])
    streams = "".join(f"[{i}:v]" for i in range(len(clips)))
    filters = [
        f"{streams}concat=n={len(clips)}:v=1:a=0", "fps=30", *TIERS[tier], "tpad=stop_mode=clone:stop_duration=4",
        "drawbox=x=0:y=0:w=64:h=4:color=black:t=fill",
        *(f"drawbox=x={bit * 4}:y=0:w=4:h=4:color=white:t=fill:enable='mod(floor((n+1)/{2 ** bit}),2)'"
          for bit in range(13)),
    ]
    codec = ["-c:v", "mjpeg", "-q:v", "4", "-pix_fmt", "yuvj420p", "-f", "mjpeg"] if suffix == ".mjpeg" else [
        "-pix_fmt", "yuv420p"]
    return ["ffmpeg", "-loglevel", "error", "-n", *inputs, "-filter_complex", ",".join(filters), "-an", *codec, str(output)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tier", choices=TIERS, default="easy", help="Derived stress footage; never independent validation")
    parser.add_argument("output", type=Path)
    parser.add_argument("clips", type=Path, nargs="+")
    args = parser.parse_args()
    subprocess.run(camera_command(args.output.resolve(), [c.resolve() for c in args.clips], args.tier), check=True)


if __name__ == "__main__":
    main()
