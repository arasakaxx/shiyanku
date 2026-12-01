# Shiyanku — Trial Library

[繁體中文說明與驗收結果](README.zh-TW.md) · [Live site](https://arasakaxx.github.io/shiyanku/) · [Captioned walkthrough (2:28)](demo/shiyanku-walkthrough.mp4)

Can a small assembly shop answer staff questions using the procedures it already has? Shiyanku runs that trial in a browser on an office computer. Each result quotes a passage and gives its filename and line. A manager can see which questions the library covers, inspect the misses and print a report before deciding whether to expand the trial. Files and searches stay on the device.

## Try it in 60 seconds

The English edition is included in this checkout. Serve the built application locally, then open [the English trial](http://localhost:8000/?lang=en).

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

1. Choose **Load sample company**, then **Run acceptance**. Clearisle Electronics Assembly is fictional. Its 31 files cover receiving, assembly, quotations, lead times, complaints and onboarding.
2. Select the held-out set. **22 of 26** answerable questions have a correct passage in the hybrid top three. Open a missed question and compare its expected source and keyword with the returned text.
3. In **Q&A**, ask `When should I inspect FX-81 spring probes?` and read the interval in the first passage. Try `What is QZX?` to see **Not found**.
4. Return to **Acceptance** and choose **Export acceptance report**, then **Print or save PDF**. To reproduce the glossary experiment, choose **Load sample glossary** in **Glossary** and run acceptance again.

The header remembers the language selected on this device. A link ending in `?lang=en` or `?lang=zh` overrides that preference. On a first visit Chinese browser locales open Traditional Chinese and all others open English. The editions keep separate document libraries, glossaries, question sets and results. Wait for **Offline ready** before disconnecting and reloading. The existing public site is linked above. Round 3 was tested from the local `dist/` build.

## Run a trial with your own documents

Add or drop UTF-8 text, Markdown, CSV, HTML, text-layer PDF or DOCX, or paste text directly. Check a passage against its surrounding lines. In Acceptance, enter questions staff actually ask and label the expected filename and a short phrase present in the answer. Leave both fields blank for an unanswerable question. The English CSV header is `Question,Expected source,Expected keyword`. Import replaces the editable development set. Keep a separate set of unseen questions to test later.

Start with an empty glossary. From a missed question, add terms that mean the same thing at your company and rerun acceptance to see exactly which questions changed. For example, connecting *bid* and *offer* fixes a development miss. **Costs** lets you compare editable equipment, maintenance, electricity and API assumptions in New Taiwan dollars.

## How retrieval and acceptance work

The two editions use the [same retrieval engine](src/engine.mjs). Text is split at paragraph boundaries, with long lines split at 500 characters. Each CSV row keeps its header. Normalization handles character width, case, hyphens and numbers. BM25 matches words and intact part codes. Character n-grams use TF-IDF cosine similarity on overlapping pairs and triples. Hybrid combines normalized BM25 (55%) with cosine (45%). Title, category and table header terms carry weight 0.32 against body weight 1. The shared query parser filters common question words, expands local synonyms and checks quantities against compatible units and range endpoints. English uses the existing tokenizer and ranking rules.

Up to three positive-scoring passages are shown. **Found** means the first passage covers more than half of the distinct query content terms. A partial match gives **Possibly relevant**. No positive-scoring passage gives **Not found**. A confident label can still accompany a passage that lacks the answer.

A hit requires the expected filename and, when supplied, its keyword in the same returned passage. Hit@1 and Hit@3 divide hits by answerable questions. MRR@3 averages the reciprocal of the first correct rank, with zero for a miss. **F/P/N** means Found / Possibly relevant / Not found. Unanswerable counts are shown in reverse order so the last column of that group counts false assurances. False refusals count answerable questions labelled Not found. The decision card shows hybrid Hit@3 against an editable target (default 80%) and separately reports false assurances. Latency is the median search time over all questions, excluding rendering.

## English results · Clearisle Electronics Assembly

The 29 original four-paragraph procedures and records plus two CSV tables produced 127 passages. Development has 40 questions (36 answerable) and held-out has 30 (26 answerable). Each has four deliberately unanswerable questions. The optional sample glossary has 16 groups.

Local commit `69df4e2` froze the English corpus, development questions, glossary and initial interface before the held-out questions were written. Commit `ab957b8` sealed their wording and labels before the first measurement. The later language-switch change preloads the two interfaces and shares service-worker registration so switching languages requires no new request. The corpus, labels, glossary and retrieval engine used for scoring stayed frozen. Both language datasets were authored for the trial. Independent staff validation remains outstanding.

| Set | Glossary | Method | Answerable | Hit@1 | Hit@3 | MRR@3 | Answerable F/P/N | Unanswerable N/P/F | False refusals / assurances | Median ms desktop / mobile |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Development | off | BM25 | 36 | 80.56% | 91.67% | 0.8519 | 23/13/0 | 2/2/0 | 0/0 | 0.10/0.10 |
| Development | off | n-gram | 36 | 75.00% | 86.11% | 0.8009 | 21/15/0 | 0/4/0 | 0/0 | 0.25/0.30 |
| Development | off | Hybrid | 36 | 80.56% | 88.89% | 0.8380 | 22/14/0 | 0/4/0 | 0/0 | 0.20/0.20 |
| Development | on | BM25 | 36 | 88.89% | 97.22% | 0.9213 | 25/11/0 | 2/2/0 | 0/0 | 0.10/0.10 |
| Development | on | n-gram | 36 | 80.56% | 91.67% | 0.8565 | 23/13/0 | 0/4/0 | 0/0 | 0.20/0.20 |
| Development | on | Hybrid | 36 | 86.11% | 94.44% | 0.8935 | 24/12/0 | 0/4/0 | 0/0 | 0.20/0.20 |
| Held-out | off | BM25 | 26 | 57.69% | 76.92% | 0.6731 | 2/24/0 | 0/4/0 | 0/0 | 0.10/0.10 |
| Held-out | off | n-gram | 26 | 61.54% | 80.77% | 0.7051 | 2/24/0 | 0/4/0 | 0/0 | 0.30/0.30 |
| Held-out | off | Hybrid | 26 | 65.38% | 84.62% | 0.7372 | 2/24/0 | 0/4/0 | 0/0 | 0.30/0.30 |
| Held-out | on | BM25 | 26 | 57.69% | 76.92% | 0.6731 | 2/24/0 | 0/4/0 | 0/0 | 0.10/0.10 |
| Held-out | on | n-gram | 26 | 61.54% | 80.77% | 0.7051 | 2/24/0 | 0/4/0 | 0/0 | 0.30/0.30 |
| Held-out | on | Hybrid | 26 | 65.38% | 84.62% | 0.7372 | 2/24/0 | 0/4/0 | 0/0 | 0.30/0.30 |

The glossary lifted development hybrid Hit@3 from 32/36 to 34/36. On held-out questions it stayed at 22/26. Four answerable questions missed the top three. All four unanswerable questions produced **Possibly relevant** passages in every held-out configuration, so a reader still has to recognize when the answer is missing. [English browser measurements](tests/english-results.json)

## Chinese results · 澄嶼電子

These are the accepted round-2 measurements, including the original timing samples. The development set was used during implementation. The first held-out set exposed a refusal problem and was used in revision. The second was written after the Chinese freeze and scored after its labels were sealed. Each held-out set contains 26 answerable questions and four unanswerable questions. In round 3 all 18 rows reproduced the accepted ranking, confidence and error counts at both viewport sizes.

| Set | Glossary | Method | Answerable | Hit@1 | Hit@3 | MRR@3 | Answerable F/P/N | Unanswerable N/P/F | False refusals / assurances | Median ms desktop / mobile |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Development | off | Hybrid | 36 | 83.33% | 86.11% | 0.8472 | 23/13/0 | 0/4/0 | 0/0 | 0.20/0.30 |
| Development | off | BM25 | 36 | 83.33% | 86.11% | 0.8472 | 23/12/1 | 0/4/0 | 1/0 | 0.10/0.75 |
| Development | off | n-gram | 36 | 83.33% | 86.11% | 0.8426 | 23/13/0 | 0/4/0 | 0/0 | 0.10/0.20 |
| Development | on | Hybrid | 36 | 88.89% | 94.44% | 0.9167 | 25/11/0 | 0/4/0 | 0/0 | 0.20/0.85 |
| Development | on | BM25 | 36 | 88.89% | 94.44% | 0.9167 | 25/11/0 | 0/4/0 | 0/0 | 0.10/0.20 |
| Development | on | n-gram | 36 | 88.89% | 94.44% | 0.9120 | 25/11/0 | 0/4/0 | 0/0 | 0.20/0.80 |
| Held-out 1 | off | Hybrid | 26 | 69.23% | 92.31% | 0.8013 | 2/24/0 | 0/4/0 | 0/0 | 0.30/0.30 |
| Held-out 1 | off | BM25 | 26 | 69.23% | 92.31% | 0.8077 | 2/24/0 | 0/4/0 | 0/0 | 0.20/0.60 |
| Held-out 1 | off | n-gram | 26 | 61.54% | 88.46% | 0.7436 | 2/24/0 | 0/4/0 | 0/0 | 0.20/0.30 |
| Held-out 1 | on | Hybrid | 26 | 69.23% | 92.31% | 0.8077 | 4/22/0 | 0/4/0 | 0/0 | 0.30/0.30 |
| Held-out 1 | on | BM25 | 26 | 69.23% | 96.15% | 0.8205 | 4/22/0 | 0/4/0 | 0/0 | 0.20/0.30 |
| Held-out 1 | on | n-gram | 26 | 61.54% | 92.31% | 0.7628 | 4/22/0 | 0/4/0 | 0/0 | 0.20/0.25 |
| Held-out 2 | off | Hybrid | 26 | 65.38% | 80.77% | 0.7308 | 1/25/0 | 0/4/0 | 0/0 | 0.30/0.30 |
| Held-out 2 | off | BM25 | 26 | 65.38% | 80.77% | 0.7308 | 1/25/0 | 0/4/0 | 0/0 | 0.20/0.20 |
| Held-out 2 | off | n-gram | 26 | 61.54% | 80.77% | 0.7051 | 1/25/0 | 0/4/0 | 0/0 | 0.20/0.20 |
| Held-out 2 | on | Hybrid | 26 | 65.38% | 80.77% | 0.7308 | 1/25/0 | 0/4/0 | 0/0 | 0.35/0.40 |
| Held-out 2 | on | BM25 | 26 | 65.38% | 80.77% | 0.7308 | 1/25/0 | 0/4/0 | 0/0 | 0.20/0.20 |
| Held-out 2 | on | n-gram | 26 | 61.54% | 80.77% | 0.7051 | 1/25/0 | 0/4/0 | 0/0 | 0.30/0.35 |

Hybrid on the second held-out set retrieved the right passage in the top three for 21/26 questions (80.77%) with or without the glossary. The four unanswerable questions were all labelled Possibly relevant. [Accepted Chinese browser measurements](tests/browser-results.json) · [Original Chinese report](README.zh-TW.md)

## Screenshots and walkthrough

| English screen | Desktop · 1440×900 | Mobile viewport · 390×844 |
|---|---|---|
| Document library | [Desktop](screenshots/en/desktop-documents.png) | [Mobile](screenshots/en/mobile-documents.png) |
| Q&A · Possibly relevant | [Desktop](screenshots/en/desktop-qa.png) | [Mobile](screenshots/en/mobile-qa.png) |
| Acceptance · decision card | [Desktop](screenshots/en/desktop-acceptance.png) | [Mobile](screenshots/en/mobile-acceptance.png) |
| Glossary | [Desktop](screenshots/en/desktop-glossary.png) | [Mobile](screenshots/en/mobile-glossary.png) |
| Comparison table | [Desktop](screenshots/en/desktop-comparison.png) | [Mobile](screenshots/en/mobile-comparison.png) |
| Printable report | [Desktop](screenshots/en/desktop-report.png) | [Mobile](screenshots/en/mobile-report.png) |

The walkthrough records the local English build from an empty browser profile through search, glossary editing, report export and an offline reload. The English captions are burned in and supplied separately. The recording is H.264, 1440×900 and 2 minutes 28 seconds. [Watch the MP4](demo/shiyanku-walkthrough.mp4) · [WebVTT captions](demo/shiyanku-walkthrough.vtt) · [16-frame contact sheet](demo/contact-sheet.jpg)

## Rebuild and verify

```sh
npm run build
npm test
npm install
npm run acceptance
```

Building and running the 27 unit tests need only Node.js. Browser acceptance additionally needs Playwright Core and a compatible Chromium. Set `CHROME_PATH` to an installed Chromium executable, or provide the browser expected by Playwright. An existing Playwright installation can be selected with `PLAYWRIGHT_MODULE`, the absolute path to its `index.mjs`. The tests start a loopback-only server under `/shiyanku/`. This run used Node.js 26.0.0, Playwright Core 1.62.1 and Chromium 156.0.8078.4 on macOS, with `CHROME_SINGLE_PROCESS=1`.

Browser tests compare individual ranks and confidence labels with Node, check the on-screen tables and printed PDFs, import documents, edit vocabulary and questions, and restore local work offline. Both editions passed at both viewport sizes with zero requests during measured operations after initial loading, zero console errors and zero new server requests during offline reload. Mobile results use a desktop browser at phone dimensions.

## Limits and privacy

The trial runs for one person in one browser profile. IndexedDB stores documents and the index under the site's origin. Changing the host or port opens a different workspace. Clearing site data or ending a private session removes saved work. Offline caching requires an initial visit over HTTPS or localhost.

Extraction uses DOCX body paragraphs and a PDF's text layer. Scanned pages need OCR first. Complex columns, diagrams and tables can lose their reading order. Retrieval is lexical: unfamiliar wording, similar part numbers and cross-language questions can miss. Read the cited passage before making an operational decision. The small fictional sets measure this implementation on these records. They do not establish accuracy on another company's documents.

## Authorship, dates and licences

All original project work falls within **1–7 December 2026**. The recorded work took place on **1 December 2026** (Taipei). The first rounds produced the Chinese interface, shared engine, parsers and storage integration, original Chinese sample company and question sets, tests, screenshots and acceptance report. Round 3 on the same date added the English edition, original English documents and questions, glossary, English tests and measurements, bilingual documentation, screenshots and captioned walkthrough.

The project was started by a student author who decides where it is published and entered. Claude Code screened the problem, wrote the specifications and reviewed each round in a real browser. OpenAI Codex wrote the code, tests and sample data, and captured the screenshots. All sample company data is fictional. Original project code is distributed under the [MIT licence](LICENSE).

Pre-existing components bundled for offline use are [PDF.js 5.6.205 (Apache-2.0)](src/vendor/LICENSE-pdfjs.txt), [Adobe character maps (redistribution terms)](src/vendor/LICENSE-cmaps.txt), [JSZip 3.10.1 (MIT or GPLv3, used under MIT)](src/vendor/LICENSE-jszip.md), and [Noto Sans TC and Noto Serif TC font subsets (SIL OFL 1.1)](src/vendor/LICENSE-font.txt). Node.js, the Python static server, Playwright Core, Chromium and FFmpeg with libx264 are development, testing or recording tools and are not bundled with the browser application.
