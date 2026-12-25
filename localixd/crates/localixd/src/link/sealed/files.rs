//! A served stream's `files` channels (`docs/channels.md`, "Files"): each the bytes of one file,
//! from any place of it, as its device takes them: a film played on a phone. The file is found as
//! every files call finds one ([`Finder`]), for the device's grant as access's files say it at the
//! open; as grants change each open reading is held to them again, `RESET 403` (S1). A path that
//! never answers holds one of the stream's [`MOST`] files and its blocking thread, never the
//! stream: the open and every read are given up on in time, and a file nobody goes on reading is
//! closed, so its disk may be ejected (S6).

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use localixd_channels::{ChannelId, Class, DATA_MOST, Discipline};
use localixd_contracts::access::DeviceGrant;
use localixd_files::bounded::READ_DEADLINE;
use localixd_fs::tree::OpenFile;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::task::JoinHandle;

use super::grant::GrantNow;
use super::streams::{Refusal, Room, Tell};
use crate::reading::{Asked, Finder, Found, NotFound, may_read};

/// How many files a stream has open at once, those whose disk has not answered among them.
const MOST: usize = 16;
/// The most read from a file at once.
const CHUNK: u64 = 64 * 1024;
/// How long a file stays open while its device takes nothing of what waits.
const IDLE: Duration = Duration::from_secs(30);

const BAD: Refusal = (400, "bad params");
const NOT_ALLOWED: Refusal = (403, "not allowed");
const UNREAD: Refusal = (500, "the file could not be read");

/// One of the stream's files: held by its task and by each blocking call it makes, so a read the
/// disk never answers counts until it ends.
type Slot = Arc<OwnedSemaphorePermit>;

/// What a reading's task tells the carrier.
pub(super) enum FileEvent {
    /// The file in this root is open and answers so.
    Opened(ChannelId, String, Vec<u8>),
    /// The channel is refused.
    Refused(ChannelId, Refusal),
    /// The file's next bytes.
    Read(ChannelId, Vec<u8>),
    /// Every byte asked for was given.
    Whole(ChannelId),
    /// The reading ends before that.
    Broken(ChannelId, Refusal),
}

/// Where a reading's file is, which each change of the grant is held to.
enum At {
    /// Looked for still.
    Sought,
    /// Looked for still, the device's grant this since; none lets it in no more.
    Regranted(Option<DeviceGrant>),
    /// In this root, by its real path.
    Root(String),
}

struct Reading {
    at: At,
    room: Room,
    /// Every byte was handed on: it is over once they are sent.
    whole: bool,
    task: JoinHandle<()>,
}

/// The stream's open files.
pub(super) struct Files {
    open: BTreeMap<ChannelId, Reading>,
    slots: Arc<Semaphore>,
    tell: Tell,
}

impl Files {
    /// None open; what the readings say goes to `tell`.
    pub(super) fn new(tell: Tell) -> Self {
        Self {
            open: BTreeMap::new(),
            slots: Arc::new(Semaphore::new(MOST)),
            tell,
        }
    }

    /// The device opened `files` channel `id` with `params`: its file looked for, and how many
    /// bytes may come before its first credit; or why not, as the channel's refusal.
    pub(super) fn open(
        &mut self,
        id: ChannelId,
        params: &[u8],
        (grant, find): (GrantNow, Finder),
    ) -> Result<u32, Refusal> {
        let asked: Asked = serde_json::from_slice(params).map_err(|_bad| BAD)?;
        let window = asked.first_window();
        let slot = Arc::clone(&self.slots)
            .try_acquire_owned()
            .map_err(|_none| (429, "too many files are open"))?;
        let room = Room::new();
        let task = tokio::spawn(carry(
            (id, asked),
            (grant, find),
            (room.free(), Arc::new(slot)),
            self.tell.clone(),
        ));
        let reading = Reading {
            at: At::Sought,
            room,
            whole: false,
            task,
        };
        self.open.insert(id, reading);
        Ok(window)
    }

    /// The channel is gone: its file is closed.
    pub(super) fn closed(&mut self, id: ChannelId) {
        if let Some(reading) = self.open.remove(&id) {
            reading.task.abort();
        }
    }

    /// Whether any file is open.
    pub(super) fn any(&self) -> bool {
        !self.open.is_empty()
    }

    /// Whether `id` is a file of this stream.
    pub(super) fn holds(&self, id: ChannelId) -> bool {
        self.open.contains_key(&id)
    }

