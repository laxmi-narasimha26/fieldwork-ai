# Voice release checks

[Open the live voice release checks](https://laxmi-narasimha26.github.io/fieldwork-ai/#voice)

Replay the candidate call batch. A caller changed an appointment to Wednesday and the agent saved Tuesday. Another call created a duplicate booking. The release gate holds the candidate. Switch to the reference batch to see the passing result, or paste redacted test records and export the resulting JSON.

The gate checks P95 reply delay, word error rate, repeated booking keys within a call and the observed final writes. It accepts normalized call arrays and completed Retell transcript exports paired with an independent reference transcript and CRM ledger. Both browser and CLI use the same implementation.

From the repository root, run `node demo.mjs audit data/retell.json`. This deliberate duplicate fixture returns exit code 2. A passing audit returns 0. The examples are synthetic and the application makes no calls or CRM writes.

[Release checks and Retell adapter](audit.mjs) · [Example Retell input](../../data/retell.json) · [Regression tests](../../engine.test.mjs)
