//! The bounds in time of a stream's files (`docs/channels.md`, "Files"), on tokio's paused clock: a
//! device's end that opens the stream, reads what comes and grants only when the test says so.

use localixd_channels::Heard;

use super::*;

/// The device's end: its channels in sealed records over the socket.
struct Device {
    peer: Peer,
    channel: FrameChannel,
    dialled: Dialled,
    heard: VecDeque<Heard>,
}

/// A stream served to a device that may read every folder, its keeper saying so at each ask.
async fn device() -> Device {
    let (peer, channel, dialled) = served_to_device().await;
    Device {
        peer,
        channel,
        dialled,
        heard: VecDeque::new(),
    }
}

impl Device {
    /// Seals and sends what waits, as a browser frames it (a mask of zeros changes nothing).
    async fn flush(&mut self) {
        while let Some(record) = self.dialled.next_record() {
            let frame = self.channel.seal(&record).unwrap();
            let mut head = vec![0x82, 0x80 | 0x7e];
            head.extend(u16::try_from(frame.len()).unwrap().to_be_bytes());
            head.extend([0; 4]);
            head.extend(frame);
            self.peer.socket.write_all(&head).await.unwrap();
        }
    }

    /// Opens a file; its channel.
    async fn open(&mut self, path: &Path, window: u32) -> ChannelId {
        let asked = serde_json::json!({
            "root": path.parent().unwrap(),
            "path": path.file_name().unwrap().to_str().unwrap(),
            "window": window,
        });
        let id = (self.dialled)
            .open_stream("files", asked.to_string().as_bytes())
            .unwrap();
        self.flush().await;
        id
    }

    async fn grant(&mut self, id: ChannelId, bytes: u32) {
        self.dialled.grant(id, bytes);
        self.flush().await;
    }

    /// The next thing said of the files.
    async fn heard(&mut self) -> Heard {
        while self.heard.is_empty() {
            assert_eq!(self.peer.socket.read_u8().await.unwrap(), 0x82, "a record");
            let length = match self.peer.socket.read_u8().await.unwrap() {
                126 => usize::from(self.peer.socket.read_u16().await.unwrap()),
                127 => usize::try_from(self.peer.socket.read_u64().await.unwrap()).unwrap(),
                short => usize::from(short),
            };
            let mut frame = vec![0; length];
            self.peer.socket.read_exact(&mut frame).await.unwrap();
            let record = self.channel.open(frame).unwrap();
            self.heard.extend(self.dialled.receive(&record).unwrap());
            self.flush().await;
        }
        self.heard.pop_front().unwrap()
    }

    /// Reads `id` until something other than its bytes is said: how many came, and what it was.
    async fn until(&mut self, id: ChannelId) -> (usize, Heard) {
        let mut came = 0;
        loop {
            let said = self.heard().await;
            let Heard::Bytes(from, bytes) = &said else {
                return (came, said);
            };
            assert_eq!(*from, id);
            came += bytes.len();
        }
    }
}

/// A film of a megabyte in a folder of its own.
fn film() -> (tempfile::TempDir, std::path::PathBuf) {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("film.mp4");
    std::fs::write(&path, vec![7; 1 << 20]).unwrap();
    (folder, path)
}

/// "`408` when nothing of what waits left for 30 seconds. A file nobody goes on reading is not kept
/// open": the person paused the film and went to dinner.
#[tokio::test(start_paused = true)]
async fn a_file_nobody_goes_on_reading_is_closed_in_time() {
    let (_folder, path) = film();
    let mut device = device().await;
    let id = device.open(&path, 100_000).await;
    assert!(matches!(device.heard().await, Heard::Accepted(from, _) if from == id));
    let started = Instant::now();
    let (came, said) = device.until(id).await;
    assert_eq!(came, 100_000);
    assert!(
        matches!(said, Heard::Closed(from, 408, _) if from == id),
        "{said:?}"
    );
    assert_eq!(started.elapsed().as_secs(), 30);
    // The device opens it where it stopped.
    let again = device.open(&path, 262_144).await;
    assert!(matches!(device.heard().await, Heard::Accepted(from, _) if from == again));
}

/// A device that takes little, on a bad link, keeps its file: each frame it takes gives it its time
/// again.
#[tokio::test(start_paused = true)]
async fn a_slow_device_keeps_its_file() {
    let (_folder, path) = film();
    let mut device = device().await;
    let id = device.open(&path, 262_144).await;
    let started = Instant::now();
    assert!(matches!(device.heard().await, Heard::Accepted(from, _) if from == id));
    let mut came = 0;
    while came < 262_144 {
        let Heard::Bytes(_, bytes) = device.heard().await else {
            panic!("no bytes");
        };
        came += bytes.len();
    }
    for _ in 0..10 {
        tokio::time::sleep(Duration::from_secs(25)).await;
        device.grant(id, 16_384).await;
        let Heard::Bytes(_, bytes) = device.heard().await else {
            panic!("the file was closed");
        };
        came += bytes.len();
    }
    assert!(started.elapsed() > Duration::from_secs(240));
    assert_eq!(came, 262_144 + 10 * 16_384);
}
