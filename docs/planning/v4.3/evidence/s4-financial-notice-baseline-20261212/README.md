# FIN-25 financial notice partial baseline

`financial-notice-result-05`, W3 local simulated loopback, exit 1, 0/1 pass. The test requires the missing-class heading and its explanatory paragraph to be visibly rendered, not merely present in hidden notification content. The final assertion fails because the heading is not found; earlier checks cover notification read/routing and account isolation, and the missing-class path returns 404. The filtered output and command are in JSON. This is not deployed Staging or full FIN-25 acceptance.

Test SHA-256 `a5f04f83cf264ec5ed64c2a9703a91672c7340f106028f15cca9eeb33604e835`, confirmed by author. W3 fingerprint `3b0c3bf1c6cd422bbeaa9805bab855870dcb64cfb27495de0f55cf6ea45020ea` (404 files); reported HEAD `5d102779250bb4ac4475cb7dd0d17f9927bd1a34` is run context, not proof of build contents. `--add` preserved prior hashes; candidate HEAD `fe539e6` plus approved test and lock passed 228-file lock verification. No source or checklist included.
