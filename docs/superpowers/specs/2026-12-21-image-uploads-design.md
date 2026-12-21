# Image uploads: design

Status: approved 2026-12-21

## Intent

People add pictures by choosing or pasting a photo, never by typing an image URL. Profile pictures and post images work the way chat images already do.

Items marked **(call)** are choices made while writing this design, not requests.

## Requirements

1. A user can add, replace and remove their profile picture.
2. An image post takes a photo from the device instead of an image URL. Editing an image post works the same way.
3. The avatar and post image URL boxes are removed.
4. Ctrl+V pastes a copied photo in four places: profile picture, post image, one-to-one chats and group chats. A photo can also be dragged onto the page in the same places.
5. Images are handled like chat images: JPG, PNG or WebP, shrunk in the browser, checked by the server and stored in MongoDB.

## Non-goals

- Community banner and icon uploads. They stay URLs **(call)**.
- A manual crop tool and several images per post **(call)**.

## Approaches

1. **Store the image in MongoDB and serve it from its own link (chosen).** Storage matches chat. `avatarUrl` and `imageUrl` hold a short link, so every place that shows them keeps working and browsers can cache the picture.
2. **Put the image data inside `avatarUrl` and `imageUrl`.** Less code, but every feed response would carry full images.
3. **A hosted service such as Cloudinary.** Faster delivery, but needs an account and secret keys on every machine.

One difference from chat: chat images are private and need a signed-in request. Avatars and post images are already public, so their link is public too.

## Behaviour

### Choosing and pasting

- The file button and Ctrl+V follow the same path: check, shrink, preview, and show the same errors.
- Pasting text still pastes text. Only a paste containing an image file is intercepted.
- If the clipboard holds several images, the first is used **(call)**.

### Chats and groups

- Both use `MessageComposer`, so one change covers both. The pasted photo appears as the existing preview and is sent when the user presses Send.
- Pasting is ignored while the composer is disabled.

### Profile picture

- Settings > Profile shows "Upload photo", and "Remove" when there is a picture.
- The photo is center-cropped to a 256x256 square **(call)** and saved immediately **(call)**.
- Pasting works anywhere on the Profile tab.
- Removing the picture brings back the initials.
- Existing Google and URL avatars keep working until replaced or removed.
- Saving the rest of the profile form does not change the picture.

### Background and bio (added after the first build)

- The profile background is uploaded like the avatar, center-cropped to 4:1, through `PUT` and `DELETE /api/users/me/banner`. `PATCH /api/users/me` stops accepting `bannerUrl`.
- Your own profile has a camera button on the background and on the avatar.
- Pasting a photo in Settings > Profile or on your own profile asks whether it is the profile photo or the background.
- The bio sits under the name, beside the avatar. Your own profile shows "Add a bio" when it is empty.

### Posts

- The Image tab shows a photo picker with a preview and a remove button. Publishing needs a photo.
- Pasting a photo while on the Discussion or Link tab switches to the Image tab, keeping the title and body **(call)**.
- Existing image posts with an external URL still display. Editing one keeps that image unless a new photo is chosen.

## Server

- A new `UploadedImage` collection holds the bytes, type, owner, and what the image belongs to (a user or a post). `ChatImage` is unchanged.
- `PUT /api/users/me/avatar` and `DELETE /api/users/me/avatar` need sign-in.
- Creating or editing a post accepts `image: { data }` in place of `imageUrl`. `PATCH /api/users/me` stops accepting `avatarUrl`.
- `GET /api/images/:id` is public and returns the image bytes with a long cache time.
- Every upload gets a new id, so a replaced picture never shows from an old cache. The replaced image is deleted.
- Deleting a post deletes its image. An image on a moderator-removed post stops being served. Browsers that already cached it may keep their copy.
- The server detects the type from the bytes and rejects anything over 500 KB after shrinking, as chat does.

## Things that would break without extra work

- **AI summaries** download post images by URL. For uploaded images they must read from the database instead.
- **Nginx** limits `/api/` to 20 requests a second. A page of avatars could hit that, so `/api/images/` needs its own location in both config files.
- **Separate domains:** Helmet's default header blocks images when the client and API are on different domains. The image route must allow it, and the client must build links from `VITE_API_URL`.

## Failure looks like

- a feed response containing image data;
- an uploaded file being served as anything other than JPG, PNG or WebP;
- one user changing another user's picture;
- pasting text no longer working in chat.

## Testing

- Server: upload, replace, remove, wrong type, too large, signed out, post create, edit and delete, removed post, and AI summary of an uploaded image.
- Client: finding an image in clipboard data, square crop sizes, and image links.
- Existing tests that send `imageUrl` or `avatarUrl` are updated to the new format.
- Mock mode and `docs/openapi.yaml` are updated.
