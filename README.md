# e2e Remote Helper

Version 1.0.0 (08-Dec-2026)

Small Windows program that lets a colleague **view or control this PC** from
ERevive Messenger (E.Revive). The PC owner is asked **every time**
(Allow control / View only / Deny); there is no unattended access.

## For staff
1. Run `e2e-Remote-Helper-Setup-x.y.z.exe` (no admin rights needed).
   Windows may show "Windows protected your PC" - click **More info → Run anyway**.
2. Sign in with your normal E.Revive login when the Helper opens.
3. It then sits in the system tray and starts with Windows.
4. When a colleague asks to help you, a pop-up appears: **Allow control**, **View only** or **Deny**.
5. During a session a red border and a red bar are shown. Click **Stop** or press **Esc twice** to end it.

## How it works
- The Helper window loads `https://e2e.erevive.cloud/remote-helper` (most logic
  lives there, so fixes usually need no new install).
- Screen and mouse/keyboard go directly between the two computers (WebRTC).
  E.Revive only passes the connection details and keeps a log
  (Messenger Remote Session).
- `injector/Injector.cs` is the small Windows module that types and moves the
  mouse (SendInput). It runs only during a "Control" session.

## Build
Every push to `main` builds the installer on GitHub Actions and publishes it on
the **Releases** page.
