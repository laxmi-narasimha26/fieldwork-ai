// Module worker. Every URL is fixed relative to this file, including on Pages.
import * as ort from "./vendor/ort.wasm.bundle.min.mjs";
import initTokenizer, {Tokenizer} from "./vendor/tokenizers_wasm.js";

const assets = {
  tokenizerRuntime: ["vendor/tokenizers_wasm_bg.wasm", 1837674, "c40bcd5816e97c5990030356ea3ae9bba7b5170548128b5cc5b19b9137390f55"],
  vocabulary: ["tokenizer.json", 668923, "343989712a36cd8b253efeaf8baf6a08b9d2583f78e395e83832e8ee9f8d8ee1"],
  onnxRuntime: ["vendor/ort-wasm-simd-threaded.wasm", 14848852, "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d"],
  weights: ["model.onnx", 65811627, "fb134f63a53c22ce070ccaedd3a299b57ed546e71ab391579e418e8d0bd69ee6"]
};
const total = Object.values(assets).reduce((n, [, size]) => n + size, 0);
let received = 0, lastUpdate = 0;
let tokenizer, session, pending, busy = false, stage;
function progress(message, force = true) {
  stage = message;
  if (force || performance.now() - lastUpdate > 250) {
    postMessage({type: "progress", message, received, total});
    lastUpdate = performance.now();
  }
}
async function readAsset([path, size, sha], name) {
  const message = "Loading " + name;
  progress(message);
  const response = await fetch(new URL(path, import.meta.url), {mode:"same-origin", credentials:"omit", redirect:"error"});
  if (!response.ok || !response.body) throw Error("Could not load " + name + ".");
  const bytes = new Uint8Array(size);
  let offset = 0;
  const stream = response.body.getReader();
  for (;;) {
    const {value, done} = await stream.read();
    if (done) break;
    if (offset + value.length > size) { await stream.cancel(); throw Error("Unexpected size for " + name + "."); }
    bytes.set(value, offset);
    offset += value.length;
    received += value.length;
    progress(message, false);
  }
  if (offset !== size) throw Error("Incomplete download of " + name + ".");
  progress("Verifying " + name);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, x => x.toString(16).padStart(2, "0")).join("") !== sha) {
    throw Error("Integrity check failed for " + name + ".");
  }
  return bytes;
}
async function prepare() {
  await initTokenizer({module_or_path: await readAsset(assets.tokenizerRuntime, "the tokenizer runtime")});
  tokenizer = Tokenizer.fromJson(new TextDecoder().decode(await readAsset(assets.vocabulary, "the tokenizer")));
  ort.env.logLevel = "error";
  ort.env.wasm.numThreads = 1; // Standard Pages hosting has no cross-origin isolation.
  ort.env.wasm.proxy = false; // Already off the UI thread.
  ort.env.wasm.wasmBinary = await readAsset(assets.onnxRuntime, "the inference runtime");
  const bytes = await readAsset(assets.weights, "DistilBERT weights");
  progress("Starting DistilBERT on this device");
  try {
    session = await ort.InferenceSession.create(bytes, {executionProviders:["wasm"]});
  } finally {
    delete ort.env.wasm.wasmBinary;
  }
}
async function answer({question, text, source}) {
  if (!question?.trim() || question.length > 280 || !text || text.length > 4096) throw Error("Unsupported input size.");
  const enc = tokenizer.encode([question, text], {truncation:{maxLength:384, strategy:"only_second"}});
  let ids, mask, first;
  try {
    ids = enc.ids;
    mask = enc.attentionMask;
    first = enc.typeIds.indexOf(1);
  } finally { enc.free(); }
  // The pinned paired template ends in a separator. Only passage pieces
  // participate in span selection. Rust returns ids but no source offsets in
  // this release. Align each cased WordPiece literally, in order, and fail
  // closed if a future handbook contains text this method cannot align.
  const end = ids.length - 1;
  if (first < 0 || first >= end || ids[end] !== 102) throw Error("Question leaves no passage to read.");
  const pieces = tokenizer.decodeTokens(ids.subarray(first, end));
  const offsets = [];
  let cursor = 0;
  for (const token of pieces) {
    const continuation = token.startsWith("##");
    const piece = continuation ? token.slice(2) : token;
    if (!continuation) while (cursor < text.length && /\s/u.test(text[cursor])) cursor++;
    if (!piece || token === "[UNK]" || !text.startsWith(piece, cursor)) throw Error("Could not align the passage exactly.");
    offsets.push([cursor, cursor + piece.length]);
    cursor += piece.length;
  }
  const tensor = array => new ort.Tensor("int64", BigInt64Array.from(array, BigInt), [1, ids.length]);
  const feeds = {input_ids:tensor(ids), attention_mask:tensor(mask)};
  let output;
  try {
    output = await session.run(feeds, ["start_logits", "end_logits"]);
    const starts = output.start_logits.data, ends = output.end_logits.data;
    let best = -Infinity, start, stop;
    for (let a = first; a < end; a++) {
      for (let b = a; b < Math.min(end, a + 28); b++) {
        const score = starts[a] + ends[b];
        // Match Python's tuple tie-break, preferring later indices on ties.
        if (Number.isFinite(score) && score >= best) {
          best = score; start = offsets[a - first][0]; stop = offsets[b - first][1];
        }
      }
    }
    if (!(stop > start)) throw Error("No valid model span.");
    return {source, start, end:stop, answer:text.slice(start, stop), backend:"onnxruntime-web/wasm"};
  } finally {
    for (const t of [...Object.values(feeds), ...Object.values(output || {})]) t.dispose();
  }
}
async function run() {
  if (busy) return;
  busy = true;
  try {
    if (!session) await prepare();
    while (pending) {
      const job = pending;
      pending = null;
      progress("Reading the selected passage");
      try {
        const result = await answer(job);
        postMessage({type:"answer", ticket:job.ticket, result});
      } catch {
        postMessage({type:"questionError", ticket:job.ticket, message:"Could not extract an exact span for this question."});
      }
    }
  } catch (err) {
    postMessage({type:"error", message:String(err?.message || "The browser reader could not start.").slice(0, 180)});
    self.close(); // Main thread offers a new worker on retry.
  } finally { busy = false; }
}
self.onmessage = ({data}) => {
  if (data.type === "clear") { pending = null; return; }
  if (data.type !== "ask") return;
  pending = data; // Coalesce rapid submissions while loading or running.
  if (stage && busy) progress(stage);
  void run();
};
