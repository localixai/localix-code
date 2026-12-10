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
