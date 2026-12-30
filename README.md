# Cutroom

Cutroom is a local video editor for short demos, product walkthroughs, and animated conversations. Start with a blank canvas or screenshots, animate individual layers, and export an MP4. The editor uses React and Remotion for preview and rendering, with a Node.js API and SQLite for project history.

**No AI key is required for manual editing, export, or tests.** The optional Gemini assistant uses Cutroom’s MCP tools to turn a brief into scenes or revise an existing video.

[Quick start](#quick-start) · [First video](#make-your-first-video) · [Video assistant](#optional-gemini-assistant) · [Export](#versions-export-and-publishing) · [Development](#development)

## Quick start

Use Node.js **22.23.2** and npm **12.0.2**. From the repository root, run

```sh
npm ci
npm run dev
```

Open [Cutroom on port 5173](http://127.0.0.1:5173). One command starts Vite and the local API. You can play the silent, vertical **Audio Player** demo without signing in.

### Create a local account

Open a second terminal in the same directory. This zsh helper reads a password without displaying it and passes it to the account command through standard input. Use 12–256 characters.

```zsh
cutroom_add_user() {
  local cutroom_password
  read -rs 'cutroom_password?Password (12–256 characters) ' || return
  printf '\n'
  printf '%s\n' "$cutroom_password" | npm run user:add -- "$@"
}

cutroom_add_user owner@example.test "Creator"
```

Sign in with the email and password you just chose. The default role is `user`. To test permissions, create two more accounts in the same zsh session.

```zsh
cutroom_add_user visitor@example.test "Visitor"
cutroom_add_user admin@example.test "Administrator" admin
```

## Make your first video

1. Select **New project**, give it a name, choose **Create**, select an aspect ratio, and choose **Create manually**.
2. On the blank canvas, choose **Emoji** from the block library. Use **Choose emoji** to pick a symbol or paste one from your keyboard.
3. At the start of the scene, open **Keyframes** and choose **Add**. Move the playhead forward, then drag the emoji to another position. Cutroom records the next keyframe automatically.
4. Open **Audio**, select **Neon**, and set the tempo to 120 BPM. Enable **Sync to beat** and choose **Bounce** for the selected layer.
5. Play the scene, select **Save changes**, then open **Versions & export** and choose **Export MP4**.

The editor supports portrait (9:16), landscape (16:9), and square (1:1) projects.

## Editing

### Finding your way around

Choose the aspect ratio before starting a new canvas. **Create manually** opens the block library. **Describe an idea** focuses the Agent brief. In **Preview**, return with **Edit** or Escape to restore the previous editing position. Pause and choose **Edit this frame** to work at the preview position instead.

Select a layer to see its track. Drag the middle to move it, drag either edge to trim it, or enter **Start (s)** and **End (s)** relative to the scene. The end time is exclusive. Keyframes move and scale with the layer. The scene and group links above the layer list let you step back out of a selection.

Choose **Help** or press **?** for a guided tour of the current editor. Use the arrow keys to step through highlighted controls and Escape to exit. Open command and layer search separately with **Ctrl/⌘ K** outside a text field.

### Screenshots and effects

In **Assets**, select or drop up to two PNG, JPEG, or WebP images per upload, up to 10 MB each. Remove unwanted files from the queue before uploading. Select a thumbnail to inspect it. Cutroom prevents deletion of images used in saved videos or active generation requests.

- **Timeline** — Add an effect at the playhead. Drag its body to move it or its handles to trim it. Reorder scenes and trim them up to the boundaries of enabled effects. Use frame stepping, snapping, undo, and redo for precise edits.
- **Typing** — Select a field on the image and set the font, size, and text color. **From image** samples the field’s inner edge to cover placeholder text. Use **Pick color from frame** for a specific pixel or a transparent background for textured fields. Escape cancels the picker.
- **Cursor path** — Place two to eight points on the frame, drag them to adjust the path, and choose a color. Add a separate **Cursor click** effect where needed.

### Layers and keyframes

Open **Properties → ＋ Object** to add text, shapes, images, a retro player, a vinyl record, emoji, or conversations. On an empty canvas the library opens automatically. Hover over a block to preview its animation.

Each layer supports up to 32 keyframes. Position, size, rotation, color, and opacity can change linearly or smoothly. Emoji and facial expressions switch at the marked frame. Keyframe timing is relative to the layer duration. Before the first and after the last keyframe, the layer holds the nearest recorded state.

Choose one of eight illustrated expressions or use a system emoji. Combined emoji such as 👩🏽‍🚀 count as one symbol. Illustrated faces can be recolored. System emoji may look different across preview and rendering environments.

### Conversations

Choose **Conversation** and enter one message per line.

```text
Me: Are you here yet? 👋
Mira: Almost at the stage
Me: I see you!
```

The first speaker starts on the right. You can swap sides, change colors and themes, or disable the typing indicator and emoji animation. A conversation supports two speakers, up to 60 messages, 400 characters per message, and 4,000 characters in total. Blank lines are ignored.

The conversation plays within the layer’s time span. **Fit to text** adjusts the entire scene duration to fit the messages. **Chat status language** sets the rendered status to English, Russian, or Polish independently of the editor language.

### Reusable presets and components

Both libraries are stored in the current browser for the signed-in account. Download a JSON file to transfer an item to another browser. Review the file before sharing it because it can contain your text and messages.

| Library       | What it stores                                             | Import action    | File limit |
| ------------- | ---------------------------------------------------------- | ---------------- | ---------- |
| My presets    | One conversation, retro player, emoji, or vinyl record     | Import block     | 64 KB      |
| My components | Two or more layers with their layout, order, and animation | Import component | 512 KB     |

Use **Save as preset** for a single supported block. To build a component, choose **＋ Object → Create component**, name it, and select at least two visible, unlocked layers. Project images are excluded. Eligible layers in a selected group are preselected.

Choose which text and color fields can be changed when inserting the component. Open **My components** to preview it using the current scene’s format and duration. Changing a color overrides that layer’s color across all its keyframes.

Each insertion is an independent group. Use **Edit → Save changes** to update the library copy for future insertions. To change the layout or layer selection, edit the group on the canvas and save a new component. Removing a library item leaves existing scenes intact. Imported components with matching names receive a numbered suffix.

### Audio and rhythm

Choose **Neon** or **Drums** in **Audio**, enter a tempo from 60 to 200 BPM, and press Enter. One built-in track spans the entire video, up to five minutes. Select a beat marker to seek to the nearest frame.

**Sync to beat** applies to bounce, shake, and glow across scenes. Disable it to use each layer’s repeat settings. These effects can run alongside the main motion and entrance or exit transitions. Setting volume to 0% keeps beat synchronization and exports a silent MP4. **No music** also removes the beat grid. Custom music uploads are not yet supported.

### Import your own audio

Open **Properties → Audio → Upload audio** and select an MP3 or WAV file up to five minutes long (mono or stereo). The browser converts it to 44.1 kHz PCM for consistent preview and export. Use **Start in track (s)** to trim the beginning, **First beat in track (s)** to locate the first beat in the original file, and **Tempo, BPM** to set the beat spacing. The timeline displays only beats inside the audible portion. A shorter track ends naturally. Saved versions retain their audio source and alignment.

## Optional Gemini assistant

1. Create a key in [Google AI Studio](https://aistudio.google.com/api-keys). Check the project’s billing and quota settings before use.
2. Create a Git-ignored `.env.local` in the repository root. Add the following line with your own key and restart `npm run dev`.

   ```dotenv
   GEMINI_API_KEY=your_api_key_here
   ```

3. Open **Chat** in a project. Choose **No images** for a graphic video or **Two images** for a screenshot walkthrough. For example, try “Show the phone screen first and highlight Next. Then switch to the laptop screen. Keep the video to ten seconds.”
4. Play the result and reload the project to check the saved video and request history. Use **Edit selected version** to revise it or **Create a new video** to start over. The previous video stays available during generation.

For a single built-in component, ask for a retro player, vinyl record, emoji, or conversation. Cutroom builds the 10-second scene directly from the validated layer. For a targeted edit, select the layer on the canvas, open **Chat**, and choose **Edit selected version**. Try these pairs in English or Russian.

| Component    | Create                                                      | Edit                                                      |
| ------------ | ----------------------------------------------------------- | --------------------------------------------------------- |
| Retro player | Create a night retro player named “Night Bus” with 18 bars. | Change the skin to berry and use 32 bars.                 |
| Vinyl record | Spin a vinyl record four times with an orange label.        | Make it spin seven times and change the label to #12aacc. |
| Emoji        | Make a floating, winking emoji.                             | Replace it with 🚀 and make it pulse.                     |
| Conversation | Create a conversation in Polish with inline emoji.          | Switch to the light theme and turn typing off.            |

The assistant sends your brief and selected images to Google. A revision also sends the selected version’s plan and any associated assets. Use only material you are comfortable sharing. The default model is `gemini-3.5-flash-lite`. Set `GEMINI_MODEL` in `.env.local` to choose another compatible model.

Type `/` in the brief to search effects in English or Russian. Try `/zoom` or `/cursor`. Use the arrow keys and Enter to insert the effect name, or Escape to close the list. **What you can ask for** shows example prompts.

## Versions, export, and publishing

**Save changes** adds a version to project history. Preview an earlier version and choose **Use as a new version** to continue editing from it.

**Export MP4** renders H.264 video with AAC audio when a track is audible. The poster uses frame 0. Remotion may download Chrome Headless Shell on the first render. Download the finished MP4 or choose **Publish version** to make it available in the gallery. Publishing another rendered version updates the same link. A localhost link works only on the machine running Cutroom.

Drafts are private to the owner and administrators. Deleting a project after confirmation removes its assets, videos, and history.

## Language

Use **EN / RU** in the header to switch languages without reloading. The menu supports arrow keys, Enter, and Escape. On first launch, Cutroom uses the first supported browser language and falls back to English. It remembers your choice in that browser.

New examples use the interface language at insertion time. Switching languages leaves existing video content intact. Older conversation layers retain Russian status labels. Write your brief in English or Russian in either interface. Specify a different language for the video when needed. For example, try “Create a two-person conversation in Polish.” Cutroom translates known system errors, including those in older projects. Free-form assistant replies and unrecognized historical messages keep their original wording.

## Development

### Local build

```sh
npm run build
npm start
```

The built app and API default to [port 4173](http://127.0.0.1:4173). See [.env.example](.env.example) for configuration. Accounts, projects, and assets persist in `data/cutroom.sqlite` by default. Rendered files live in `data/exports`. Stop the server before copying the database or use SQLite backup tools. Include the exports directory in backups and download browser-local presets and components separately.

### Checks

| Command             | Purpose                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`      | Check formatting and lint rules with Biome.                                                                                                 |
| `npm run typecheck` | Check TypeScript, including translation keys.                                                                                               |
| `npm test`          | Test access control, assets, version history, editing, localization, MCP tools, MP4 rendering, and publishing. Gemini responses are mocked. |
| `npm run build`     | Run type checks and build the frontend.                                                                                                     |
| `npm run still`     | Render frame 0 of the Audio Player demo to `out/audio-player-frame-000.png`.                                                                |

For a browser smoke test, open the demo while signed out. Sign in as the creator, upload two images, reload, and reopen the project under **Mine**. In a separate browser profile, check that the visitor can view the demo and cannot open the private draft. As the administrator, rename the draft and verify that the change survives a reload.

Translation resources live in [src/i18n](src/i18n). Add new keys in both languages. The test suite checks matching keys and interpolation parameters. The demo scene order lives in [src/video/edit-plan.ts](src/video/edit-plan.ts). After changing the demo composition, resize its rendered still to 500 pixels high and save it as `public/audio-player-cover.png` to update the gallery cover.
