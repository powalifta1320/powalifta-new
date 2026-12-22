# The next iPhone build (1.6): what it must contain, in order

Written 9 Dec 2026 from the audit (NATIVE-01, 02, 05, 11), the vault (`Current state.md`, `Deploy checklist.md`,
`Release/1.3 archive checklist.md`) and `docs/social-sign-in-runbook.md`. In the store: **1.5 (4)**, bundle
`4b6db0f`, archived 29 Nov. Do the steps in this order; each one says how to check it.

## What 1.6 must contain

| Piece | Where it comes from | How to check it is in the build |
|---|---|---|
| The web app at a commit **after** `e2657e2` (the fixes of 8 Dec: overnight date roll, sign-up codes kept, notes kept, first-session push, the coach's comment on Train, no rest after the last set, the year story) | `main` at the time of the build | `ios/App/App/public/bundle-info.json` names that commit |
| **Continue with Google** without Google's SDK | commit `1785d95` (6 Nov): `native/ios-native/App/WebAuthPlugin.swift`, `native/scripts/inject-web-auth.rb`, the `ruby inject-web-auth.rb` line in `inject-all.sh` | `grep -c WebAuthPlugin native/ios/App/App.xcodeproj/project.pbxproj` > 0, and `WebAuthPlugin` in `ios/App/App/capacitor.config.json` → `packageClassList` |
| The **rating prompt** without the deprecated call | commit `0519783` (6 Nov): `native/ios-native/App/StoreKitPlugin.swift` asks `AppStore.requestReview(in:)` | the file in `native/ios-native/App/` has `AppStore.requestReview(in:` |
| **Portrait only** (NATIVE-11: the screens are not built for landscape) | not scripted yet | App target → General → Deployment Info: only Portrait ticked; the built `Info.plist` `UISupportedInterfaceOrientations` = Portrait only |
| Everything inject-all.sh adds (Live Activity, IAP, icons and widgets, Health, voice, video export, Apple sign-in, push, pod signing, iOS 15 floor) | `bash native/scripts/inject-all.sh` | step 5 below |

The Desktop project (`~/Desktop/powalifta/native`, branch `home-top`) does **not** have the Google and rating-prompt
pieces (NATIVE-01): its `inject-all.sh` lacks the `inject-web-auth.rb` line, `WebAuthPlugin.swift` and
`inject-web-auth.rb` are missing, and `StoreKitPlugin.swift` is the pre-`0519783` one. Bring `native/ios-native/` and
`native/scripts/` up to `main` before step 3; never archive from that folder as it stands.

## Steps

1. **Supabase, before anything ships** (docs/social-sign-in-runbook.md, part 3 step 3): Authentication → URL
   Configuration → Redirect URLs lists exactly `powalifta://auth-callback`. Without it Google's sheet ends on
   powalifta.com and the lifter is stuck there.
2. **Native sources up to main:** `native/ios-native/` and `native/scripts/` identical to `main` (they include
   `1785d95` and `0519783`). Check: `git diff main -- native/ios-native native/scripts` prints nothing.
3. **Web bundle:** `cd native && bash copy-web.sh`, then
   `rsync -a --delete --exclude capacitor.config.json --exclude cordova.js --exclude cordova_plugins.js www/ ios/App/App/public/`.
   Prefer this to `npx cap sync ios` (it can hang and it regenerates the plugin list). If `cap sync` or `cap add ios`
   ran, step 5 is required, not optional.
4. **Google plugin registered:** after step 5, `WebAuthPlugin` is in `ios/App/App/capacitor.config.json`
   `packageClassList` and `CFBundleName` is `POWALIFTA` (inject-web-auth.rb sets both). If it is not, Google is not
   in the build: then do not paste the Google line of the 1.6 What's New (`native/APP-STORE.md`).
5. **`bash native/scripts/inject-all.sh`** (after every `cap sync` / `cap copy` / `cap add ios`). Check: the run ends
   without an error; `AppDelegate.swift` ends with the two push methods under "POWALIFTA push
   (native/scripts/inject-push.rb)"; `packageClassList` lists RestTimerPlugin, StoreKitPlugin and WebAuthPlugin.
   A Ruby injector sitting at 0 % CPU means iCloud evicted files: `brctl download native/ios/App/App.xcodeproj`.
5b. **The real icon and launch image (missed on 1.6 (6), 20 Dec: it was uploaded with Capacitor's blue X).** A fresh
   `cap add ios` starts with placeholders: `cp -Rf native/ios-overlay/App/App/Assets.xcassets/. native/ios/App/App/Assets.xcassets/`.
   Check: `cmp native/ios-overlay/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png native/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`
   prints nothing, and the built app's `AppIcon60x60@2x.png` is the red plate, not a blue X.
6. **Portrait only (NATIVE-11):** Xcode → App target → General → Deployment Info → untick Landscape Left and
   Landscape Right (keep Portrait). Repeat after any `cap add ios`, which brings landscape back.
7. **Version numbers:** App and PowaWidget targets → General: Version **1.6**, Build **5** (the Desktop project is
   already at 1.6 (5); if a 1.6 (5) was ever uploaded, use 6). Both targets must match, or the upload is refused.
   Minimum Deployments stays iOS 15.0 (inject-ios-min.rb).
8. **Before archiving, on the simulator:** the layout scanner and the alignment measures (`test/README.md`), then the
   app: Log in shows Continue with Apple and Continue with Google; turning the phone keeps portrait.
9. **Archive:** `native/ios/App/App.xcworkspace` → Any iOS Device (arm64) → Product → Archive → Distribute → App
   Store Connect → Upload. Archives ignore `Products.storekit`, so the archive talks to the real App Store.
10. **App Store Connect:** the owner list at the top of `native/APP-STORE.md` (age rating 16+, screenshots, App
    Privacy Audio Data, review account), the 1.6 What's New, then submit.
11. **TestFlight on a real iPhone before release:** `docs/REAL-DEVICE-CHECKLIST.md`.

## Deadlines baked into the build (NATIVE-22)
- From April 2027 uploads must be built with the iOS 27 SDK (Xcode 27); 1.5 was built with 26.5.
- The Sign in with Apple client secret expires about 24 Apr 2027 (regenerate it: social-sign-in runbook, part 3 step 1).