    /// The files a device of `grant` may not go on reading. One still being looked for is held to
    /// it as it opens, since nothing says yet where it leads.
    fn denied(&mut self, grant: Option<&DeviceGrant>) -> Vec<ChannelId> {
        let mut denied = Vec::new();
        for (id, reading) in &mut self.open {
            match &reading.at {
                At::Root(root) if may_read(grant, root) => {}
                At::Root(_) => denied.push(*id),
                At::Sought | At::Regranted(_) => reading.at = At::Regranted(grant.cloned()),
            }
        }
        denied
    }

    /// File `id` is found in `root`: whether the grant, where it changed meanwhile, lets it be read.
    fn found(&mut self, id: ChannelId, root: String) -> bool {
        let Some(reading) = self.open.get_mut(&id) else {
            return false;
        };
        let may = match &reading.at {
            At::Regranted(grant) => may_read(grant.as_ref(), &root),
            At::Sought | At::Root(_) => true,
        };
        reading.at = At::Root(root);
        may
    }

    /// After a flush: what left each channel lets its file be read on, and one whose last bytes
    /// left is over.
    pub(super) fn sent(&mut self, pending: impl Fn(ChannelId) -> usize) {
        self.open.retain(|id, reading| {
            let waits = pending(*id);
            reading.room.sent(waits);
            !(reading.whole && waits == 0)
        });
    }
}

/// One reading: its file found and open, then its bytes as the channel has room for them.
async fn carry(
    (id, asked): (ChannelId, Asked),
    (grant, find): (GrantNow, Finder),
    (room, slot): (Arc<Semaphore>, Slot),
    tell: Tell,
) {
    let grant = grant.await;
    let sought = on_disk(&slot, move || {
        let found = find(&asked, grant.as_ref()).map_err(refusal_of)?;
        let answer = serde_json::to_vec(&found.stamp).map_err(|_unwritten| UNREAD)?;
        Ok((found, answer))
    });
    let (found, answer) = match sought.await {
        Ok(found) => found,
        Err(refusal) => {
            tell.say(FileEvent::Refused(id, refusal)).await;
            return;
        }
    };
    let Found {
        file, bytes, root, ..
    } = found;
    let opened = FileEvent::Opened(id, root, answer);
    if !tell.say(opened).await {
        return;
    }
    let ended = match read(id, (file, bytes), (&room, &slot), &tell).await {
        Ok(()) => FileEvent::Whole(id),
        Err(refusal) => FileEvent::Broken(id, refusal),
    };
    tell.say(ended).await;
}

/// `work` on the disk, off the async threads and given up on in time. `slot` stays taken until the
/// work has really ended, however late.
async fn on_disk<T: Send + 'static>(
    slot: &Slot,
    work: impl FnOnce() -> Result<T, Refusal> + Send + 'static,
) -> Result<T, Refusal> {
    let held = Arc::clone(slot);
    let done = localixd_fs::bounded(READ_DEADLINE, move || {
        let done = work();
        drop(held);
        Ok(done)
    });
    done.await.unwrap_or(Err(UNREAD))
}

/// What a channel is refused with for want of its file.
const fn refusal_of(why: NotFound) -> Refusal {
    match why {
        NotFound::Unnamed => BAD,
        NotFound::Denied => NOT_ALLOWED,
        NotFound::Missing => (410, "no such file"),
        NotFound::Unread => UNREAD,
    }
}

/// `bytes` of `file` to the carrier, each part read only once the channel has room for it.
async fn read(
    id: ChannelId,
    (mut file, mut bytes): (OpenFile, u64),
    (room, slot): (&Semaphore, &Slot),
    tell: &Tell,
) -> Result<(), Refusal> {
    while bytes > 0 {
        let most = bytes.min(CHUNK);
        if !has_room(room, most).await {
            return Err((408, "nobody took it in time"));
        }
        let read = on_disk(slot, move || {
            let part = file.next(most).map_err(|_unread| UNREAD)?;
            Ok((file, part))
        });
        let (back, part) = read.await?;
        file = back;
        if u64::try_from(part.len()) != Ok(most) {
            return Err((409, "the file ended early"));
        }
        bytes -= most;
        if !tell.say(FileEvent::Read(id, part)).await {
            return Ok(());
        }
    }
    Ok(())
}

/// Takes room for `bytes`, a frame's at a time; false once none came free for [`IDLE`].
async fn has_room(room: &Semaphore, bytes: u64) -> bool {
    let mut left = usize::try_from(bytes).unwrap_or(usize::MAX);
    while left > 0 {
        let piece = left.min(DATA_MOST);
        let permits = u32::try_from(piece).unwrap_or(u32::MAX);
        match tokio::time::timeout(IDLE, room.acquire_many(permits)).await {
            Ok(Ok(permit)) => permit.forget(),
            Ok(Err(_)) | Err(_) => return false,
        }
        left -= piece;
    }
    true
}

