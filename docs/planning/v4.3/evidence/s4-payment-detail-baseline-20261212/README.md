# API-101 payment detail partial Pha 1 baseline

`payment-detail-baseline-02`, W2 local simulated loopback with PayOS disabled, exit 1, 0/2 pass. Learner and tutor cases both fail because the owned intent row lacks the `Chi tiết lệnh nạp` button; actual detail GET, UI/DB parity and controlled 500/request ID assertions occur later and were not reached. Filtered output and command are in the JSON; this is not deployed Staging or full API acceptance. Build fingerprint `e35d12f5429f18ac9e7a39d3f82854c75aef65bca6b7bbddd5eb29143af720ec` (404 files); HEAD `791f5bb5802ce8493b7d983e8e78a9f0b6a90157` is run context, not build provenance.

Test SHA-256 `0e39533e9363f17f54c9ccfeb53e45b591f1bd333c9ecd597a0dafdd6ab682bf` confirmed by its author. `--add` preserved previous hashes; candidate HEAD `ec079c8` plus this test and lock passed 226-file lock verification with parent Git discovery disabled. No source or checklist included.
