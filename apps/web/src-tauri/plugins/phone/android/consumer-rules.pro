# The page calls the window's bridge by name (`LocalixWindow`): its methods keep their names.
-keepclassmembers class ai.localix.code.phone.PhonePlugin$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}

# The web view offers a film's full screen only to a window client that has both methods, found by
# their names (`FullChrome.kt`).
-keepclassmembers class * extends android.webkit.WebChromeClient {
    public void onShowCustomView(...);
    public void onHideCustomView();
}
