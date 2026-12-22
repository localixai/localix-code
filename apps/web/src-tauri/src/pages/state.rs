//! A page's state as the ui reads it (`packages/ui/src/web/web-pages.ts`, `PageState`): its
//! address, title, whether it loads, whether Back and Forward go anywhere, and why it did not come
//! as one sentence for the person, and the load it shows (its epoch), made from what the system's
//! web view said (an error's domain and code: WebKit's on the Mac, Android's `WebViewClient`
//! codes on a phone). A load the person or the page stopped is no failure; an address that is a
//! file is told as one, by its name, for the person's own browser to take. Pure.

use serde::Serialize;

/// What the native view says of a page now.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Deserialize)]
pub(crate) struct Facts {
    pub(crate) url: String,
    pub(crate) title: String,
    pub(crate) loading: bool,
    pub(crate) back: bool,
    pub(crate) forward: bool,
}

/// Why the last load ended without the page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Unloaded {
    /// The web view's error: its domain and code, and its own words.
    Error {
        domain: String,
        code: i64,
        said: String,
    },
    /// The address was a file, which pages do not keep: its name, where one was said.
    Download(String),
    /// The address was no web address (`policy.rs`).
    NotWeb,
}

/// `PageState`, as the ui takes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct PageState {
    pub(crate) url: String,
    pub(crate) title: String,
    pub(crate) loading: bool,
    pub(crate) back: bool,
    pub(crate) forward: bool,
    pub(crate) failed: Option<String>,
    /// The file the address was, where that is why no page came.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) file: Option<String>,
    /// The load the page shows (`epoch.rs`); none before its first commits.
    pub(crate) epoch: Option<String>,
}

/// The URL loading system's domain, and WebKit's own.
const URL_DOMAIN: &str = "NSURLErrorDomain";
const WEBKIT_DOMAIN: &str = "WebKitErrorDomain";
/// A load cancelled (a new one started, Stop pressed).
const CANCELLED: i64 = -999;
/// WebKit's "frame load interrupted by policy change": a load the page's own policy ended.
const INTERRUPTED: i64 = 102;
/// The domain the Android side gives its `WebViewClient` errors under (`PageView.kt`).
pub(crate) const ANDROID_DOMAIN: &str = "WebViewClient";
/// The code, under Android's domain and none of `WebViewClient`'s, of a page whose renderer ended.
pub(crate) const ANDROID_GONE: i64 = -1000;
/// Android keeps the devices on the person's network from the app (`LocalNetwork.kt`).
const ANDROID_LOCAL_CLOSED: i64 = -1001;

/// The sentence for the person of why a page did not come; none when it was only stopped.
pub(crate) fn failure_sentence(unloaded: &Unloaded) -> Option<String> {
    let (domain, code, said) = match unloaded {
        Unloaded::Download(name) if name.is_empty() => {
            return Some("This address is a file. Your browser can download it.".to_owned());
        }
        Unloaded::Download(name) => {
            return Some(format!("{name} is a file. Your browser can download it."));
        }
        Unloaded::NotWeb => {
            return Some("Pages here open only web addresses (http and https).".to_owned());
        }
        Unloaded::Error { domain, code, said } => (domain.as_str(), *code, said.as_str()),
    };
    if domain == URL_DOMAIN {
        let sentence = match code {
            CANCELLED => return None,
            -1003 => "No site was found at this address.",
            -1004 => "No server answered at this address.",
            -1001 => "The site took too long to answer.",
            -1009 | -1020 => "This Mac is not connected to the internet.",
            -1022 => "The site is not encrypted, and this Mac does not open it here.",
            -1005 => "The connection to the site was lost.",
            -1206..=-1200 => "The site's secure connection could not be trusted.",
            -1100 => "The site has no page at this address.",
            _ => return Some(plain(said)),
        };
        return Some(sentence.to_owned());
    }
    if domain == WEBKIT_DOMAIN && code == INTERRUPTED {
        return None;
    }
    if domain == ANDROID_DOMAIN {
        return android_sentence(code, said);
    }
    Some(plain(said))
}

/// The sentence for one of Android's `WebViewClient` errors, its words the network stack's own
/// (`net::ERR_…`), which say more than its code but are no words for a person.
fn android_sentence(code: i64, said: &str) -> Option<String> {
    if said.contains("ERR_ABORTED") {
        return None;
    }
    let sentence = if code == ANDROID_GONE {
        "The page stopped working."
    } else if code == ANDROID_LOCAL_CLOSED {
        "This address is on your network. Allow Nearby devices for Localix Code in the phone's settings."
    } else if said.contains("ERR_INTERNET_DISCONNECTED") {
        "This phone is not connected to the internet."
    } else {
        match code {
            -2 => "No site was found at this address.",
            -6 => "No server answered at this address.",
            -8 => "The site took too long to answer.",
            -7 => "The connection to the site was lost.",
            -11 => "The site's secure connection could not be trusted.",
            -14 => "The site has no page at this address.",
            -10 => "Pages here open only web addresses (http and https).",
            _ => "The page could not be loaded.",
        }
    };
    Some(sentence.to_owned())
}

/// WebKit's own words as a sentence, or a plain one when it said nothing.
fn plain(said: &str) -> String {
    let said = said.trim();
    if said.is_empty() {
        return "The page could not be loaded.".to_owned();
    }
    if said.ends_with(['.', '!', '?']) {
        said.to_owned()
    } else {
        format!("{said}.")
    }
}

/// The state the ui is told: the facts, why the last load did not come while it did not, and the
/// load the page shows.
pub(crate) fn state_of(
    facts: &Facts,
    unloaded: Option<&Unloaded>,
    epoch: Option<&str>,
) -> PageState {
    PageState {
        url: facts.url.clone(),
        // A page that did not come has no title: what the view shows then is the system's own page.
        title: match unloaded {
            Some(_) => String::new(),
            None => facts.title.clone(),
        },
        loading: facts.loading,
        back: facts.back,
        forward: facts.forward,
        failed: unloaded.and_then(failure_sentence),
        file: match unloaded {
            Some(Unloaded::Download(name)) => Some(name.clone()),
            _ => None,
        },
        epoch: epoch.map(str::to_owned),
    }
}

#[cfg(test)]
#[path = "state_tests.rs"]
mod tests;
