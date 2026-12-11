//! The person's picture in the sign-in machine: the profile's address fetched once per run, kept
//! in `account.json` and told to clients as a `data:` URL; a body that is not a picture taken
//! (an SVG, a page, an error) is never kept, and the one kept stays.

use std::time::Duration;

use localixd_contracts::ext::account::AuthHow;

use super::world::World;

const AT: &str = "https://pictures.example/person-1.png";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";

fn code_sign_in(world: &mut World) {
    world.begin(AuthHow::Code);
    world.pump();
    let code = world.account.snapshot().attempt.unwrap().user_code.unwrap();
    world.issuer.approve(&code);
    world.wait(Duration::from_secs(5));
}

#[test]
fn the_profiles_picture_is_fetched_kept_and_told_once() {
    let mut world = World::new(Ok(None));
    world.issuer.person("person1", AT);
    world.elsewhere.insert(AT.to_owned(), (200, PNG.to_vec()));
    code_sign_in(&mut world);
    let account = world.account.snapshot().account.unwrap();
    assert_eq!(account.login.as_deref(), Some("person1"));
    let picture = account.picture.unwrap();
    assert!(
        picture.starts_with("data:image/png;base64,iVBORw0KGgo"),
        "{picture}"
    );
    let kept = world.saved.clone().flatten().unwrap();
    assert_eq!(kept.picture.as_deref(), Some(picture.as_str()));
    assert_eq!(kept.login.as_deref(), Some("person1"));
    assert!(world.told.iter().any(|told| {
        told.account.as_ref().and_then(|a| a.picture.as_deref()) == Some(picture.as_str())
    }));
    // A refresh reads the profile again; the same address is not fetched again.
    world.wait(Duration::from_secs(3600));
    world.wait(Duration::from_secs(3600));
    assert_eq!(world.fetched, vec![AT.to_owned()]);
}

#[test]
fn a_body_that_is_no_picture_is_never_kept_and_the_kept_one_stays() {
    let mut world = World::new(Ok(None));
    world.issuer.person("person1", AT);
    let svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>";
    world.elsewhere.insert(AT.to_owned(), (200, svg.to_vec()));
    code_sign_in(&mut world);
    let account = world.account.snapshot().account.unwrap();
    assert_eq!(account.picture, None);
    // Refused, it is asked again at the next profile, and taken once it is a picture.
    world.elsewhere.insert(AT.to_owned(), (200, PNG.to_vec()));
    world.wait(Duration::from_secs(3600));
    let picture = world.account.snapshot().account.unwrap().picture;
    assert!(picture.is_some());
    // The host failing later leaves the kept one as it is.
    world.elsewhere.insert(AT.to_owned(), (503, Vec::new()));
    world.wait(Duration::from_secs(3600));
    assert_eq!(world.account.snapshot().account.unwrap().picture, picture);
}

#[test]
fn an_address_other_than_https_is_never_fetched() {
    let mut world = World::new(Ok(None));
    world
        .issuer
        .person("person1", "http://pictures.example/person-1.png");
    code_sign_in(&mut world);
    world.wait(Duration::from_secs(3600));
    assert!(world.fetched.is_empty(), "{:?}", world.fetched);
    assert_eq!(world.account.snapshot().account.unwrap().picture, None);
}
