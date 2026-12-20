@echo off
setlocal enabledelayedexpansion

echo ==^> Building RelayDesk web bundle for Android...
call npx vite build || exit /b 1

echo ==^> Installing Capacitor Android packages (--no-save)...
call npm install --no-save @capacitor/core@^7.0.0 @capacitor/cli@^7.0.0 @capacitor/android@^7.0.0 || exit /b 1

echo ==^> Preparing Android project...
if not exist android (
  call npx cap add android || exit /b 1
)
call npx cap sync android || exit /b 1

echo ==^> Compiling debug APK via Gradle...
pushd android
call gradlew.bat assembleDebug || exit /b 1
popd

copy /Y android\app\build\outputs\apk\debug\app-debug.apk RelayDesk-debug.apk >nul
echo ==^> Done! APK saved to: .\RelayDesk-debug.apk
