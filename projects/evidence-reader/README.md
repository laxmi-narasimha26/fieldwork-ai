# Evidence reader

[Open the live evidence reader](https://laxmi-narasimha26.github.io/fieldwork-ai/#reader)

Ask **How long is a late pickup held?** The active policy allows 45 minutes. An older policy allowed 20. The reader shows the current document and its revision. Asking for a late-pickup fee sends the question to review because the policy does not state a price.

The retrieval function ranks current passages using inverse document frequency, title matches and query coverage. The extractive reader identifies a character span in the selected document. These examples use a fictional handbook. The 12 retrieval fixtures and six separate model cases appear in the evaluation report. The model matched four of six expected spans exactly.

On the hosted demo, select **Enable on-device answers** and ask *Which team confirms the wheelchair assistance meeting point?* Compare the extracted words with the cited passage. The first model and runtime download is about 83 MB. No account or API key is required.

From the repository root, use `node demo.mjs evidence "How long is a late pickup held?"` to inspect all candidate passages.

[Retrieval source](retrieve.mjs) · [Reference inference implementation](../../neural_reader.py) · [Handbook](../../data/handbook.json) · [Evaluation results](../../results.json)
