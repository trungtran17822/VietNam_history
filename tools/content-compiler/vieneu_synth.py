#!/usr/bin/env python3
"""Offline narration with VieNeu-TTS v3 Turbo (https://github.com/pnnbao97/VieNeu-TTS, Apache-2.0).

Called by `generate-tts-audio.mjs`: loads the model once, reads a JSON list of jobs
`[{"text": ..., "wav": ...}, ...]` and writes one WAV per job. After each job it prints one JSON line
`{"i": <index>, "ok": true|false, "error": ...}` on stdout so the caller can compress and index it at once.

  python vieneu_synth.py jobs.json --voice "Thanh Bình" [--temperature 0.3] [--precision int8|fp32] [--shard 0/2]
Needs `pip install vieneu` (CPU: ONNX Runtime, no PyTorch).

Each line is sampled with a seed taken from its text, so building the same line again gives the same recording: the
narrator does not change between builds, only a changed line is new.
"""
import argparse
import hashlib
import json
import os
import sys

import numpy as np


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("jobs")
    ap.add_argument("--voice", default="Thanh Bình")
    ap.add_argument("--precision", default="fp32", choices=["fp32", "int8"])
    ap.add_argument("--temperature", type=float, default=0.3)  # one steady narrator across lines (tts-texts.mjs)
    ap.add_argument("--shard", default="0/1", help="k/n: this process takes every n-th job starting at k")
    a = ap.parse_args()

    with open(a.jobs, encoding="utf-8") as f:
        jobs = json.load(f)
    k, n = (int(x) for x in a.shard.split("/"))

    from vieneu import Vieneu  # imported late: argument errors show without loading the model

    tts = Vieneu(precision=a.precision) if a.precision != "fp32" else Vieneu()
    names = {label for label, _ in tts.list_preset_voices()} | {vid for _, vid in tts.list_preset_voices()}
    if a.voice not in names:
        print(f"unknown VieNeu voice {a.voice!r}; presets: {sorted(names)}", file=sys.stderr)
        return 2

    for i, job in enumerate(jobs):
        if i % n != k:
            continue
        try:
            # the CPU (ONNX) sampler draws from numpy's global generator
            np.random.seed(int(hashlib.sha256(job["text"].encode("utf-8")).hexdigest()[:8], 16))
            audio = tts.infer(job["text"], voice=a.voice, temperature=a.temperature)
            os.makedirs(os.path.dirname(job["wav"]), exist_ok=True)
            tts.save(audio, job["wav"])
            print(json.dumps({"i": i, "ok": True}), flush=True)
        except Exception as e:  # one bad line must not stop the batch
            print(json.dumps({"i": i, "ok": False, "error": str(e).splitlines()[0][:300]}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
