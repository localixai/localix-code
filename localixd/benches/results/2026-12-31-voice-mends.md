# Hearing and speaking after a review (2026-12-31)

What the mends of an outside review of `crates/voice`, `crates/speech` and `crates/nets` did to the words and to the time
(LXD-067). Before is 811463935. The machine, the clips of FLEURS and the packs are those of `2026-12-31-hearing.md`; other work
went on beside these runs, so a time is given with its spread.

## Words

A voice comes a tenth of a second at a time. How soon a sentence is heard again hangs on how long the last hearing took, so the
words of one clip differ from run to run: here a hearing is taken to cost 7.5 ms for each second of sound, before and after. In
the second half five clips are said one after another with no pause, which is where a sentence is cut at twenty seconds.

| Language | Clips | Words | Wrong, before | after | `done` told with other words than the last, before | after |
| -------- | ----- | ----- | ------------- | ----- | -------------------------------------------------- | ----- |
| Russian  | 60    | 1219  | 60            | 60    | 7                                                  | 0     |
| English  | 60    | 1316  | 86            | 85    | 4                                                  | 0     |
| Spanish  | 40    | 996   | 47            | 46    | 6                                                  | 0     |
| Swedish  | 40    | 779   | 132           | 133   | not told                                           |       |
| Russian  | 12 x 5 | 1219 | 77            | 72    | 2                                                  | 0     |
| English  | 12 x 5 | 1316 | 119           | 121   | 0                                                  | 0     |
| Spanish  | 8 x 5 | 996   | 43            | 43    | 0                                                  | 0     |
| Swedish  | 8 x 5 | 779   | 173           | 154   | not told                                           |       |

## Whether somebody has finished

The same words are told to be an end as before: 59 of 60, 56 of 60 and 39 of 40 whole clips above a half. What it could be asked
of instead, each clip whole and cut in its middle, with a silence of 0.24 and 0.48 s; ends and cuts taken for an end, per cent:

| Asked of                                     | Russian       | English       | Spanish        | Takes    |
| -------------------------------------------- | ------------- | ------------- | -------------- | -------- |
| ten seconds, searched again (before)         | 93/3, 93/5    | 95/0, 95/5    | 100/5, 100/10  | 58-68 ms |
| ten seconds, with the words heard (now)      | 93/3, 93/5    | 95/0, 95/5    | 100/5, 100/10  | 46-47 ms |
| six seconds, with the words heard            | 93/5, 87/3    | 93/0, 88/3    | 98/5, 100/10   | 35-39 ms |
| four seconds, with the words heard           | 92/0, 88/0    | 90/0, 90/3    | 100/5, 100/12  | 27-32 ms |
| what the hearing itself made, less its tail  | 28/0, 30/0    | 63/2, 62/0    | 70/20, 98/8    | 0-3 ms   |

## The slowest step

The first ten clips, three runs each way in turn; the slowest step of each run, ms.

| Language | Before        | After         |
| -------- | ------------- | ------------- |
| Russian  | 184, 186, 452 | 122, 126, 160 |
| English  | 118, 120, 123 | 97, 126, 129  |
| Spanish  | 135, 247, 292 | 75, 107, 159  |

A second of speech takes as long as before, 98 to 115 ms.

## To the first sound of a text

Ten texts of one to three sentences as an agent may say them, three times over; median, least and most, ms.

| | Before | After |
| --- | --- | --- |
| Nothing read yet       | 406 (190-672) | 295 (190-493) |
| One right after another | 406 (191-488) | 225 (130-684) |

Five of the ten begin with a sentence that is said in two; a sentence said whole is the same sound to the bit.

## Products off a Mac: nothing gained, nothing changed

The engine built as elsewhere, with no matrix unit and its products shared out over threads, on the same Mac; it was not run on
Linux. Tried: every product under 200 000 multiplications computed where it is asked for, as those of `kernels::product` are.
Three runs each, seconds by the clock and of the processor:

| | Threads | Before | After |
| --- | --- | --- | --- |
| The same hearings of four Russian clips | 4  | 9.35-10.41, 20.1-23.4  | 9.39-11.11, 20.7-23.9 |
|                                         | 10 | 10.01-13.19, 38.2-41.4 | 9.84-10.11, 35.9-36.7 |
| Ten minutes of a quiet room             | 4  | 1.79-2.21, 1.8-2.1     | 1.59-1.94, 1.6-1.9    |
|                                         | 10 | 1.72-1.93, 1.7-1.9     | 1.58-1.95, 1.6-1.9    |

So few rows are one piece of work, which wakes no other thread. All of it on one thread takes 15.0 to 15.4 s for the same clips,
and shared out from 16 million on 11.3 to 12.1. Numbers bent on threads (`kernels::bent`) were tried from sizes of 16 384 to
all on one: the first sound of a text came after 199 to 215 ms, with no order in it.
