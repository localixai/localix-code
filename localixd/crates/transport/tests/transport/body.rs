//! A request's body: read to its length whether it came with the head or after it, refused unread
//! when it has no length, comes in chunks or is past the bound (S6).

use localixd_transport::{Body, read_request};
use tokio::io::AsyncWriteExt as _;

/// The body `request` reads as, at most `most` bytes, its bytes written in two parts.
async fn body_of(first: &[u8], then: &[u8], most: usize) -> Body {
    let (mut near, far) = tokio::io::duplex(64 * 1024);
    near.write_all(first).await.unwrap();
    let late = then.to_vec();
    let writer = tokio::spawn(async move {
        near.write_all(&late).await.unwrap();
        near
    });
    let mut request = read_request(far).await.unwrap();
    let body = request.body(most).await.unwrap();
    drop(writer.await.unwrap());
    body
}

#[tokio::test]
async fn a_body_is_read_to_its_length_from_the_head_and_after_it() {
    let head = b"POST /mcp HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-length: 11\r\n\r\n";
    let whole = [&head[..], b"hello world"].concat();
    assert_eq!(
        body_of(&whole, b"", 64).await,
        Body::Read(b"hello world".to_vec())
    );
    let part = [&head[..], b"hello"].concat();
    assert_eq!(
        body_of(&part, b" world", 64).await,
        Body::Read(b"hello world".to_vec())
    );
    assert_eq!(
        body_of(head, b"hello world", 64).await,
        Body::Read(b"hello world".to_vec())
    );
    assert_eq!(body_of(head, b"hello world", 10).await, Body::TooLarge);
}

#[tokio::test]
async fn a_body_with_no_length_or_in_chunks_is_not_read() {
    let none = b"POST /mcp HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n";
    assert_eq!(body_of(none, b"", 64).await, Body::NoLength);
    let chunked = b"POST /mcp HTTP/1.1\r\ntransfer-encoding: chunked\r\ncontent-length: 3\r\n\r\n";
    assert_eq!(
        body_of(chunked, b"3\r\nabc\r\n0\r\n\r\n", 64).await,
        Body::NoLength
    );
}
