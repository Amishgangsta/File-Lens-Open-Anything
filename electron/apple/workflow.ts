// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
/** The workflow File Lens writes into iPhone/Mac builds (.github/workflows/apple-build.yml). */
export const APPLE_WORKFLOW = `# Written by File Lens into an iPhone/Mac build. Compiles the SwiftUI app in app/ on GitHub's
# macOS machines (no signing), runs it in the iPhone simulator and keeps screenshots.
# Started by hand only: Actions → "Build the Apple app" → Run workflow. macOS minutes count 10x
# on private repositories.
name: Build the Apple app
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  apple:
    runs-on: macos-14
    timeout-minutes: 45
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4
      - run: brew install xcodegen
      - name: Generate the Xcode project
        run: xcodegen generate
      - name: Build for the iPhone simulator
        run: xcodebuild -project App.xcodeproj -scheme AppiOS -destination 'generic/platform=iOS Simulator' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build | tail -40
      - name: Build for the Mac
        run: xcodebuild -project App.xcodeproj -scheme AppMac -destination 'platform=macOS' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build | tail -40
      - name: Run in the iPhone simulator and take screenshots
        run: |
          set -e
          device=$(xcrun simctl list devices available -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; print(next(x['udid'] for k,v in sorted(d.items(), reverse=True) if 'iOS' in k for x in v if 'iPhone' in x['name']))")
          xcrun simctl boot "$device"
          xcodebuild -project App.xcodeproj -scheme AppiOS -destination "id=$device" -derivedDataPath build CODE_SIGNING_ALLOWED=NO build | tail -5
          app=$(find build/Build/Products -name '*.app' -path '*iphonesimulator*' | head -1)
          bundle=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")
          xcrun simctl install "$device" "$app"
          mkdir -p ../screenshots
          xcrun simctl launch "$device" "$bundle"
          sleep 8
          xcrun simctl io "$device" screenshot ../screenshots/iphone-launch.png
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: apple-build
          path: |
            screenshots/
            app/build/Build/Products/**/*.app
          retention-days: 14
`;
