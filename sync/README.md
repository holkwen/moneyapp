# Automatic sync through your own Google Drive

Set up once, on a PC:

1. Open https://script.google.com with the Google account whose Drive you use, and press **New project**.
2. Delete what is in the editor, paste all of `Code.gs`, and save (Ctrl+S). Name the project, for example, "Money sync".
3. Press **Deploy > New deployment**. Next to "Select type", press the gear and choose **Web app**.
4. Set **Execute as: Me** and **Who has access: Anyone**, then press **Deploy**.
5. Press **Authorize access** and choose your account. Google warns that it has not verified the app, because you just wrote it:
   **Advanced > Go to Money sync > Allow**.
6. Copy the **Web app URL**. It ends in `/exec`.
7. In the app: **Backup > Automatic sync**, paste the address, **Connect**. Do this on every device.

## What to know

- Keep the address private. Anyone who has it can download the encrypted file or overwrite it, but cannot read it.
- Google asks for access to all of Drive because scripts have no narrower choice here. The code only touches `money.moneyapp`.
- To cut off access: **Deploy > Manage deployments > Archive**. A new deployment gets a new address.
- After changing the code, use **Manage deployments > Edit > New version**, which keeps the address.
