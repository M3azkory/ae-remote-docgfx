# AE Remote · Doc GFX (test version)

Upload an episode script PDF from your phone. Your Mac grabs the WEB SCROLL articles, you review them on the phone, then After Effects builds the Doc GFX comps and renders them to your export folder.

```
Phone ──upload PDF──▶ AE Remote panel (Mac) ──▶ Doc GFX capture tool (screenshots, logos, highlights)
  ▲                                         └──▶ After Effects: build comps (Doc GFX v1.7 logic) → render → export folder
  └──── review list + notifications ◀──────┘
```

## Get the files
Open **Releases** in this repository (on the phone or the Mac). Each build has:
- `AE-Remote-<n>.apk`: the Android app
- `AE-Remote-Plugin-<n>.zip`: the After Effects panel

## Mac (once)
1. The Doc GFX Builder capture tool must already be installed (`Install.command` in your DocGFX_WebScroll folder).
2. Unzip the plugin and double-click **Install AE Remote.command** (the first time: right-click → Open).
3. Restart After Effects → **Window → Extensions → AE Remote**. Keep it open (docked).
4. Open the project that contains your **Doc GFX** template comp.
5. In the panel, set the **Export folder** and check the **Output module template** (default `H.264 - Match Render Settings - 15 Mbps`), then click **Save settings**.

## Phone (once)
1. Install the APK (allow "install unknown apps").
2. In Settings, enter the address, port and token shown in the panel → **Save & test**.
3. Away from the office network: install Tailscale on the Mac and the phone, and use the Mac's 100.x address.

## Each script
1. **Upload script PDF** (or Share the PDF from WhatsApp/Gmail → AE Remote).
2. Wait for "Ready to review" (you get a notification). Each web scroll shows its screenshot, highlight and logo status.
3. Untick any you don't want → **Build & render**.
4. You get a notification when the files are in the export folder.

## Google Drive mode (no Wi-Fi or Tailscale needed)
Set it up once with **google-drive/SETUP.md**. Then switch the phone's home screen to **Google Drive** and upload.
The Mac picks the job up from Drive, and you review and build from the phone the same way. PDFs dropped into **My Drive › AE Remote › Inbox** start a job too.
Each step takes a few seconds longer than over Wi-Fi.

## Notes
- The comps are built in the open project and **not saved**, the same as the panel. Save when you're back at the Mac.
- While rendering, After Effects is busy. Anything that was already in your render queue is paused, then put back.
- Jobs are kept in `~/Documents/AE Remote/Jobs`.
- Built by GitHub Actions on every push (`.github/workflows/build-apk.yml`).
