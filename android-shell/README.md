# رحلتي مع الإنجليزية — Android shell

Thin WebView shell for https. The APK contains no content: the site owns everything,
including the planned offline packs (Service Worker + Cache API).

- Package: `com.rouhous.englishfoundation`
- versionCode: `1` · versionName: `1.0.0`
- minSdk 26 · targetSdk 35
- Permissions: INTERNET only · `usesCleartextTraffic="false"`

## Build (no Gradle needed)

Requires JDK 17 (javac), Android build-tools (aapt2, d8, zipalign, apksigner) and a platform android.jar.

```sh
AJ=/path/to/android-35/android.jar
BT=/path/to/build-tools

$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/app.apk -I $AJ --manifest AndroidManifest.xml -R build/res.zip \
  --java build/gen --auto-add-overlay --min-sdk-version 26 --target-sdk-version 35 \
  --version-code 1 --version-name 1.0.0
javac -encoding UTF-8 --release 11 -cp $AJ -d build/classes $(find java build/gen -name '*.java')
$BT/d8 --min-api 26 --lib $AJ --output build/dex $(find build/classes -name '*.class')
cp build/app.apk build/unsigned.apk && (cd build/dex && zip -q ../unsigned.apk classes.dex)
$BT/zipalign -p -f 4 build/unsigned.apk build/aligned.apk
```

## Signing

The release key is **not** in this repo. It lives outside, at
`~/keys///english.rouhous.com/` (alias `englishfoundation-shell.jks`); its password is in the Instinct vault entry
for this app. Sign with:

```sh
$BT/apksigner sign --ks ~/keys///english.rouhous.com/ --ks-key-alias englishfoundation-shell.jks \
  --ks-pass file:STORE_PASS_FILE --key-pass file:KEY_PASS_FILE \
  --out englishfoundation:Rihlati-Maa-AlEngliziya-1.0.0.apk build/aligned.apk
```

Never commit the keystore or its password. Keep the same key for every future
version of this package — Android refuses an update signed with a different key.
