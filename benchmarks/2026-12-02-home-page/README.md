# Tested web site home page — original, Craft Anything, REA and File Lens copies (2026-12-02)

Task for every tool: copy the home page of one of our tested web sites so it looks the same — layout, sizes, colours,
fonts and words. Pictures: only their number, size, shape and place count (File Lens and REA were given the same stand-in
pictures, turned upside down so they are clearly not the original's).

**The page tested:** the home page of an AI photo and video service, about 6,200 px tall on a desktop and 6,900 px on a phone. Black background and white text throughout; a top menu (logo, four section links, sign in and a "try now" button); a large opening section with side cards; a scrolling strip; rows of picture cards; an automatic slideshow of user stories; three how-it-works steps; a safety section; questions and answers that open and close; a final call to action; and a footer. Pictures of the site are not shown.

## Results

| Measure | File Lens | REA | Craft Anything |
|---|---|---|---|
| Layout accuracy, desktop (1366 px) | **99.0%** | 97.4% | 57.3% |
| Layout accuracy, mobile (390 px) | **99.9%** | 97.1% | 65.5% |
| Elements within 4 px, desktop | 90 of 152 | **124 of 152** | 31 of 152 |
| Elements within 4 px, phone | 84 of 141 | **115 of 141** | 23 of 141 |
| Page height, desktop / phone | 6,232 / 6,879 px (original 6,233 / 6,879) | 6,233 / 6,879 px | 6,233 / 6,879 px |
| Words | the original's, word for word, same line breaks | the original's, word for word, same line breaks | mostly the original's; some reworded, some line breaks differ |
| Total working time | 14 min 34 s | **12 min 18 s** | 2 h 45 min 56 s |
| Model input tokens | **3,931,758** | 7,467,711 | 98,914,073 |
| Model output tokens | 63,568 | **49,221** | 293,748 |
| Check-and-correct rounds | 1 | one continuous session (69 turns) | 19 |
| Taken from the original | nothing | the logo font file | — |
| Model behind the tool | Claude (Claude Code) | Claude Opus 5.5 (Claude Code with REA's tools) | Claude |

File Lens time is everything from opening the site in File Lens to the finished, checked copy: inspection,
build (8 min, 1,581,236 tokens in / 48,666 out) and one check-and-correct round (6 min 19 s, 2,350,522 in /
14,902 out; layout accuracy 88% → 99.5%, then it stopped because the target of 90% was reached).
Craft Anything's figures are from its own run of the same task (2026-12-01).
REA (rea-agents, run 2026-12-02): a Claude Code session with REA's tools and its "reverse-engineer-anything"
skill, given the same task text and pictures as File Lens. Its time is the whole session, from start to the
finished, self-checked copy. REA's own tools captured the original page (DOM, screenshots, network and
stylesheets); the agent then wrote its own Playwright measuring and pixel-diff scripts to check and correct.
Its CSS was written from scratch (no rule matches the site's stylesheet); it saved the site's logo font file.

## How the copies were scored

All copies and the original were opened in the same browser at 1366×900 (desktop) and 390×844 (phone).
The same capture of the original was used for every copy. Every visible element of the original was paired with the copy's element and its position and size compared.
Layout accuracy = the average over the original's elements of max(0, 1 − pixels off / 100); a missing element counts 0.
"Within 4 px" = position and size both within 4 px. Craft's copy was re-scored on 2026-12-02 with the same
scorer as File Lens's copy (an earlier scoring on 2026-12-01 gave Craft 52.3% / 56.2%).


Prepared by Claude with Randy's help.
