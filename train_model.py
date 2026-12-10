"""Fit and export the travel router. Only train and validation rows affect the model."""
import json
import re
from pathlib import Path
from collections import Counter
import numpy as np
from sklearn.feature_extraction import DictVectorizer
from sklearn.feature_extraction.text import TfidfTransformer
from sklearn.linear_model import LogisticRegression

ROOT = Path(__file__).resolve().parent
rows = json.loads((ROOT / "data/travel.json").read_text(encoding="utf-8"))

def features(text):
    tokens = re.findall("[a-z0-9]+", text.lower())
    result = Counter()
    for i, word in enumerate(tokens):
        result["w/"+word] += 3
        if i:
            result["b/"+tokens[i-1]+" "+word] += 2
        wrapped = "^" + word + "$"
        for j in range(len(wrapped)-2):
            result["c/"+wrapped[j:j+3]] += 1
    return result

vec = DictVectorizer()
x = vec.fit_transform([features(text) for text, _ in rows["train"]])
tfidf = TfidfTransformer()
classifier = LogisticRegression(C=6, max_iter=350, class_weight="balanced", random_state=17)
classifier.fit(tfidf.fit_transform(x), [label for _, label in rows["train"]])
classes = classifier.classes_.tolist()
names = vec.get_feature_names_out()
model = {"classes":classes,"intercept":classifier.intercept_.round(7).tolist(),
         "features":{str(k):[round(float(tfidf.idf_[i]),7), *classifier.coef_[:,i].round(7).tolist()] for i,k in enumerate(names)}}
(ROOT/"data/model.json").write_text(json.dumps(model,separators=(",",":")),encoding="utf-8")
# Reference predictions cross-check the JS implementation, including a blank query.
texts = [r[0] for r in rows["val"][::13]] + [""]
scores = classifier.predict_proba(tfidf.transform(vec.transform([features(t) for t in texts])))
(ROOT/"data/parity.json").write_text(json.dumps([{"text":t,"scores":dict(zip(classes,s.round(7).tolist()))} for t,s in zip(texts,scores)],indent=2),encoding="utf-8")
print("Exported", len(names), "features for", len(classes), "classes")
