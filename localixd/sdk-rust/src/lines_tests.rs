//! Lines as a stream brings them: in pieces, several at once, and empty.

use super::Lines;
use tokio::io::AsyncWriteExt as _;

#[tokio::test]
async fn a_line_is_whole_however_it_comes() {
    let (reader, mut writer) = tokio::io::duplex(64);
    let mut lines = Lines::of(reader);
    writer.write_all("{\"a\":\"é".as_bytes()).await.unwrap();
    // A read that is given up on has what it read already.
    let wait = std::time::Duration::from_millis(20);
    assert!(tokio::time::timeout(wait, lines.next()).await.is_err());
    writer.write_all(b"\"}\n\n  \n{}\nleft").await.unwrap();
    drop(writer);
    assert_eq!(lines.next().await.unwrap().unwrap(), "{\"a\":\"é\"}\n");
    assert_eq!(lines.next().await.unwrap().unwrap(), "{}\n");
    assert_eq!(lines.next().await.unwrap(), None);
}
