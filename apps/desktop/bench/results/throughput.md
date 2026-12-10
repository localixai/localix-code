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
