# Bench results

What `benches/compare.sh` measured (AGENTS.md V8, D8): one `<stamp>-localixd.json` per full run,
with the machine, the versions, the plan and every run's value, and the same as
`<stamp>-localixd.md`. A figure quoted anywhere comes from a file here. A `--quick` run, or one of
some workloads alone (`--only`), writes nothing unless given `--out`.

A change to a hot path is measured before and after in turn, one daemon then the other, so that
what else the machine does falls on both (`--rust <executable>` names the daemon). Its two series
are kept as one dated `.md` that says what was compared and how.
