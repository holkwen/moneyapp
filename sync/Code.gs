// Lets the Money app read and save ONE file, money.moneyapp, in your Google Drive.
// The file is encrypted before it gets here; this script never sees the password or your entries.
// Setup is described in README.md, in the same folder of the repository.

const FILE_NAME = "money.moneyapp";

function doGet() {
  return ContentService.createTextOutput("Money sync is running.");
}

function doPost(e) {
  const lock = LockService.getScriptLock(); // one device at a time
  try {
    const request = JSON.parse(e.postData.contents);
    checkKey(request.key); // before anything touches Drive
    lock.waitLock(20000);
    return reply(sync(request));
  } catch (error) {
    return reply({ error: String((error && error.message) || error) });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/** The key is kept in Project Settings > Script properties, never in this code. Without one, everything is refused. */
function checkKey(key) {
  const expected = (PropertiesService.getScriptProperties().getProperty("ACCESS_KEY") || "").trim();
  if (expected.length < 20) throw new Error("ACCESS_KEY is not set in the script properties, or is shorter than 20 characters.");
  if (typeof key !== "string" || hash(key) !== hash(expected)) throw new Error("The access key is missing or wrong.");
}

/**
 * base: the hash of the version the app last saw. text: the new content, if the app has something to save.
 * If the file has changed since, nothing is written and the current content is returned, so the app can merge it.
 */
function sync(request) {
  const files = findFiles(), file = files[0];
  const current = file ? file.getBlob().getDataAsString("UTF-8") : "";
  const currentHash = hash(current);
  if (request.base !== currentHash) return { hash: currentHash, text: current, copies: files.length };
  if (request.text === undefined) return { hash: currentHash, copies: files.length };

  if (typeof request.text !== "string" || request.text.length > 9000000 || JSON.parse(request.text).format !== "moneyapp-backup")
    throw new Error("This is not a Money file.");
  const saved = file ? file.setContent(request.text) : DriveApp.createFile(FILE_NAME, request.text, "application/octet-stream");
  return { hash: hash(saved.getBlob().getDataAsString("UTF-8")), copies: Math.max(1, files.length) };
}

/** Your own files with that name, newest first. Normally there is exactly one. */
function findFiles() {
  const found = DriveApp.searchFiles('title = "' + FILE_NAME + '" and trashed = false and "me" in owners'), files = [];
  while (found.hasNext()) files.push(found.next());
  return files.sort((a, b) => b.getLastUpdated() - a.getLastUpdated());
}

function hash(text) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
