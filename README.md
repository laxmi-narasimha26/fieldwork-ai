# Fieldwork

[Open the public portfolio](https://laxmi-narasimha26.github.io/fieldwork-ai/showcase/) to try three independent applied-AI engineering samples. Each demo accepts new input. A [31-second walkthrough](https://laxmi-narasimha26.github.io/fieldwork-ai/walkthrough.mp4) shows the tools on the included examples.

| Try the demo | What to inspect | Project source |
| --- | --- | --- |
| [Evidence reader](https://laxmi-narasimha26.github.io/fieldwork-ai/#reader) | Ask a policy question, then check its source and revision. | [Retrieval implementation and instructions](projects/evidence-reader/) |
| [Intent router](https://laxmi-narasimha26.github.io/fieldwork-ai/#router) | Route a travel request or see why an unrelated question goes to review. | [Classifier and evaluation](projects/intent-router/) |
| [Voice release checks](https://laxmi-narasimha26.github.io/fieldwork-ai/#voice) | Run a release gate against a call transcript and observed booking writes. | [Trace adapter and release gate](projects/voice-release-checks/) |

The portfolio also includes an [Odoo workflow recording](https://laxmi-narasimha26.github.io/fieldwork-ai/showcase/#odoo). It shows a custom stage reminder on synthetic tasks, including a paused task and an immediate repeat run. The recording is public. The ERP instance, add-on source and customer records remain private.

## Evidence reader

**Problem.** A service desk has both current and retired policies. A plausible answer from an old document can cause a booking error. The reader searches current revisions, shows the selected passage and flags weak or ambiguous matches. The optional neural reader runs a quantized DistilBERT extractive QA model on CPU and returns a span with exact character offsets.

**Try it.** Ask how long an unattended pickup is held. Revision 2 says **45 minutes**. The 20-minute revision is archived. Try asking for the late-pickup fee, then inspect the policy revisions. The browser gives a passage immediately. Select **Enable on-device answers** to run DistilBERT on a new question in your own browser. The first download is about 83 MB from this site. Your question and the selected passage stay on your device. The default view labels saved model answers as recorded. You can also use the local Python service below.

**Evidence and limits.** All 12 synthetic retrieval fixtures passed. In an independent reader check supplied with the correct passage, 4 of 6 predicted spans matched the reference string exactly. The two differences were “the arrivals desk” versus “at the arrivals desk” and “24” versus “24 hours.” Every returned span matched its source offsets. These small, purpose-written fixtures demonstrate the mechanics. The search is lexical and the reader can select an incorrect phrase, particularly for questions without a supported answer. Review a sample of real buyer queries before relying on the system for a new corpus.

**Optional local Python service.** Use a fresh Python environment. The following commands are for PowerShell in a local copy of this repository.

~~~powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-reader.txt
.\.venv\Scripts\python neural_reader.py
~~~

Open the local address printed in the terminal. The first run downloads about 66 MB of model assets from a pinned Hugging Face revision, verifies SHA-256 digests and caches them locally. Later runs work offline. The demo server binds to the loopback interface. It serves only the portfolio and reader endpoint.

## Intent router

**Problem.** A routing model can confidently assign an unrelated question to the nearest support department. This router learns eight travel queues and an explicit out-of-scope category. A validation-selected score threshold sends uncertain requests to review.

**Try it.** Compare “I lost my luggage at the airport” with “How can I change the thermostat temperature?” Inspect the leading classes, contributing word features and a real held-out mistake.

**Method.** Multinomial logistic regression uses word unigrams, bigrams and character trigrams with TF–IDF weighting. Training fits the vocabulary, weights and inverse document frequencies. The browser evaluates the exported coefficients locally. Cross-language parity tests compare browser scores with scikit-learn on 21 reference inputs.

| Split or outcome | Measured result |
| --- | --- |
| Training | 3,030 utterances, including 800 examples in the eight travel queues |
| Validation | 260 utterances used to choose the acceptance threshold |
| Test | 240 in-scope and 1,000 out-of-scope utterances |
| Macro F1 over nine classes | 0.942 |
| Correct among automatically routed requests | 94.1% |
| Out-of-scope requests incorrectly routed | 13 of 1,000 |

The initial nearest-neighbor baseline sent 452 of 1,000 unrelated examples to travel queues. That result informed the change to an explicit background class. The published split was reused for the comparison. The final threshold was chosen on validation data. A fresh buyer-supplied evaluation set is necessary for an independent estimate. The classifier operates on English text in the demonstrated domain.

## Voice release checks

**Problem.** A transcript can look reasonable while the system writes the wrong appointment or makes a duplicate booking. This tool checks transcriptions, reply timings and the final writes made by an agent. The browser and the command-line release gate run the same implementation.

**Try it.** Open the candidate trace set. Call C-101 changes Tuesday to Wednesday and the system saves Tuesday. A repeated write on C-103 creates two records. The candidate has 6.5% word error, within the example 15% limit, yet it fails the booking checks and the 1,100 ms P95 latency limit. Switch to the passing fixture and export its actual result as JSON.

**Use other data.** Paste a normalized array or use the provided Retell-format example. For each call, supply a manually checked reference transcript, the observed CRM writes and the expected final booking records. Only use redacted or synthetic records in shared demonstrations. The adapter converts seconds in word timings into milliseconds and rejects overlapping or incomplete speaker turns requiring manual alignment. The fixtures are synthetic and do not invoke a telephone service, Retell or an actual CRM. The duplicate check uses booking keys within each call. Cross-call duplicates, ASR on raw audio and multilingual evaluation would require additional integration.

~~~sh
node demo.mjs audit data/retell.json
node demo.mjs route "Is flight 302 delayed today?"
node demo.mjs evidence "How long is a late pickup held?"
~~~

The audit command returns 0 for pass, 2 for a failed gate and 1 for invalid input. The supplied Retell fixture deliberately returns 2. Sample data follows the published word timing format. [Retell Get Call reference](https://docs.retellai.com/api-references/get-call)

## Reproduce and verify

Node 20+ is enough to rebuild the distributable HTML, run the engineering checks, or evaluate new traces. The included model and data are sufficient.

~~~sh
node build.mjs
node --test engine.test.mjs
~~~

The build regenerates [the evaluation report](results.json), including per-class results, example mistakes, every checked neural span and the per-call discrepancies. To rerun the reader checks after installing its Python dependencies, use `python neural_reader.py --verify`.

To retrain, install `requirements-training.txt` in a fresh environment, then run `python prepare_data.py`, `python train_model.py` and `node build.mjs`. The data preparation verifies the upstream checksum and removes normalized text duplicates across splits. The source data, labels and splits are pinned. To run the optional browser checks, install the package's development dependency with `npm install` and run `npm run check:browser` with Chrome installed. With the Python reader dependencies available, `node check-browser.mjs --live` also verifies live inference. The runner starts and stops its own loopback server.

## Data and model credits

- Training and evaluation data come from **Larson et al. (2019), An Evaluation Dataset for Intent Classification and Out-of-Scope Prediction**. The English subset, negative-class sampling and feature transformations are changes made for this project. Retain attribution when sharing the data, model or browser build. [Pinned dataset](https://github.com/clinc/oos-eval/tree/828f8093932c8fe6ca7936c3d2e52903b1c523de) · [Dataset license, CC BY 3.0](data/CLINC-LICENSE.txt)
- The optional reader uses the **DistilBERT cased SQuAD checkpoint**, quantized for ONNX by Xenova. The public web demo serves its own copy of the model and runtime. The Python service fetches its reference checkpoint separately. [Original checkpoint](https://huggingface.co/distilbert/distilbert-base-cased-distilled-squad) · [Pinned ONNX assets](https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad/tree/bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d)
- The handbook and call fixtures were authored for this demonstration. All measurements in the walkthrough came from these samples or the named public benchmark.
