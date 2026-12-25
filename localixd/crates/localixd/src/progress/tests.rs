//! What a command's downloads add up to: files side by side, one download after another, one
//! whose size is not known yet, and what is taken back.

use super::Progress;

/// `progress`'s next download, of files that end at `files`.
async fn downloaded(progress: &Progress, files: &[(u64, Option<u64>)]) {
    let ran = progress.downloads("Downloading", files.len(), async {
        for (at, (received, size)) in files.iter().enumerate() {
            progress.seen_of(at)(*received, *size);
        }
        Ok::<(), ()>(())
    });
    assert_eq!(ran.await, Ok(()));
}

#[tokio::test]
async fn files_side_by_side_add_up_and_have_a_size_once_each_has() {
    let progress = Progress::none();
    let read = progress.downloaded();
    assert_eq!(read.borrow().whole(), None, "nothing downloaded yet");
    downloaded(&progress, &[(3, Some(10)), (4, None)]).await;
    assert_eq!(read.borrow().whole(), Some((7, None)));
    downloaded(&Progress::none(), &[(1, None)]).await;
    assert_eq!(read.borrow().whole(), Some((7, None)), "another command's");
    progress.seen_of(1)(5, Some(20));
    assert_eq!(read.borrow().whole(), Some((8, Some(30))));
    assert_eq!(read.borrow().now(), (8, Some(30)));
}

#[tokio::test]
async fn one_download_after_another_is_one_whole_with_no_size_while_more_follows() {
    let progress = Progress::none();
    let read = progress.downloaded();
    progress.more_follows(true);
    downloaded(&progress, &[(5, Some(5))]).await;
    assert_eq!(
        read.borrow().now(),
        (5, Some(5)),
        "a terminal draws its bar"
    );
    assert_eq!(read.borrow().whole(), Some((5, None)));
    progress.more_follows(false);
    downloaded(&progress, &[(10, Some(100))]).await;
    assert_eq!(read.borrow().now(), (10, Some(100)));
    assert_eq!(read.borrow().whole(), Some((15, Some(105))));
}

#[tokio::test]
async fn what_another_program_downloads_again_is_not_counted() {
    let progress = Progress::none();
    downloaded(&progress, &[(10, Some(100))]).await;
    progress.uncounted();
    assert_eq!(progress.downloaded().borrow().whole(), None);
}
