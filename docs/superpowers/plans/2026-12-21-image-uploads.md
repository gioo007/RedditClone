# Image uploads: implementation plan

**Goal:** Replace avatar and post image URL boxes with photo upload and Ctrl+V, and add Ctrl+V to chats and groups.

**Architecture:** An `UploadedImage` collection stores the bytes. `avatarUrl` and `imageUrl` hold `/api/images/<id>`, which a public route serves. The client shares one image-picking hook and one paste hook across all four places.

**Tech stack:** Express, Mongoose, Zod, React. No new packages.

**Spec:** [2026-12-21-image-uploads-design.md](../specs/2026-12-21-image-uploads-design.md)

## Global constraints

- No git writes and no code comments.
- JPG, PNG or WebP only, at most 500 KB after shrinking.
- Existing external URLs keep displaying.

## Review focus

- Copying cells from Excel puts both text and an image on the clipboard: paste the text.
- Pasting twice quickly must not mix two pictures.
- A failed post or avatar save must not leave an unused image behind.
- A removed post's image must not stay in a shared cache, so post images use `private` caching.
- An unsaved display name or bio must survive an avatar change.

## Task 1: Server storage and avatars

**Files:** create `server/src/models/UploadedImage.js`, `server/src/services/image.service.js`, `server/src/controllers/image.controller.js`, `server/src/routes/image.routes.js`, `server/src/schemas/image.schema.js`, `server/tests/images.test.js`; modify the users routes, controller and service.

**Produces:** `imagePath(id)`, `storeImage({ _id, owner, post, data })`, `deleteImageAt(path, owner)`, `readImageAt(path)`, `getPublicImage(id)`, and `uploadedImageSchema` for `{ data }`.

- [x] Write failing tests: upload, serve, replace, remove, wrong type, too large, signed out, ignored `avatarUrl`
- [x] Implement, then run `images.test.js`

## Task 2: Post images and AI summaries

**Files:** modify the post validator, controller and service, `ai.service.js`, `posts.test.js`, `ai-summary.test.js`.

**Consumes:** the Task 1 helpers. **Produces:** `image: { data }` on create and edit; `imageData: { mimeType, data }` as AI input.

- [x] Write failing tests: create, edit, delete, moderator removal, summary input
- [x] Implement, then run the server suite

## Task 3: Client helpers

**Files:** create `client/src/utils/imageUpload.js`, `client/src/hooks/useImagePicker.js`, `client/src/hooks/useImagePaste.js`, `client/tests/imageUpload.test.js`; modify `client/src/utils/chatImage.js`.

**Produces:** `imageFromClipboard(clipboardData)`, `centerSquare(width, height)`, `prepareAvatarImage(file)`, `resolveImageUrl(url, apiBase)`.

- [x] Write failing tests, implement, run

## Task 4: Client screens

**Files:** create `ImageField.jsx` and `AvatarEditor.jsx`; modify `MessageComposer`, `SubmitPage`, `EditPostModal`, `SettingsPage`, `EditProfileModal`, `HexAvatar`, `Avatar`, `PostCard`, `PostDetailPage`, `HiveContext`, the API client and the mock adapter.

- [x] Add mock API tests for avatar and post images, then implement
- [x] Run client tests, lint and build

## Task 5: Nginx, docs and a real check

- [x] Add `/api/images/` to both Nginx configs
- [x] Update `docs/openapi.yaml`, `docs/schemas.md` and `README.md`
- [x] Run everything, then try upload and paste in a browser
