//! What is done to a device by its program's commands: started, made, stopped and deleted. Each
//! answers with the devices as they are after it, or with why it was not done, in the program's
//! own words.

use std::time::Duration;

use localixd_contracts::ext::screens::{ScreenId, ScreenOs};
use localixd_core::ScreensAnswer;

use super::Twin;
use super::rows::free;

/// How long a device may take to boot: an emulator from nothing takes a minute or two.
const START_WITHIN: Duration = Duration::from_secs(300);
/// How long one may take to stop: a machine suspended writes its memory to the disk.
const STOP_WITHIN: Duration = Duration::from_secs(120);
/// How long one may take to be made: the first Linux machine downloads and prepares its system.
const MAKE_WITHIN: Duration = Duration::from_mins(30);

impl Twin {
    /// Starts a device; the devices once it is up.
    pub(crate) async fn start(&self, id: &ScreenId) -> ScreensAnswer {
        match self.ask(&["up", id.as_str()], START_WITHIN).await {
            Ok(_) => self.list().await,
            Err(why) => ScreensAnswer::Refused(why),
        }
    }

    /// Makes a device of `os`, named by its kind; it and the devices once it is there. The program's
    /// own words where it needs what this machine has not (Xcode, Android Studio, a phone made in it).
    pub(crate) async fn create(&self, os: ScreenOs) -> ScreensAnswer {
        let (kind, system) = match os {
            ScreenOs::Ios => ("iphone", "ios"),
            ScreenOs::Android => ("android", "android"),
            ScreenOs::Linux => ("linux", "linux"),
        };
        let made = async {
            let id = free(kind, &self.rows().await?)?;
            let args = ["create", id.as_str(), "--os", system];
            self.ask(&args, MAKE_WITHIN).await?;
            Ok::<_, String>(id)
        };
        match made.await {
            Ok(id) => match self.list().await {
                ScreensAnswer::Listed(devices) => ScreensAnswer::Created(id, devices),
                refused @ (ScreensAnswer::Created(..)
                | ScreensAnswer::Opened(_)
                | ScreensAnswer::Refused(_)
                | ScreensAnswer::Failed(_)) => refused,
            },
            Err(why) => ScreensAnswer::Refused(why),
        }
    }

    /// Stops a device, kept as it runs where the program can; the devices once it is down.
    pub(crate) async fn stop(&self, id: &ScreenId) -> ScreensAnswer {
        let suspendable = self.rows().await.is_ok_and(|rows| {
            rows.into_iter()
                .filter(|row| row.name == *id)
                .any(|row| row.machine.unwrap_or_default().suspendable)
        });
        let args: &[&str] = if suspendable {
            &["down", id.as_str(), "--suspend"]
        } else {
            &["down", id.as_str()]
        };
        match self.ask(args, STOP_WITHIN).await {
            Ok(_) => self.list().await,
            Err(why) => ScreensAnswer::Refused(why),
        }
    }

    /// Deletes a device with all that is in it, stopped by the program where it runs; the devices
    /// once it is gone.
    pub(crate) async fn remove(&self, id: &ScreenId) -> ScreensAnswer {
        match self.ask(&["rm", id.as_str()], STOP_WITHIN).await {
            Ok(_) => self.list().await,
            Err(why) => ScreensAnswer::Refused(why),
        }
    }
}
