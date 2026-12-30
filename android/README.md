# PULSE for Android

A small app that shows the live website full screen (a Trusted Web Activity). Changes to the website appear in it by themselves; a new APK is only needed when something in this folder changes.

## Build
Needs JDK 17, Gradle 9.9 and the Android SDK (platform 36, build tools 36.0.0), with `JAVA_HOME` and `ANDROID_HOME` set.

1. Raise `versionCode` in `app/build.gradle` by one.
2. Set `PULSE_KEY_PROPERTIES` to the full path of `key.properties`, which is kept with the signing key outside this repository. Without it the APK is not signed.
3. Run `gradle assembleRelease`. The APK is in `app/build/outputs/apk/release`.

If Java on Windows reports "Unable to establish loopback connection", set `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:/some/short/folder`.

## The proof file
`public/.well-known/assetlinks.json` tells Android that the app and the website belong together. Without it a browser bar shows. It holds the fingerprint of the signing key. When the app goes on Google Play, add the fingerprint shown in Play Console under app signing.

If the web address changes, change `siteHost` in `app/build.gradle`, serve the proof file on the new address and build a new APK.
