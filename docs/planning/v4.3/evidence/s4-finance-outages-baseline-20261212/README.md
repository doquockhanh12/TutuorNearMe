# Finance outage partial Pha 1 baseline

`finance-outages-baseline-03`, W2 local simulated loopback with PayOS disabled, exit 1, 12/13 cases pass. `T-API-150-WEB-LIVE` remains RED: transaction detail shows the error but the loading indicator persists. The final test also checks the detail can close; filtered case output and command are in JSON. This controlled-HTTP-fault UI test is not deployed Staging or full API acceptance. Build fingerprint `e35d12f5429f18ac9e7a39d3f82854c75aef65bca6b7bbddd5eb29143af720ec` (404 files); HEAD `791f5bb5802ce8493b7d983e8e78a9f0b6a90157` is run context, not build provenance.

Test SHA-256 `b0032689d990e7382ce4a2b2266defa8ecbc8a31906e96c67c53118561a63c67` confirmed by its author. `--add` preserved previous hashes; candidate HEAD `d89f7d3` plus the test and lock passed 225-file lock verification with parent Git discovery disabled. No source or checklist included.
