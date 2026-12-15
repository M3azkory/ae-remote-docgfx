# Google Drive mode: one-time setup (about 5 minutes)

This puts a small private web app in **your** Google account (use your personal Gmail). It creates an **AE Remote** folder in your Drive, and the phone and the Mac exchange jobs through it.

1. Go to **script.google.com** → **New project**. Rename it (top left) to **AE Remote Drive**.
2. Delete what's in the editor, paste all of **Code.gs** from this folder, and press **Save** (💾).
3. In the toolbar, choose the function **setup** → **Run**.
   - Google asks for permission → **Review permissions** → pick your account → **Advanced** → **Go to AE Remote Drive (unsafe)** → **Allow**.
     It says "unsafe" only because you wrote the script yourself and Google hasn't reviewed it.
   - Open **Execution log**: it shows **YOUR KEY**. Copy it.
4. **Deploy** → **New deployment** → gear icon → **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**. Nobody can use it without the key.
   - **Deploy** → copy the **Web app URL** (ends in `/exec`).
5. Paste the **URL** and **key** into:
   - the Mac: AE Remote panel → **Google Drive** → **Save & test Drive**
   - the phone: Settings → **2 · Google Drive** → **Save & test Google Drive**

That's it. On the phone, switch the home screen to **Google Drive** and upload.
You or a producer can also drop PDFs straight into **My Drive › AE Remote › Inbox**.

If you ever change Code.gs: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The URL stays the same.
