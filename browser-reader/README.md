# On-device Evidence reader

Serve this directory beside the generated `index.html` under the same HTTPS project path. Serve the actual binary files and the JavaScript modules with JavaScript MIME types. No server API, cross-origin isolation headers, CDN access, or visitor account is needed. The Python service at the loopback root still handles live local inference. Opening the HTML from disk still gives evidence and clearly identified recorded examples.

## What visitors load

Evidence retrieval works immediately. **Enable on-device answers** starts one module worker and a single-threaded ONNX Runtime Web session. The cold load reads 83.3 MB of uncompressed worker and inference assets. Progress shows bytes read and separate verification and initialization stages. The session stays warm for subsequent questions on the reader tab. **Use evidence only** stops the worker and releases its session. Editing a question invalidates the old answer and export. Switching demos also stops the worker.

| Inference asset | Bytes |
| --- | ---: |
| `model.onnx` | 65,811,627 |
| `tokenizer.json` | 668,923 |
| `vendor/ort.wasm.bundle.min.mjs` | 77,024 |
| `vendor/ort-wasm-simd-threaded.wasm` | 14,848,852 |
| `vendor/tokenizers_wasm.js` | 37,741 |
| `vendor/tokenizers_wasm_bg.wasm` | 1,837,674 |

All question and passage processing stays inside the browser in hosted mode. The fixed same-origin requests contain no question text. The reader accepts no uploaded models, runs no remote model code and stores no questions. Ordinary browser HTTP caching can reuse asset responses. Low memory, missing WebAssembly features, failed downloads or checksum mismatches can prevent inference. The selected passage stays available, and the visitor can retry.

## Inference and provenance

The [pinned conversion](https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad/tree/bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d) supplies the identical cased WordPiece tokenizer configuration and quantized weights used by the Python service. The Rust tokenizer encodes the question and passage as a pair capped at 384 tokens. The worker maximizes the joint start and end logit score over passage-only spans of at most 28 tokens. The tokenizer binding omits character offsets, so the worker aligns the cased passage pieces to the literal source in order. A source it cannot align is left for evidence-only review. Exported offsets are zero-based with an exclusive end, in the displayed JavaScript string.

The browser verifies SHA-256 before consuming each WASM binary, tokenizer JSON and ONNX graph. The Chrome test checks those bytes plus both packaged JavaScript runtime files. The npm archives used for vendoring were separately checked against their registry SHA-512 integrity values.

The pinned model graph has 726 standard ONNX nodes, two tensor inputs, and start/end logit outputs. Inspection found no custom operator domains, external tensor references, nested graphs, training graphs or local functions. On December 10, 2026, the [upstream file scan](https://huggingface.co/api/models/Xenova/distilbert-base-cased-distilled-squad/tree/bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d/onnx?expand=true) reported no findings for the quantized graph. An [OSV](https://osv.dev/) query for the exact npm versions of both runtimes returned no matching advisories. These checks do not guarantee the absence of flaws. Review upstream updates before changing either runtime. The tokenizer binding is a pinned release candidate. See [credits, source versions and license texts](NOTICE.txt).

## Reproduce the browser check

With Chrome and the project's Playwright development dependency available, run these in the project directory.

```sh
node build.mjs
node check-hosted-reader.mjs
```

The runner mounts a static loopback server at `/hosted-reader-check/` with no API. It holds the first model response while a different question is submitted, verifies three fresh answers including their exported offsets, and compares all six existing spans to Python's recorded results. It also checks startup progress, model reuse, edit and navigation invalidation, cancellation, same-length corruption, and retry. It rejects unexpected paths, query strings, POSTs and external HTTP requests.