impl super::Carrier {
    /// The device opened a `files` channel.
    pub(super) fn open_file(&mut self, id: ChannelId, params: &[u8]) -> Result<(), Refusal> {
        let given = (self.grant_now(), Arc::clone(&self.find));
        let window = self.files.open(id, params, given)?;
        self.endpoint.session().start_within(id, window);
        Ok(())
    }

    /// What a reading's task said.
    pub(super) fn file_event(&mut self, event: FileEvent) {
        match event {
            FileEvent::Opened(id, root, answer) => self.file_opened(id, root, &answer),
            FileEvent::Refused(id, (code, reason)) => {
                let _refused = self.endpoint.reject(id, code, reason);
                self.files.closed(id);
            }
            FileEvent::Read(id, bytes) => {
                if let Some(reading) = self.files.open.get_mut(&id) {
                    reading.room.handed(bytes.len());
                }
                if self.endpoint.session().send(id, &bytes).is_err() {
                    self.files.closed(id);
                }
            }
            FileEvent::Whole(id) => {
                let _ended = self.endpoint.session().end(id);
                if let Some(reading) = self.files.open.get_mut(&id) {
                    reading.whole = true;
                }
            }
            FileEvent::Broken(id, refusal) => self.end_file(id, refusal),
        }
    }

    /// File `id` is open in `root`: its channel answers so, unless the device may read there no more.
    fn file_opened(&mut self, id: ChannelId, root: String, answer: &[u8]) {
        if !self.files.found(id, root) {
            return self.end_file(id, NOT_ALLOWED);
        }
        // The device sends nothing on it: what came before the answer is let go unread.
        let class = (answer, Class::Bulk);
        if self.endpoint.accept(id, class, Discipline::Stream).is_err() {
            self.files.closed(id);
        }
    }

    /// The device's grant is `grant` now: the files it may not go on reading are closed.
    pub(super) fn narrow_files(&mut self, grant: Option<&DeviceGrant>) {
        for id in self.files.denied(grant) {
            self.end_file(id, NOT_ALLOWED);
        }
    }

    /// Ends the channel of file `id`, whatever waited on it with it, for `refusal`.
    fn end_file(&mut self, id: ChannelId, (code, reason): Refusal) {
        // One still being looked for is not answered yet.
        if self.endpoint.reject(id, code, reason).is_err() {
            let _reset = self.endpoint.session().reset(id, code, reason);
        }
        self.files.closed(id);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::sync_channel;

    use super::*;

    /// A grant that changes while a file is looked for is what the file is held to as it opens: a
    /// change that leaves the device its right there closes nothing (S1).
    #[tokio::test]
    async fn a_grant_that_changes_while_a_file_is_looked_for_holds_it_as_it_opens() {
        let mut files = Files::new(crate::link::sealed::streams::queue().0);
        let find: Finder = Arc::new(|_, _| Err(NotFound::Missing));
        for (id, grant, may) in [(1, Some(DeviceGrant::local()), true), (3, None, false)] {
            let asked = br#"{"root":"/films","path":"a.mp4"}"#;
            let pending: GrantNow = Box::pin(std::future::pending());
            files.open(id, asked, (pending, Arc::clone(&find))).unwrap();
            assert_eq!(files.denied(grant.as_ref()), Vec::<ChannelId>::new());
            assert_eq!(files.found(id, "/films".to_owned()), may);
            files.closed(id);
        }
    }

    /// "A read the disk never answers counts among the 16 until it does": given up on in time, its
    /// blocking thread still stands.
    #[tokio::test(start_paused = true)]
    async fn a_read_the_disk_never_answers_keeps_its_place_until_it_ends() {
        let slots = Arc::new(Semaphore::new(1));
        let slot: Slot = Arc::new(Arc::clone(&slots).try_acquire_owned().unwrap());
        let (answer, disk) = sync_channel::<()>(1);
        let reading = tokio::spawn(async move {
            let read = on_disk(&slot, move || {
                // The disk that answers once the test says so.
                disk.recv().map_err(|_gone| UNREAD)
            });
            read.await
        });
        tokio::task::yield_now().await;
        tokio::time::advance(READ_DEADLINE + Duration::from_millis(1)).await;
        assert_eq!(reading.await.unwrap(), Err(UNREAD));
        assert_eq!(slots.available_permits(), 0, "its thread still stands");
        answer.send(()).unwrap();
        let _place = slots.acquire().await.unwrap();
    }
}
