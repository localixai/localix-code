//! A turn as it streams, through `localixd serve` with clients of their own processes, so the CPU
//! counted is the daemon's alone: what an update costs it with one watcher and with several, how
//! late a word reaches the client, how long a turn's end holds back, what another client waits
//! meanwhile, and a watcher that comes back to where it was.

use super::{Runs, Subject, put, put_median};
use crate::client::{initialize, new_session, open_page, open_tail, turn, update_of};
use crate::daemon::{Daemon, Heard, Served};
use crate::home::{Home, Store};
use crate::stats::{ms, quantile_of};
use crate::{Failure, Plan};
use serde_json::{Value, json};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// How many turns the tool calls of one measure are said in: each within what a session's stream
/// keeps, as a person's turns are.
const TURNS: u32 = 4;

/// A turn read to its end: the moments its last update and its end were read, and the cursor of
/// its first update.
struct Flood {
    last: SystemTime,
    end: SystemTime,
    first: String,
}

/// (9) What `plan.updates` updates cost the daemon: text chunks and finished tool calls with one
/// watcher, the same tool calls with `plan.watchers`; how long after a turn's last update its end
/// comes; and a watcher's return to a cursor from before the last turn.
pub(crate) fn cost(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let home = Home::new(&plan.harness, Store::EMPTY)?;
    let work = home.work();
    let served = Served::start(&subject.command, &home)?;
    let mut first = served.join(&home)?;
    initialize(&mut first)?;
    let talk = new_session(&mut first, &work)?;
    turn(&mut first, &talk, "say warm")?;
    let text = spent(&served, || {
        flood(&mut first, &talk, &format!("slow {} 0", plan.updates))
    })?;
    put(runs, "text_cpu_us", text.0 / f64::from(plan.updates));

    let tools = new_session(&mut first, &work)?;
    let each = plan.updates / TURNS;
    let said = format!("flood {each} {}", plan.update_bytes);
    let mut ends = Vec::new();
    let mut calls = 0.0;
    let mut cursor = String::new();
    for _ in 0..TURNS {
        let (cpu, flood) = spent(&served, || flood(&mut first, &tools, &said))?;
        calls += cpu;
        ends.push(ms(flood.end.duration_since(flood.last).unwrap_or_default()));
        cursor = flood.first;
    }
    put(runs, "tool_cpu_us", calls / f64::from(each * TURNS));
    put_median(runs, "turn_end_ms", &ends)?;

    let mut others = Vec::new();
    for _ in 1..plan.watchers {
        let mut other = served.join(&home)?;
        initialize(&mut other)?;
        let at = Instant::now();
        open_page(&mut other, &tools, &work, Some(&cursor))?;
        others.push((other, ms(at.elapsed())));
    }
    let back: Vec<f64> = others.iter().map(|(_, waited)| *waited).collect();
    put_median(runs, "return_ms", &back)?;
    let many = watched(&served, &mut first, &mut others, &tools, &said)?;
    put(runs, "tool_cpu_many_us", many / f64::from(each));
    Ok(())
}

/// The CPU microseconds one turn of `said` costs with every client watching, each reading it to
/// its end.
fn watched(
    served: &Served,
    first: &mut Daemon,
    others: &mut [(Daemon, f64)],
    session: &str,
    said: &str,
) -> Result<f64, Failure> {
    let (cpu, ()) = spent(served, || {
        std::thread::scope(|scope| {
            let reading: Vec<_> = others
                .iter_mut()
                .map(|(other, _)| scope.spawn(move || to_the_end(other, session).map(drop)))
                .collect();
            let asked = flood(first, session, said).map(drop);
            for reader in reading {
                reader
                    .join()
                    .unwrap_or_else(|_panicked| Err(Failure::new("a watcher's thread ended")))?;
            }
            asked
        })
    })?;
    Ok(cpu)
}

/// The daemon's CPU time over `work`, in microseconds, with what `work` gave.
fn spent<T>(
    served: &Served,
    work: impl FnOnce() -> Result<T, Failure>,
) -> Result<(f64, T), Failure> {
    let before = served.sample()?;
    let done = work()?;
    let after = served.sample()?;
    let spent = after.cpu_ms.saturating_sub(before.cpu_ms);
    Ok((crate::stats::millis(spent) * 1000.0, done))
}

/// Sends the prompt `said` and reads its turn to the end.
fn flood(daemon: &mut Daemon, session: &str, said: &str) -> Result<Flood, Failure> {
    let params = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": said }] });
    daemon.send("session/prompt", &params)?;
    to_the_end(daemon, session)
}

