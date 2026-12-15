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

---

# النسخة الأوفلاين (versionCode 2 · versionName 1.1.0)

المحتوى كامل داخل الحزمة، يخدم بلا نت من أول فتحة. الحزمة المنشورة: 18.59 ميغا.

## كيف يشتغل
- الموقع كامل ينحط في `assets/www/` (الصفحة الرئيسية + 21 ملف صور الدروس + كل الصفحات).
- `MainActivity` يعترض الطلبات عبر `shouldInterceptRequest` ويخدمها من `assets/www` على أصل وهمي
  `https://appassets.androidplatform.net` (بلا androidx، بلا WebViewAssetLoader). أصل https لازم باش
  `localStorage` و`crypto.subtle` وCORS يخدموا كيما في الموقع.
- كل طلب لهوست `appassets.androidplatform.net` أو `english.rouhous.com` يتقرا من الحزمة؛ الباقي
  (Supabase للترخيص والتقدّم) يمرّ للشبكة.
- الطلبات بلا امتداد ترجع `index.html` (نفس سلوك الموقع).
- تسجيل الـService Worker يتعطّل في النسخة المدمجة باش ما يخزّن المحتوى مرة ثانية في الجهاز.

## تحضير `assets/www` من الموقع
1. خُذ قائمة `CORE` من `https://english.rouhous.com/sw.js` (62 مسار) + كل ملف مشار إليه في الصفحات.
2. رتّب الملفات: احذف نسخ الـSPA fallback الزايدة (أي ملف محتواه نفس `index.html`).
3. أعد ترميز الصور الداخلية (base64 في JS/HTML) إلى WebP بجودة 78، والملفات `.webp` المستقلة كذلك،
   و`mej-user-voyage.png` تحوّل إلى `.webp` مع تبديل المرجع.
4. احذف `assets/background PC.png` (خلفية ديسكتوب فقط) وعطّل قاعدتها في CSS — الخلفية ترجع للون `#0876c9`.

## البناء
نفس الأوامر فوق، مع إضافة المجلد قبل التوقيع:

```sh
cp build/app.apk build/unsigned.apk
zip -q -r -9 build/unsigned.apk assets          # من جذر المشروع، فيه assets/www
cp build/dex/classes.dex . && zip -q build/unsigned.apk classes.dex && rm -f classes.dex
$BT/zipalign -p -f 4 build/unsigned.apk build/aligned.apk
$BT/apksigner sign --ks <keystore> --ks-key-alias englishfoundation \
  --ks-pass file:<pw-file> --key-pass file:<pw-file> --out <out>.apk build/aligned.apk
```

ملاحظة: ملف كلمة السر لازم يكون **سطرين** (كلمة المخزن + كلمة المفتاح)، وإلا apksigner يفشل بـ"end of file reached".

## المفتاح
- Keystore: `englishfoundation-release.jks` — alias `englishfoundation`
- SHA-256: `ff4142d6fb8efbde374d4518394857bcbcc57db7eec7831f9e6244ee4cec064e`
- المفتاح وكلمة السر **ما يدخلوش الريبو**. كل تحديث لازم بنفس المفتاح، وversionCode يزيد.

---

# المرحلة الثالثة (مخطَّطة — ما تبناتش)

إشعار «الفصل الثاني متاح» مع زر تنزيل الملفات الإضافية. بلا FCM وبلا خدمات جوجل وبلا صلاحيات زايدة.

1. ملف صغير على الموقع `content-version.json`: الموسم الحالي (فصل ١ / فصل ٢)، تاريخ التفعيل، وقائمة الحِزم المتاحة بأحجامها.
2. التطبيق يفحصو كي يفتح وكي يرجع للمقدمة (طلب HEAD/GET صغير).
3. إذا الموسم تبدّل ولا فمّا حزمة جديدة: بانر واضح داخل التطبيق + إشعار في النظام **إذا** الطالب فعّل الإشعارات.
4. الزر يوصّل مباشرة لشاشة التنزيل (نفس منطق الحجم/التقدّم/الحذف).
5. ما نطلبوش صلاحية الإشعارات من أول تشغيل — يختارها الطالب في الإعدادات.

الترتيب: بعد مرحلة «تنزيل الصوت لكل صف/اختبار» في الموقع.
