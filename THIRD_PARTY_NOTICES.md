# Third-party notices / 第三方说明

This project is distributed under **AGPL-3.0-only** because its local automatic
watermark detector is built on an AGPL-3.0 model. The complete licence text is
in [`LICENSE`](./LICENSE).

| Component | Use | Licence | Source |
| --- | --- | --- | --- |
| `ayan4m1/Watermark-Detection-YOLO26-ONNX` | local corner watermark detector | AGPL-3.0 | https://huggingface.co/ayan4m1/Watermark-Detection-YOLO26-ONNX |
| MI-GAN ONNX (`andraniksargsyan/migan`) | local fine texture inpainting | MIT | https://huggingface.co/andraniksargsyan/migan |
| ONNX Runtime Web | local WASM inference | MIT | https://github.com/microsoft/onnxruntime |
| `fflate` | browser ZIP packaging | MIT | https://github.com/101arrowz/fflate |
| React, Vite, lucide-react | interface and build tooling | MIT / ISC | package manifests / lockfile |

Pinned model and runtime files are kept under `public/models`, `public/ort` and
`public/licenses`. The detector model is redistributed unmodified under
`public/models/watermark-detector-yolo26.onnx`; its notice is
`public/licenses/Watermark-Detection-YOLO26-NOTICE.txt`. Model and runtime
SHA-256 values are recorded in `docs/TEST_REPORT.md`.

The test photographs in `tests/fixtures/source` are CC0 and credited in
`tests/fixtures/README.md`.
