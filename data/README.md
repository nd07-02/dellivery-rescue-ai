# Local Pilot Pack Directory (Git-Ignored Raw Files)

Raw pilot pack files are excluded from Git so customer PII (names, phone numbers, and addresses in `ndr_events.jsonl`) is never committed to a public repository.

Place the extracted files from `dellivery_pack_v1.1.zip` here:

```text
data/
├── reference/
│   ├── README.md
│   ├── client_brief.md
│   └── kickoff_transcript.md
├── fixtures/
│   └── ndr_events.jsonl            # 2,000 sample NDR events (local dev/fixtures only)
└── eval/
    └── sample_conversations.jsonl  # 300 eval conversations with gold outcomes (never sent to live agent)
```

Configurable paths in `.env`:
- `NDR_FIXTURE_PATH=data/fixtures/ndr_events.jsonl`
- `EVAL_DATASET_PATH=data/eval/sample_conversations.jsonl`

> **Important:** The live TMS sandbox remains the single source of truth for shipments. Never hardcode AWBs from `ndr_events.jsonl` and never pass `gold` from `sample_conversations.jsonl` into the agent prompt/context.
