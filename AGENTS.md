# Word Lab change and quality rules

- The supported user-facing product is the original root `index.html`. Keep its layout, original quiz flow, and existing storage keys unless the user specifically asks to change them. Do not replace it with the experimental `next/` interface.
- Screenshot recognition extracts source English headwords only. Do not autocomplete, invent words, join fragments, or silently substitute dictionary spellings.
- Require source position and cross-pass agreement before automatic import. Withhold uncertain OCR; preserve the previous editor contents on failure or empty recognition.
- Reject OCR noise using evidence from the image. Keep legitimate short words such as `set` and `us` as regression cases even if they were false positives elsewhere.
- Verify the affected behavior before promoting changes to root. For browser checks, use an isolated candidate such as a copy under `tests/`. Include functional results alongside syntax or deployment checks.
- For OCR changes, run the domain tests and actual OCR browser cases, including clean vocabulary, UI noise, genuine short words, dark mode, and an empty image. Clearly distinguish synthetic fixtures from user-provided original images. Record false positives and missing words separately.
- For screenshot or viewer changes, test enlargement, zoom, click-to-close, Esc and preservation of editor contents. Run the original quiz regressions whenever shared page scripts change.
- Resolve observed failures and rerun affected checks before release. Limit accuracy claims to tested screenshots and disclose missing original-image or device coverage.
- Record the candidate and production revisions, developer-run checks, results and limitations in a short QA note. Turn user-reported failures into regression cases.
