# The latest run

2026-12-10, localix-code vscode-v0.6.0-14-g63f349b0 with changes not yet committed, on Apple M5 (macOS 26.6.2), rustc 1.100.0, every core built with opt-level 3, fat LTO and one codegen unit.

| engine | what it is | version |
|---|---|---:|
| localix-code | this tree's core: libghostty-vt behind `localix_code::terminal::Core`, fed | ghostty-vt-sys 0.9.0+ghostty-vt.1.0.1 |
| localix-code, framed | the same, and a view's frame (`Render::frame`) after every read, as the app takes one each time it wakes | |
| alacritty_terminal | alacritty's core with its `vte` parser | 0.26.0 |
| wezterm-term | wezterm's core, from its repository | 89e01990 |
| rio-vt | rio's core without its renderer and window | 0.5.32 |
| vt100 | a small parser and screen: the floor | 0.18.1 |

## Throughput

Each workload fed 4 KiB at a time into a fresh 120 by 40 terminal with 10,000 rows of history, each engine in a process of its own; MB/s is 10^6 bytes a second, the median of 5 rounds after one round thrown away.

| workload | what it is | size |
|---|---|---:|
| ascii | numbered lines, as `seq` prints | 16.0 MiB |
| dense | every cell its own colour: truecolor text on a 256-colour ground | 16.0 MiB |
| scroll-region | lines written into a scroll region, scrolled both ways | 16.0 MiB |
| cursor | short words written all over the screen, the cursor moved each time | 16.0 MiB |
| unicode | CJK, emoji joined and with VS16, combining marks | 16.0 MiB |
| tui | full-screen frames on the other screen, each in a synchronized update | 16.0 MiB |
| long-line | lines of 64 KiB, each wrapped over 546 rows | 16.0 MiB |
| recorded | the app's recorded sessions, one after another | 16.0 MiB |

### MB/s, the median

| workload | localix-code | localix-code, framed | alacritty_terminal | wezterm-term | rio-vt | vt100 | localix-code vs alacritty_terminal | localix-code vs the fastest other |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| ascii | 399 | 145 | 170 | 48 | 538 | 46 | 2.35x | 0.74x (rio-vt) |
| dense | 447 | 72 | 399 | 214 | 358 | 417 | 1.12x | 1.07x (vt100) |
| scroll-region | 917 | 164 | 248 | 61 | 686 | 180 | 3.69x | 1.34x (rio-vt) |
| cursor | 290 | 115 | 216 | 43 | 315 | 169 | 1.34x | 0.92x (rio-vt) |
| unicode | 223 | 84 | 140 | 58 | 114 | 99 | 1.60x | 1.60x (alacritty_terminal) |
| tui | 656 | 171 | 265 | 43 | 677 | 95 | 2.47x | 0.97x (rio-vt) |
| long-line | 526 | 76 | 170 | 33 | 521 | 112 | 3.10x | 1.01x (rio-vt) |
| recorded | 194 | 50 | 66 | 14 | 139 | 34 | 2.92x | 1.40x (rio-vt) |

### MB/s, the best round

| workload | localix-code | localix-code, framed | alacritty_terminal | wezterm-term | rio-vt | vt100 |
|---|---:|---:|---:|---:|---:|---:|
| ascii | 402 | 147 | 173 | 48 | 579 | 46 |
| dense | 450 | 74 | 412 | 215 | 359 | 439 |
| scroll-region | 923 | 171 | 252 | 63 | 688 | 180 |
| cursor | 291 | 117 | 219 | 43 | 317 | 170 |
| unicode | 228 | 85 | 151 | 63 | 118 | 104 |
| tui | 668 | 173 | 268 | 51 | 727 | 167 |
| long-line | 612 | 107 | 224 | 45 | 589 | 131 |
| recorded | 227 | 59 | 92 | 16 | 173 | 35 |

### Instructions retired per byte (the same on every run)

