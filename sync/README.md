# Automatic sync through your own Google Drive

Set up once, on a PC:

1. Open https://script.google.com with the Google account whose Drive you use, and press **New project**.
2. Delete what is in the editor, paste all of `Code.gs`, and save (Ctrl+S). Name the project, for example, "Money sync".
3. Generate an access key in your password manager: letters and digits, 40 characters, different from the backup password.
   In the script, open **Project Settings** (the gear on the left) **> Script properties > Add script property**.
   Property: `ACCESS_KEY`. Value: the key. Press **Save script properties**, then go back to the **Editor**.
4. Press **Deploy > New deployment**. Next to "Select type", press the gear and choose **Web app**.
5. Set **Execute as: Me** and **Who has access: Anyone**, then press **Deploy**.
6. Press **Authorize access** and choose your account. Google warns that it has not verified the app, because you just wrote it:
   **Advanced > Go to Money sync > Allow**.
7. Copy the **Web app URL**. It ends in `/exec`.
8. In the app: **Backup > Automatic sync**, paste the address and the access key, **Connect**. Do this on every device.

## What to know

- The address alone gives no access. Someone with the address and the key could download the encrypted file or overwrite it, but not read it.
- To lock every device out, change `ACCESS_KEY`. Then turn sync off and connect again, with the new key, on the devices you want.
- Google asks for access to all of Drive because scripts have no narrower choice here. The code only touches `money.moneyapp`.
- To cut off access: **Deploy > Manage deployments > Archive**. A new deployment gets a new address.
- After changing the code, use **Manage deployments > Edit > New version**, which keeps the address.
