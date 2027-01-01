# Hearing and speaking after a second review (2027-01-01)

What the mends of an outside review of `crates/voice`, `crates/speech` and `crates/nets` did to the words and to the time
(LXD-067). Before is f313ed917. The machine, the clips of FLEURS, the packs and the way of measuring are those of
`2026-12-31-voice-mends.md`: a tenth of a second at a time, a hearing taken to cost 7.5 ms for each second of sound, so a run
gives the same words each time. In the second half five clips are said one after another with no pause.

## Words

Wrong words. What was tried one after another: `done` and the words it is asked of (finding 7); then, of finding 8, silence that
takes no piece's place, and the moments of a word by another rule.

| Language | Words | Before | Finding 7 | And silence apart (now) | And the moments of the likeliest way | Or of the likeliest to come |
| -------- | ----- | ------ | --------- | ----------------------- | ------------------------------------ | --------------------------- |
| Russian, 60 clips | 1219 | 60  | 60  | 60  | 60  | 60  |
| English, 60       | 1316 | 85  | 85  | 85  | 85  | 85  |
| Spanish, 40       | 996  | 46  | 45  | 45  | 45  | 45  |
| Swedish, 40       | 779  | 133 | 133 | 133 | 133 | 133 |
| All               | 4310 | 324 | 323 | 323 | 323 | 323 |
| Russian, 12 x 5   | 1219 | 72  | 72  | 72  | 79  | 73  |
| English, 12 x 5   | 1316 | 121 | 117 | 117 | 116 | 117 |
| Spanish, 8 x 5    | 996  | 43  | 43  | 43  | 43  | 43  |
| Swedish, 8 x 5    | 779  | 154 | 155 | 155 | 160 | 159 |
| All               | 4310 | 390 | 387 | 387 | 398 | 392 |

Three ways to one text: the third is held against the sum of the first two, so the moments may be those of a less likely one and
hang on the order they came in. Both rules that do not are worse where a long sentence is cut: a first word after the cut ("В",
"И", "Они") was written at another moment and lost. The rule stays as it was.

`done` is told of the same clips as before, and above a half for as many of them.

## With three languages to choose from

English, Russian and Ukrainian, through the port as the daemon has it, a silence of two seconds after each clip.

| | Packets of 1600, before | now | of 16384, before | now |
| --- | --- | --- | --- | --- |
| Russian: wrong of 1219, clips taken for another language | 208, 12 | 208, 12 | 171, 9 | 171, 9 |
| English: wrong of 1316, clips taken for another language | 87, 1   | 87, 1   | 85, 0  | 85, 0  |

Six short words, each whole and its first 90, 130 and 200 ms: how many of the 24 are in the final text.

| Silence after it | Before | Now |
| ---------------- | ------ | --- |
| 0.5 s            | 10     | 10  |
| 2.5 s            | 6      | 10  |
| 5 s              | 6      | 10  |

108 made-up clicks (5 to 120 ms, three loudnesses, noise and tones) were no word, 0.5 s and 4 s before the end.

## Speaking

Other work went on beside these runs. Ten texts three times over, three runs each way in turn; the median of each run, ms.

| | Before | Now |
| --- | --- | --- |
| First sound, nothing read yet        | 400, 409, 448 | 423, 404, 344 |
| First sound, one right after another | 274, 329, 366 | 359, 255, 231 |
| Who speaks, read                     | 0.3-0.4, each text | 0.3-0.4, once |

The spread between two runs of one way is larger than any difference: reading who speaks once is nothing a person hears. To hold
the 70 MB of what speaks to their digests as they are read takes some 25 ms more, once for as long as they are kept.

The most numbers the steps of the nets hold at once: 5.4 million for 15 s of sound, 10.1 million for 29 s, the longest sentence
there is in Japanese. 134 million are allowed.