| workload | localix-code | localix-code, framed | alacritty_terminal | wezterm-term | rio-vt | vt100 |
|---|---:|---:|---:|---:|---:|---:|
| ascii | 72.1 | 214.8 | 109.6 | 586.7 | 61.3 | 587.8 |
| dense | 48.5 | 455.1 | 61.4 | 130.7 | 71.0 | 62.8 |
| scroll-region | 28.8 | 186.5 | 109.9 | 537.4 | 31.7 | 192.0 |
| cursor | 63.3 | 217.7 | 96.1 | 611.8 | 67.5 | 156.7 |
| unicode | 80.1 | 262.6 | 118.9 | 368.2 | 197.5 | 183.4 |
| tui | 33.5 | 163.8 | 93.0 | 544.0 | 36.0 | 165.6 |
| long-line | 30.3 | 213.7 | 103.3 | 523.7 | 29.9 | 187.5 |
| recorded | 87.4 | 239.6 | 111.8 | 891.3 | 64.4 | 466.4 |

### The last screen, against localix-code's

| workload | last screen |
|---|---|
| ascii | every engine ends on localix-code's screen and cursor |
| dense | every engine ends on localix-code's screen and cursor |
| scroll-region | every engine ends on localix-code's screen and cursor |
| cursor | other than localix-code's: vt100 (row 1: "c/main.rsailets     matcompilingh   Ok(())                                   mwarning passed", not "c/main.rsailets    matccompilingh   Ok(())                                   mwarning passed") |
| unicode | other than localix-code's: wezterm-term (row 38: "한국어 naïve Привет 終端機 a\u{308}\u{323} 🏳\u{fe0f}\u{200d}🌈 🏳\u{fe0f}🌈 👍🏽 👨\u{200d}👩\u{200d}👧\u{200d}👦 👍🏽 😀", not "한국어 naïve Привет 終端機 a\u{308}\u{323} 🏳\u{fe0f}\u{200d}🌈 🏳\u{fe0f}\u{200d}🌈 👍🏽 👨\u{200d}👩\u{200d}👧\u{200d}👦 👍🏽 😀") |
| tui | every engine ends on localix-code's screen and cursor |
| long-line | every engine ends on localix-code's screen and cursor |
| recorded | every engine ends on localix-code's screen and cursor |

## Peak memory

What a terminal holds, in MiB: the most memory a process held resident as it fed one engine one workload from a file, 4 KiB at a time, less what the same binary holds feeding nothing (its floor, the last columns).

| workload | localix-code | localix-code, framed | alacritty_terminal | wezterm-term | rio-vt | vt100 | localix-code vs alacritty_terminal | floor: engine | floor: engine-apart |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ascii | 10.7 | 12.4 | 32.1 | 4.5 | 10.5 | 7.8 | 0.33x | 1.7 | 1.5 |
| dense | 14.8 | 17.4 | 19.4 | 75.0 | 15.6 | 20.4 | 0.76x | 1.7 | 1.5 |
| scroll-region | 0.7 | 2.4 | 3.6 | 2.1 | 1.4 | 0.2 | 0.20x | 1.7 | 1.5 |
| cursor | 2.9 | 4.6 | 9.9 | 2.0 | 3.4 | 8.7 | 0.30x | 1.7 | 1.5 |
| unicode | 12.3 | 14.2 | 35.3 | 5.2 | 11.0 | 22.3 | 0.35x | 1.7 | 1.5 |
| tui | 0.8 | 2.6 | 0.5 | 1.0 | 1.0 | 0.5 | 1.66x | 1.7 | 1.5 |
| long-line | 10.8 | 12.7 | 32.1 | 5.7 | 10.5 | 40.3 | 0.33x | 1.7 | 1.5 |
| recorded | 11.2 | 13.1 | 32.4 | 5.5 | 11.1 | 2.8 | 0.34x | 1.7 | 1.5 |

## Keystroke to frame

| Path | Median ms | p99 ms | Max ms | |
| --- | --: | --: | --: | --- |
| daemon | 0.35 | 3.78 | 7.68 | 500 keys |
