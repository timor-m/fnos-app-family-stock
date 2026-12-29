# OCR Worker

The worker runs PP-OCRv4 mobile through RapidOCR with the OpenVINO CPU backend.
Nitro sends requests sequentially to one on-demand Python process over
newline-delimited JSON. It exits after 60 idle seconds.

Development setup:

```bash
sh packages/ocr-worker/setup-runtime.sh
```

The virtual environment is stored in `.data/ocr-venv` and is intentionally not
bundled in the application package. On fnOS, run the packaged setup script with
`STORAGE_DIR=/var/apps/fnos-app-family-stock/var/data` after a compatible
Python 3.9-3.11 runtime is available. These are the Python versions with Linux
x86-64 wheels for the pinned OpenVINO 2024.0 runtime.

The target Intel J4105 device must be validated before release. Development on
Apple Silicon does not verify x86 instruction compatibility or J4105 latency.
