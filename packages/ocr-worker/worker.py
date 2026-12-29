#!/usr/bin/env python3
"""Single-process RapidOCR/OpenVINO worker using NDJSON over stdin/stdout."""

from __future__ import annotations

import argparse
import json
import os
import importlib
import sys
import time
import traceback
import re
from datetime import date
from pathlib import Path
from typing import Any

ENGINE_NAME = "rapidocr-onnxruntime" if os.environ.get("OCR_ENGINE") == "onnxruntime" else "rapidocr-openvino"
MODEL_VERSION = "PP-OCRv4-mobile"


def emit(payload: dict[str, Any]) -> None:
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), flush=True)


def load_engine():
    module = importlib.import_module(ENGINE_NAME.replace("-", "_"))
    return module.RapidOCR()


def runtime_check() -> int:
    try:
        runtime = importlib.import_module("onnxruntime" if ENGINE_NAME == "rapidocr-onnxruntime" else "openvino")
        engine = importlib.import_module(ENGINE_NAME.replace("-", "_"))

        emit(
            {
                "ok": True,
                "engine": ENGINE_NAME,
                "modelVersion": MODEL_VERSION,
                "rapidocrVersion": getattr(engine, "__version__", "unknown"),
                "runtimeVersion": getattr(runtime, "__version__", "unknown"),
                "openvinoVersion": getattr(runtime, "__version__", "unknown") if ENGINE_NAME == "rapidocr-openvino" else None,
                "pythonVersion": sys.version.split()[0],
            }
        )
        return 0
    except Exception as error:  # Runtime diagnostics must remain available without dependencies.
        emit(
            {
                "ok": False,
                "errorCode": "OCR_RUNTIME_UNAVAILABLE",
                "errorMessage": str(error),
                "pythonVersion": sys.version.split()[0],
            }
        )
        return 2


def normalize_result(result: Any, start_index: int = 0, variant: str | None = None) -> list[dict[str, Any]]:
    lines: list[dict[str, Any]] = []
    if not result:
        return lines

    for index, item in enumerate(result):
        if not item or len(item) < 3:
            continue
        box, text, confidence = item[0], item[1], item[2]
        if hasattr(box, "tolist"):
            box = box.tolist()
        line = {
            "id": f"line_{start_index + index + 1}",
            "text": str(text),
            "confidence": float(confidence),
            "box": box,
        }
        if variant:
            line["variant"] = variant
        lines.append(line)
    return lines


def dedupe_lines(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    best: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for line in lines:
        text = str(line.get("text", "")).strip()
        key = "".join(character.lower() for character in text if character.isalnum())
        if not key:
            continue
        previous = best.get(key)
        if previous is None:
            best[key] = line
            order.append(key)
        elif float(line.get("confidence", 0)) > float(previous.get("confidence", 0)):
            best[key] = line
    return [best[key] for key in order]


def date_image_variants(image_path: Path):
    """Keep the original pass intact and materialize one enhancement at a time."""
    yield "original", str(image_path)
    try:
        import cv2

        image = cv2.imread(str(image_path))
        if image is None:
            return
        height, width = image.shape[:2]
        # RapidOCR itself limits inference to 2000 px. Keep extra detail for
        # thresholding, without turning a phone photo into a 48 MP buffer.
        longest = max(height, width)
        scale = min(3 if longest < 1400 else 2, 4000 / longest)
        if scale != 1:
            image = cv2.resize(image, (max(1, round(width * scale)), max(1, round(height * scale))),
                               interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        del image
        contrast = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(gray)
        del gray
        yield "date_contrast", contrast
        sharpened = cv2.addWeighted(contrast, 1.7, cv2.GaussianBlur(contrast, (0, 0), 1.2), -0.7, 0)
        del contrast
        yield "date_sharpen", sharpened
        yield "date_binary", cv2.threshold(sharpened, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
        yield "date_adaptive_invert", cv2.adaptiveThreshold(
            sharpened, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 7
        )
    except Exception as error:
        print(f"OCR date preprocessing skipped: {error}", file=sys.stderr, flush=True)


def confident_date(lines: list[dict[str, Any]]) -> str | None:
    # Never short-circuit labels, multiple lines, ambiguous codes or invalid dates.
    if len(lines) != 1 or lines[0]["confidence"] < 0.98:
        return None
    match = re.fullmatch(r"(20[0-9]{2})([./-])([0-9]{2})\2([0-9]{2})", lines[0]["text"].strip())
    if match:
        try:
            return date(int(match[1]), int(match[3]), int(match[4])).isoformat()
        except ValueError:
            pass
    return None


def recognize_image(engine: Any, image_path: Path, image_role: str | None) -> tuple[list[dict[str, Any]], Any]:
    if image_role != "date":
        result, engine_elapsed = engine(str(image_path))
        return normalize_result(result), engine_elapsed

    all_lines: list[dict[str, Any]] = []
    elapsed_parts: list[dict[str, Any]] = []
    for label, image in date_image_variants(image_path):
        started = time.perf_counter()
        result, engine_elapsed = engine(image)
        del image
        elapsed_parts.append({
            "variant": label,
            "engineElapsed": engine_elapsed,
            "elapsedMs": round((time.perf_counter() - started) * 1000),
        })
        lines = normalize_result(result, len(all_lines), label)
        all_lines.extend(lines)
        if label == "original":
            original_date = confident_date(lines)
        elif label == "date_contrast" and original_date and confident_date(lines) == original_date:
            break

    return dedupe_lines(all_lines), {"variants": elapsed_parts}


def run_daemon() -> int:
    try:
        engine = load_engine()
    except Exception as error:
        emit(
            {
                "type": "ready",
                "ok": False,
                "errorCode": "OCR_RUNTIME_UNAVAILABLE",
                "errorMessage": str(error),
            }
        )
        return 2

    emit(
        {
            "type": "ready",
            "ok": True,
            "engine": ENGINE_NAME,
            "modelVersion": MODEL_VERSION,
        }
    )

    for raw_line in sys.stdin:
        raw_line = raw_line.strip()
        if not raw_line:
            continue

        request_id = None
        try:
            request = json.loads(raw_line)
            request_id = request.get("id")
            image_path = Path(request["imagePath"])
            image_role = str(request.get("imageRole") or "")
            if not image_path.is_file():
                raise FileNotFoundError(f"Image does not exist: {image_path}")

            started = time.perf_counter()
            lines, engine_elapsed = recognize_image(engine, image_path, image_role)
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            emit(
                {
                    "id": request_id,
                    "ok": True,
                    "engine": ENGINE_NAME,
                    "modelVersion": MODEL_VERSION,
                    "lines": lines,
                    "elapsedMs": elapsed_ms,
                    "engineElapsed": engine_elapsed,
                }
            )
        except Exception as error:
            print(traceback.format_exc(), file=sys.stderr, flush=True)
            emit(
                {
                    "id": request_id,
                    "ok": False,
                    "errorCode": "OCR_INFERENCE_FAILED",
                    "errorMessage": str(error),
                }
            )

    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    return runtime_check() if args.check else run_daemon()


if __name__ == "__main__":
    raise SystemExit(main())
