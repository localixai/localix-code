//! Asks about the app that is in front once some seconds have passed, and prints the last answer: to try a question on a real
//! app, in a virtual machine. The program that runs it needs the leave to control the computer.
//!
//! ```sh
//! desk 5 look
//! desk 5 around '{"most":2000}'
//! desk 5 around '{"waits":"Saved","within":5000}'
//! desk 5 outline '{"place":"system"}'
//! desk 5 outline '{}' act '{"op":"type","ref":"e4","value":"Hello"}'
//! desk 5 shot '{"to":"/tmp/window.jpg"}'
//! ```
//!
//! `look` is asked first, whatever is asked for. A `ref` with no `epoch` is of the last outline, and `=Save` is the control that
//! outline calls so. `pause` lets so many milliseconds pass. How long each answer took is told beside, in milliseconds.

#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "the answers come on the main thread, whose loop only the system can run"
)]
mod run {
    use std::ffi::c_void;
    use std::sync::mpsc::{Receiver, channel};
    use std::time::Instant;

    use localix_desk::{Desk, desk};
    use serde_json::Value;

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        #[link_name = "kCFRunLoopDefaultMode"]
        static MODE: *const c_void;
        fn CFRunLoopRunInMode(mode: *const c_void, seconds: f64, once: bool) -> i32;
    }

    /// Lets the main thread do what it is given, for so long.
    fn turn(seconds: f64) {
        // SAFETY: called on the main thread, with the system's own mode.
        unsafe { CFRunLoopRunInMode(MODE, seconds, false) };
    }

    type Answer = Result<Value, String>;

    fn ask(desk: &dyn Desk, what: &str, args: Value) -> Answer {
        let (said, heard): (_, Receiver<Answer>) = channel();
        desk.ask(what, args, Box::new(move |came| drop(said.send(came))));
        for _ in 0..30_000 {
            turn(0.002);
            if let Ok(came) = heard.try_recv() {
                return came;
            }
        }
        Err("no answer in a minute".to_owned())
    }

    /// The window's picture, into a file.
    fn shot(desk: &dyn Desk, to: &Value) -> Answer {
        let to = to.as_str().ok_or("a picture goes `to` a file")?;
        let (said, heard) = channel();
        desk.shot(Box::new(move |shot| drop(said.send(shot))));
        for _ in 0..300 {
            turn(0.05);
            if let Ok(shot) = heard.try_recv() {
                let shot = shot.ok_or("unseen")?;
                std::fs::write(to, &shot).map_err(|why| why.to_string())?;
                return Ok(Value::from(shot.len()));
            }
        }
        Err("no picture in a quarter of a minute".to_owned())
    }

    /// The ref of what an outline calls `name`, a control before words.
    fn called(outline: &Value, name: &str) -> Option<Value> {
        let all = outline.get("elements")?.as_array()?;
        let (words, controls): (Vec<&Value>, Vec<&Value>) = all
            .iter()
            .filter(|one| one["name"].as_str() == Some(name))
            .partition(|one| one["role"] == "text");
        controls.first().or(words.first())?.get("ref").cloned()
    }

    pub(super) fn run() -> Answer {
        let mut said = std::env::args().skip(1);
        let seconds = said.next().and_then(|n| n.parse().ok());
        let seconds: f64 =
            seconds.ok_or("usage: desk <seconds> <question> [json] [<question> <json>]...")?;
        let desk = desk().ok_or("this system has no strategy")?;
        turn(seconds);
        let mut answer = ask(&*desk, "look", Value::Object(serde_json::Map::new()))?;
        let mut outline = Value::Null;
        while let Some(what) = said.next() {
            let args = said.next().unwrap_or_else(|| "{}".to_owned());
            let mut args: Value = serde_json::from_str(&args).map_err(|why| why.to_string())?;
            if let Some(name) = args["ref"].as_str().and_then(|told| told.strip_prefix('=')) {
                let found = called(&outline, name).ok_or("the outline has no such control")?;
                args["ref"] = found;
            }
            if args.get("ref").is_some() && args.get("epoch").is_none() {
                args["epoch"] = outline["epoch"].clone();
            }
            if what == "pause" {
                turn(args.as_f64().unwrap_or_default() / 1000.0);
                continue;
            }
            let from = Instant::now();
            if what == "shot" {
                answer = shot(&*desk, &args["to"])?;
            } else if what != "look" {
                answer = ask(&*desk, &what, args)?;
            }
            eprintln!("{what} {:.1}", from.elapsed().as_secs_f64() * 1000.0);
            if answer.get("epoch").is_some() {
                outline = answer.clone();
            }
        }
        Ok(answer)
    }
}

#[cfg(target_os = "macos")]
fn main() -> Result<(), String> {
    println!("{:#}", run::run()?);
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn main() {}
