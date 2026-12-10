"""Reproduce the CLINC150 subset from the pinned upstream file, using stdlib."""
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
REV = "828f8093932c8fe6ca7936c3d2e52903b1c523de"
INTENTS = {"book_flight", "book_hotel", "car_rental", "carry_on", "flight_status",
           "international_visa", "lost_luggage", "travel_alert"}
raw = (Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else
       urlopen(f"https://raw.githubusercontent.com/clinc/oos-eval/{REV}/data/data_full.json", timeout=60).read())
if hashlib.sha256(raw).hexdigest() != "36923c3705a59e08fe9c3883d8bc2dd966ef93e22cb78ac41171782a698d56e0":
    raise ValueError("CLINC source checksum mismatch")
original = json.loads(raw)
seen = set()
out = {}
for split in ("train", "val", "test"):
    out[split] = []
    rows = [r for r in original[split] if r[1] in INTENTS]
    if split == "train":
        # Teach rejection explicitly. Limit each background intent to avoid swamping
        # the travel classes. Only the released training split supplies negatives.
        counts = Counter()
        for text, label in original["train"]:
            if label not in INTENTS and counts[label] < 15:
                rows.append([text, "oos"])
                counts[label] += 1
        rows.extend(original["oos_train"])
    else:
        rows.extend(original["oos_" + split])
    for text, label in rows:
        key = " ".join(re.findall("[a-z0-9]+", text.lower()))
        if key and key not in seen:
            out[split].append([text, label])
            seen.add(key)
(ROOT / "data/travel.json").write_text(json.dumps(out, ensure_ascii=True, separators=(",", ":")), encoding="utf-8")
print({s:len(v) for s,v in out.items()})
