# Intent router

[Open the live intent router](https://laxmi-narasimha26.github.io/fieldwork-ai/#router)

Try **I lost my luggage at the airport**, then **How do I change my thermostat?** The first request routes to luggage support. The second goes to review. The app shows the leading class scores and the word features supporting its choice.

The Python trainer fits a nine-class logistic regression model on a CLINC150 subset. The browser calculates the same word and character features and runs the exported coefficients locally. For the 1,240-example test split, macro F1 was 0.942 and 13 of 1,000 out-of-scope requests were incorrectly routed. The benchmark was reused after evaluating an earlier baseline. The full results expose mistakes as well as successful routes.

From the repository root, run `node demo.mjs route "Is flight 302 delayed today?"`.

[Inference and decision rules](classify.mjs) · [Python trainer](../../train_model.py) · [Evaluation results](../../results.json) · [Dataset attribution](../../README.md#data-and-model-credits)
