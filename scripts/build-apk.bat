@echo off
setlocal enabledelayedexpansion

set PUPPETEER_SKIP_DOWNLOAD=true
set PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true

echo ==^> Installing dependencies...
call npm install --no-audit --no-fund --legacy-peer-deps || exit /b 1

echo ==^> Building RelayDesk web bundle for Android...
call npx vite build || exit /b 1

echo ==^> Installing Capacitor Android packages (--no-save)...
call npm install --no-save --no-audit --no-fund --legacy-peer-deps @capacitor/core@^7.0.0 @capacitor/cli@^7.0.0 @capacitor/android@^7.0.0 || exit /b 1

echo ==^> Preparing Android project...
if not exist android (
  call npx cap add android || exit /b 1
)
call npx cap sync android || exit /b 1

echo ==^> Compiling debug APK via Gradle...
pushd android
call gradlew.bat assembleDebug --no-daemon || exit /b 1
popd

copy /Y android\app\build\outputs\apk\debug\app-debug.apk RelayDesk-debug.apk >nul
echo ==^> Done! APK saved to: .\RelayDesk-debug.apk
