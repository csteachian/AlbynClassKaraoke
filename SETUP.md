# Class Karaoke – setup guide

The app is now three small files plus a picture (`index.html`, `styles.css`, `app.js`, `config.js`, `img/`)
and a Google Sheet that acts as the database. A short Google Apps Script attached to the Sheet
lets the web page read and write it. Google never pauses it, so there is nothing to restart after a holiday.

You can try the app right now without any setup: open `index.html` in a browser. With no
Apps Script URL in `config.js` it runs in **demo mode** (data stays in that browser, teacher password `demo`).

---

## 1. Create the Google Sheet (2 minutes)

1. Go to <https://sheets.new> while signed in to the Google account you want to own the data
   (your school account is fine).
2. Name it something like **Class Karaoke**.

## 2. Add the script (3 minutes)

1. In the Sheet, open **Extensions → Apps Script**.
2. Delete the sample code in `Code.gs`, then paste in the whole of this folder's `Code.gs`. Click **Save** (💾).
3. In the function drop-down at the top, choose **setup** and click **Run**.
   - Google will ask you to authorise the script. Click **Review permissions**, pick your account,
     then **Advanced → Go to (project name) (unsafe) → Allow**. ("Unsafe" only means Google hasn't
     reviewed your own private script.)
   - This creates two tabs in the Sheet: **Songs** and **Students**.
4. Set the teacher password: click the ⚙️ **Project Settings** cog on the left, scroll to
   **Script Properties**, edit `TEACHER_PASSWORD` and type your own password. Save.

## 3. Publish the script as a web app (2 minutes)

1. Click **Deploy → New deployment**.
2. Click the ⚙️ next to "Select type" and choose **Web app**.
3. Set:
   - **Execute as:** Me
   - **Who has access:** **Anyone** (students don't need to sign in; the script itself checks the class list and teacher password)
4. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

> If your school Google Workspace doesn't offer "Anyone", choose "Anyone within [your school]".
> Students will then need to be signed in to their school Google account in the same browser.

## 4. Connect the web page

Open `config.js` and paste the URL between the quotes:

```js
window.KARAOKE_CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfy.../exec",
  CLASS_NAME: "Class Karaoke"
};
```

Open `index.html` again: the yellow demo banner is gone and the app now uses your Sheet.

## 5. Add your students

Either:
- In the app: **Teacher → Class list**, paste a column of names from your register, click **Add to class list**; or
- Straight in the Sheet: type names in column A of the **Students** tab (one per row, under the header).

## 6. Put the page online for students

Any free static host works, because there is no server code in the page. Options:
- **GitHub Pages** – put the files in a GitHub repository and turn on Pages (Settings → Pages).
  Claude can set this up for you if you'd like.
- **Netlify Drop** – drag the folder onto <https://app.netlify.com/drop>.
- Your school's web space or Google Sites embed.

---

## Changing the script later

If you edit `Code.gs`, use **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**.
That keeps the same URL, so `config.js` doesn't need to change.

## Moving your old songs across (optional)

In Supabase, open **Table Editor → songs → Export → CSV**. In the Sheet's **Songs** tab, paste the
columns in this order:

| Sheet column | From Supabase column |
|---|---|
| ID | `id` |
| Title | `title` |
| Artist | `artist` |
| Student | `submitter_name` |
| YouTube | `notes` (the old app stored the link here) |
| Status | `stat` (`pending` or `played`) |
| Submitted | `created_at` |
| Played | `updated_at` (only for played songs) |

For students, export **allowed_students** and paste `student_name` into column A of **Students**.

## How it behaves

- Each student can have **2 songs** waiting at a time (change `MAX_SONGS_PER_STUDENT` at the top of `Code.gs`).
- Students pick their name from the class list. Names not on the list can't add songs.
- Students can only remove their own queued songs.
- The teacher password is checked by the script and is never in the web page's code
  (the old app had it in the page, where a student could find it).
- **Fair pick** gives every waiting student an equal chance, however many songs they added.
  Untick it for the old behaviour (every song has an equal chance).
- The dashboard refreshes itself every 30 seconds.
- Google's free limits (about 20,000 script runs a day) are far beyond what a class uses.

## Troubleshooting

- **"Couldn't reach the song list"** – check the URL in `config.js` ends in `/exec`, and that the
  deployment's access is "Anyone".
- **"Sheet "Songs" is missing"** – run `setup` again in Apps Script.
- **Changes to Code.gs don't show up** – publish a new version (see "Changing the script later").
