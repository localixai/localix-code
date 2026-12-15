# The page calls the window's bridge by name (`LocalixWindow`): its methods keep their names.
-keepclassmembers class ai.localix.code.phone.PhonePlugin$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