/// Reads a session's updates until its turn's end.
fn to_the_end(daemon: &mut Daemon, session: &str) -> Result<Flood, Failure> {
    let mut last = None;
    let mut first = None;
    loop {
        let Heard { at, message } = daemon.next()?;
        if message.get("error").is_some() {
            return Err(Failure::new(format!("a turn was refused: {message}")));
        }
        let Some(kind) = update_of(&message, session) else {
            continue;
        };
        if kind != "state_update" {
            last = Some(at);
            if first.is_none() {
                first = message["params"]["_meta"]["ai.localix/cursor"]
                    .as_str()
                    .map(str::to_owned);
            }
        } else if message["params"]["update"]["state"] == "idle" {
            return Ok(Flood {
                last: last.unwrap_or(at),
                end: at,
                first: first.ok_or_else(|| Failure::new("a turn's updates have no cursor"))?,
            });
        }
    }
}

/// (10) How late a word said by the agent reaches the client: words `plan.gap` apart, as a fast
/// model says them, and words far enough apart that each goes alone.
pub(crate) fn lag(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let home = Home::new(&plan.harness, Store::EMPTY)?;
    let served = Served::start(&subject.command, &home)?;
    let mut daemon = served.join(&home)?;
    initialize(&mut daemon)?;
    let session = new_session(&mut daemon, &home.work())?;
    turn(&mut daemon, &session, "say warm")?;
    let alone = lags(&mut daemon, &session, "stamps 60 40")?;
    put_median(runs, "word_alone_p50_ms", &alone)?;
    let said = format!("stamps {} {}", plan.words, plan.gap.as_millis());
    let words = lags(&mut daemon, &session, &said)?;
    let p50 = put_median(runs, "word_p50_ms", &words)?;
    let p99 = quantile_of(&words, 990).unwrap_or(p50);
    put(runs, "word_p99_ms", p99);
    Ok(())
}

/// Runs the turn `said` (`stamps`) and gives how late each of its words came, in milliseconds.
fn lags(daemon: &mut Daemon, session: &str, said: &str) -> Result<Vec<f64>, Failure> {
    let params = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": said }] });
    daemon.send("session/prompt", &params)?;
    let mut lags = Vec::new();
    loop {
        let Heard { at, message } = daemon.next()?;
        let update = &message["params"]["update"];
        match update_of(&message, session) {
            Some("agent_message_chunk") => lags.extend(late(update, at)),
            Some("state_update") if update["state"] == "idle" => return Ok(lags),
            _ => {}
        }
    }
}

/// How long before `at` each moment in a chunk's text was.
fn late(update: &Value, at: SystemTime) -> Vec<f64> {
    let read = at.duration_since(UNIX_EPOCH).unwrap_or_default();
    let text = update["content"]["text"].as_str().unwrap_or_default();
    text.split_whitespace()
        .filter_map(|word| word.parse().ok().map(Duration::from_micros))
        .map(|said| ms(read.saturating_sub(said)))
        .collect()
}

/// (11) What another client waits while a long turn streams and ends: `session/list` asked again
/// as soon as it is answered, its p99 and its slowest.
pub(crate) fn beside(subject: &Subject, plan: &Plan, runs: &mut Runs) -> Result<(), Failure> {
    let home = Home::new(&plan.harness, Store::EMPTY)?;
    let served = Served::start(&subject.command, &home)?;
    let mut busy = served.join(&home)?;
    initialize(&mut busy)?;
    let session = new_session(&mut busy, &home.work())?;
    let mut asking = served.join(&home)?;
    initialize(&mut asking)?;
    let over = AtomicBool::new(false);
    let said = format!("flood {} {}", plan.updates / TURNS, plan.update_bytes);
    let waits = std::thread::scope(|scope| {
        let asked = scope.spawn(|| {
            let mut waits = Vec::new();
            while !over.load(Ordering::Relaxed) {
                let at = Instant::now();
                asking.request("session/list", &json!({}))?;
                waits.push(ms(at.elapsed()));
            }
            Ok::<_, Failure>(waits)
        });
        let ran = streamed(&mut busy, &session, &said, &home.work());
        over.store(true, Ordering::Relaxed);
        let waits = asked
            .join()
            .unwrap_or_else(|_panicked| Err(Failure::new("the asking thread ended")))?;
        ran.map(|()| waits)
    })?;
    let p99 = quantile_of(&waits, 990).ok_or_else(|| Failure::new("nothing was asked"))?;
    put(runs, "beside_p99_ms", p99);
    let most = quantile_of(&waits, 1000).unwrap_or(p99);
    put(runs, "beside_max_ms", most);
    Ok(())
}

/// Two turns of `said`, and the session opened again from its tail: all a long chat asks of the
/// daemon's one task.
fn streamed(daemon: &mut Daemon, session: &str, said: &str, work: &Path) -> Result<(), Failure> {
    for _ in 0..2 {
        flood(daemon, session, said)?;
    }
    open_tail(daemon, session, work)
}
