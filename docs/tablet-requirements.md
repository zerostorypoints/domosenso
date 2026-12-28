# Android tablet requirements for DomoSenso Frame

**Buying a tablet to run the whole home?** Start with one unit running Android 15 or 16,
8 GB of physical RAM, 128 GB of storage, an 11-inch 2K IPS display, Wi-Fi 6, Bluetooth 5.2
and battery charge protection. Check the exact model and firmware before ordering more.
The most useful test is whether the home keeps running overnight with the screen off.

**Do we need special Developer options?** The computer-assisted pilot installer needs
USB debugging during setup. Frame runs with debugging off. Leave **Stay awake** off
so the display can sleep while charging. No root, bootloader unlock, custom ROM or
paid kiosk app is required.

## Choose where Home Assistant runs

| Setup | What the tablet does | What to verify |
| --- | --- | --- |
| Frame with an existing Home Assistant | Displays the dashboard and receives screen commands from Home Assistant on the local network. | Check the connection after sleep and Wi-Fi loss. The separate host handles automation and history. |
| Standalone pilot | Runs Frame, Home Assistant and the Mosquitto MQTT broker on the same tablet. It can also receive Bluetooth sensor readings. | Check that the local services, history and any sensor receiver keep working with the display asleep. |

The requirements below cover the **native Android Frame app**. A browser or Home Assistant
Companion installation has its own [tablet setup guide](tablet-setup.md).

## Check before buying

Both native setups require **Android 12 or later (API 31+)** and an Android system that
reports **`arm64-v8a`**. Some tablets with a 64-bit processor ship with 32-bit Android.
Check the installed system and the exact APKs you intend to use.

| Hardware | Starting point for a standalone trial | Preferred for a new purchase |
| --- | --- | --- |
| Processor | Modern eight-core ARM64 | Helio G99 class or faster |
| Physical RAM | 6 GB, excluding virtual RAM | 8–12 GB |
| Internal storage | 64 GB with 20 GB free | 128 GB or more with 50 GB free |
| Landscape display | 10 inches, 1920 × 1200 | 11–13 inches, 2K IPS |
| Network | Dual-band Wi-Fi 5 | Wi-Fi 6 |
| Local Bluetooth sensors | Bluetooth 5.0 with BLE | Bluetooth 5.2 or newer |
| Power and setup | Reliable continuous power and a USB data connection | USB-C with a charge limit or bypass charging |

These are purchasing targets. The lowest usable RAM and storage depend on the home.
Allow space for the extracted server, photo library, history, updates and a backup.
A display connected to an existing host can use less storage. Add a microphone and
speakers if you plan to use voice features. An external network radar does not require
a proximity sensor in the tablet.

### What can block installation?

- **Missing native libraries.** Frame Pilot 0.9.7 (build 70) declares `libOpenCL.so` as
  required. Check that Android exposes it to apps. A GPU specification alone cannot
  confirm this. Check each new build's [native library requirements](https://developer.android.com/guide/topics/manifest/uses-native-library-element).
- **Restricted software installation.** Verify that the owner can install and update the
  signed pilot APKs using an approved method. Check that Android System WebView receives
  updates and can display the dashboard with hardware acceleration.
