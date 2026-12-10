"""Local extractive QA with an integrity-checked DistilBERT ONNX checkpoint."""
import argparse
import hashlib
import json
import os
import tempfile
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
BASE = "https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad/resolve/bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d"
ASSETS = {
    "model.onnx": ("onnx/model_quantized.onnx", "fb134f63a53c22ce070ccaedd3a299b57ed546e71ab391579e418e8d0bd69ee6"),
    "tokenizer.json": ("tokenizer.json", "343989712a36cd8b253efeaf8baf6a08b9d2583f78e395e83832e8ee9f8d8ee1"),
}
SOURCES = {d["id"]: d for d in json.loads((ROOT / "data/handbook.json").read_text(encoding="utf-8")) if d["current"]}

def cached_model(cache):
    cache.mkdir(parents=True, exist_ok=True)
    for name, (suffix, checksum) in ASSETS.items():
        dest = cache / name
        if dest.is_file() and hashlib.sha256(dest.read_bytes()).hexdigest() == checksum:
            continue
        with urlopen(BASE + "/" + suffix, timeout=120) as response:
            content = response.read()
        if hashlib.sha256(content).hexdigest() != checksum:
            raise ValueError("Checkpoint verification failed for " + name)
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as temp:
            temp.write(content)
        os.replace(temp.name, dest)
    return cache

class Reader:
    def __init__(self, cache):
        import onnxruntime as ort
        from tokenizers import Tokenizer
        cache = cached_model(cache)
        self.tokenizer = Tokenizer.from_file(str(cache / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=384, strategy="only_second")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        self.model = ort.InferenceSession(str(cache / "model.onnx"), opts, providers=["CPUExecutionProvider"])

    def answer(self, question, source_id):
        import numpy as np
        if not isinstance(question, str) or not 1 <= len(question.strip()) <= 280 or source_id not in SOURCES:
            raise ValueError("Choose a current source and a question of 1 to 280 characters.")
        document = SOURCES[source_id]["text"]
        enc = self.tokenizer.encode(question, document)
        data = {"input_ids": np.array([enc.ids], dtype="int64"),
                "attention_mask": np.array([enc.attention_mask], dtype="int64")}
        start, end = self.model.run(["start_logits", "end_logits"], data)
        valid = [i for i, seq in enumerate(enc.sequence_ids) if seq == 1]
        if not valid:
            raise ValueError("Question leaves no document context.")
        # Restrict the span to the source sequence and enforce start <= end.
        _, a, b = max((float(start[0,i])+float(end[0,j]), i, j)
                      for i in valid for j in valid if i <= j < i + 28)
        lo, hi = enc.offsets[a][0], enc.offsets[b][1]
        return {"source":source_id, "start":lo, "end":hi, "answer":document[lo:hi]}

def serve(reader, port):
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from urllib.parse import urlparse
    class Handler(BaseHTTPRequestHandler):
        def send(self, status, payload, content_type):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            if self.path in ("/", "/index.html"):
                self.send(200, (ROOT/"index.html").read_bytes(), "text/html; charset=utf-8")
            elif self.path == "/api/reader":
                self.send(200, b'{"ready":true}', "application/json")
            else:
                self.send_error(404)

        def do_POST(self):
            if self.path != "/api/reader":
                return self.send_error(404)
            origin = self.headers.get("Origin", "")
            if origin and urlparse(origin).netloc != self.headers.get("Host"):
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 4096 or self.headers.get_content_type() != "application/json":
                    raise ValueError("Supply a small JSON question.")
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError("Expected an object.")
                result = reader.answer(body.get("question"), body.get("source"))
            except (TypeError, ValueError, KeyError) as e:
                return self.send(400,json.dumps({"error":str(e)}).encode(), "application/json")
            self.send(200,json.dumps(result).encode(), "application/json")
    with HTTPServer(("127.0.0.1",port),Handler) as server:
        print(f"Reader available at http://127.0.0.1:{server.server_port}",flush=True)
        server.serve_forever()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=Path.home()/".cache"/"fieldwork-reader")
    parser.add_argument("--verify",action="store_true")
    parser.add_argument("--port", type=int, default=8123)
    args=parser.parse_args()
    reader=Reader(args.cache)
    if args.verify:
        cases=[("How long is an unattended pickup held?","PICK-2","45 minutes"),
               ("Where should lost baggage be reported?","BAG-3","at the arrivals desk"),
               ("Who approves date changes within 12 hours of departure?","CHANGE-1","A desk supervisor"),
               ("How many hours in advance should I request wheelchair assistance?","CHAIR-2","24 hours"),
               ("How many bicycles may each passenger bring?","BIKE-1","one"),
               ("Who provides the final passenger list?","GROUP-1","One coordinator")]
        outputs=[]
        for question,source,target in cases:
            result=reader.answer(question,source)
            assert SOURCES[source]["text"][result["start"]:result["end"]]==result["answer"]
            outputs.append({"question":question,"expected":target,"exact":result["answer"].casefold()==target.casefold(),**result})
        print(json.dumps(outputs,indent=2))
    else:
        serve(reader,args.port)

if __name__ == "__main__":
    main()