- **Runtime restrictions.** For standalone use, actually start the bundled PRoot Linux
  environment, open local Home Assistant and exchange an MQTT message. On a
  [16 KB page-size device](https://developer.android.com/guide/practices/page-sizes),
  test both apps and the guest runtime before approving the model.
- **Locked device policy.** Confirm access to the default Home app, background operation
  and the permissions needed for your chosen features. Test the final policy on the device.

## Developer options and USB setup

1. On a Samsung Galaxy tablet, open **Settings → About tablet → Software information**.
   Tap **Build number** seven times. Other manufacturers may place it under **About tablet**.
2. In [Developer options](https://developer.android.com/studio/debug/dev-options), enable
   **USB debugging** for the installer. Connect a data cable, unlock the tablet and approve
   only the trusted setup computer. Wireless debugging is optional.
3. Keep **Stay awake** and **Don't keep activities** off. Leave **Background process limit**
   at **Standard limit**. Leave **OEM unlocking** off.
4. After setup, turn off USB and wireless debugging, disconnect the computer and run the
   tests below on the intended power supply.

### Samsung Galaxy and managed tablets

Check **Settings → Security and privacy → Auto Blocker** before the visit.
[Samsung Auto Blocker](https://www.samsung.com/us/support/answer/ANS10003636/) can
restrict USB commands and installation from outside the app stores. On managed devices,
[Knox Manage policies](https://docs.samsungknox.com/admin/knox-manage/new-console/references/android-enterprise-policies/)
can restrict Developer mode and USB debugging independently. Ask the administrator
which installation method is permitted. Test updates with the final protections in place.

### Optional checks from the setup computer

With one tablet connected, use [Android Debug Bridge](https://developer.android.com/tools/adb)
to read the following values. These commands do not change the device.

```sh
adb shell getprop ro.build.version.sdk
adb shell getprop ro.product.cpu.abilist
adb shell pm list libraries
adb shell getconf PAGE_SIZE
```

Look for API level 31 or higher, `arm64-v8a` in the ABI list and, for build 70,
`library:libOpenCL.so`. Record the page size in bytes. Neither 4096 nor 16384 alone
establishes compatibility.

## Settings that matter after setup

- **Home screen.** Select Frame as the default Home app for a dedicated panel. Press
  Home and check where it returns. Screen pinning can be exited. A managed
  [lock task policy](https://developer.android.com/work/dpc/dedicated-devices/lock-task-mode)
  is a separate choice for installations that must restrict access to other apps.
- **Background services.** Allow automatic startup and foreground services for the
  installed apps. Enable **Start after Android boots** on the standalone server.
  Check battery restrictions and, on Galaxy, the
  [sleeping apps lists](https://www.samsung.com/us/support/galaxy-battery/optimization/).
  Keep Frame and the local server out of deep sleep. Check Wi-Fi while the display sleeps.
- **Screen control.** Use a finite Android screen timeout. Keep the tablet powered and
  grant [Alarms & reminders](https://developer.android.com/develop/background-work/services/alarms/schedule)
  for precise scheduled wake-up. Frame can wake a sleeping display. It cannot power on a
  shut-down tablet, bypass a secure lock or restart an app the user force-stopped.
- **Sensors.** For direct BLE reception, grant the receiver
  [Nearby devices](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions)
  access. Verify fresh readings with the display off. Skip this permission if another
  host or proxy handles reception.

## 48-hour acceptance test

Use the intended charger and normal Wi-Fi. Record the model, Android build, WebView
version, app versions, power settings and test results. Mark unused features as skipped.

| Test | Pass condition |
| --- | --- |
| Reboot | After any required first unlock, Frame returns and the configured services resume without a computer. Record any manual steps. |
| Daytime use | Rotate photos, charts and controls for several hours. Check responsiveness, charging and temperature. |
| Presence | Set a five-minute absence timer. Check sleep after the timer and Android timeout. Return after at least 30 minutes and confirm hands-free wake. |
| Overnight | Set display hours, for example 09:00–22:00. Check that presence respects quiet hours and the display wakes on schedule on both mornings. |
| History | Check timestamps across the night. For standalone use, confirm fresh MQTT and BLE samples in Home Assistant while the screen was off. |
| Connectivity | Interrupt Wi-Fi and restore it. Check reconnection without touching Frame. Separately test loss of internet with the LAN available. |
| Photos | Confirm cached photos still rotate offline and new photos sync when the source becomes reachable again. |
| Recovery | For standalone use, verify a backup and test restoration on an isolated installation before relying on the tablet as the only host. |

## Model compatibility record

| Model | Evidence | Still to check |
| --- | --- | --- |
| TCL NXTPAPER 11 Plus (9469X), Android 16 | ARM64, 4 KB pages. Standalone pilot with Frame 0.9.7 and Server 0.1.19. Local dashboard, Bluetooth readings and presence wake observed. | Full 48-hour checklist and recovery on the intended firmware. |

For a new model, record the exact variant, firmware, installation mode, passed tests
and remaining limits. A result applies to that combination. Repeat sleep, wake and
reboot checks after major system updates.

Continue with [preparing a self-contained Frame installation](FRAME_INSTALLATION.md).
