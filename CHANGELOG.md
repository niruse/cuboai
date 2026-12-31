# Changelog

All notable changes to this project will be documented in this file.

## [2.6.85]

### Fixed
- **UniFi Protect on iPhone: the picture is no longer black with the H.264 transcode.** The
  transcode cut every frame into several slices, which the Protect app on iPhone showed as a black
  picture with sound (live and recordings). It now sends one slice per frame, at the same speed and
  with one frame more delay. This applies to everything that uses the software H.264 transcode,
  HomeKit included.
- **UniFi Protect on iPhone: live sound no longer stops after a moment.** With the H.264 transcode
  on and the Protect audio gain at 0 dB, Protect now gets the transcode's own video and sound
  directly, instead of through a second FFmpeg step that released the video in bursts. With a gain
  set, or without the transcode, nothing changes.
  Thanks to @fdegier for both (#190, #189).

## [2.6.84]

**This release changes how some states are written. If you have automations, templates or
`history_stats` that compare CuboAI states, read "Changed" below before you update.**

### Added
- **German, and support for more languages.** Entity names, states, the setup and options forms and
  the actions are translated. States follow the language of the user's profile, entity names the
  language of the system. Entity ids do not change, on existing or on new installs. To add a
  language, translate `translations/en.json`.
- **The camera card, its editor and the timeline card are in German too**, including the messages of
  two-way audio and the alert types on the timeline. They follow the language of the user's profile.
  English cards look as before. The cards' texts are in the `CUBOAI_TEXT` table in `cuboai-card.js`.
  Thanks to @stieler-it for all of this (#185).

### Changed
- **BREAKING: some states are written differently, because Home Assistant can only translate plain
  keys.** In English the text on screen stays nearly the same. **Automations, templates, scenes and
  `history_stats` that compare one of these states must be changed, or they stop matching without an
  error:**

  | Entity | Old state | New state |
  |---|---|---|
  | Baby Present | `in crib`, `not in crib` | `in_crib`, `not_in_crib` |
  | Motion | `strong (2)`, `strong (3)`, … | `strong` (the number is in `raw_value`) |
  | Privacy Mode | `sleep/privacy mode` | `sleep_privacy` |
  | Caregiver Activity | `out of crib (caregiver?)`, `flagged active`, `not flagged` | `out_of_crib`, `flagged_active`, `not_flagged` |
  | Cry Detection Status, Cough Detection Status, Sleep Safety Status | `On`, `Off`, `Unknown` | `on`, `off`, `unknown` |
  | Cry Sensitivity | `High`, `Medium`, `Low` | `high`, `medium`, `low` |
  | Night Vision (also the option to select) | `Auto`, `On`, `Off` | `auto`, `on`, `off` |
  | Subscription | `No subscription` | `no_subscription` |
  | Firmware | `Unknown` | `unknown` |

  Last Alert is unchanged. The timeline card accepts the old states too, in its configuration and in
  recorded history. If you use `dashboards/packages/cuboai_sleep.yaml`, copy it again: it now counts
  both forms, so the figures stay complete across the update.
- Entity names no longer repeat the baby's name: "CuboAI Baby Present Emma" is now "Baby Present" on
  the device "CuboAI Emma".

## [2.6.83]

### Fixed
- **The music library is no longer lost when a save is interrupted.** The library file (custom
  songs, playlists and settings) was written in place, so a crash, a power loss or a
  full disk during a save could leave it empty or cut off, and the next save then replaced it with
  an empty library. A save now writes a new file first and swaps it in only when it is complete,
  so the previous library stays if the save fails. A library file that cannot be read is kept as
  `cuboai_media.json.corrupt` instead of being overwritten (#186).

## [2.6.82]

### Fixed
- **Recorded video (DVR playback) works on cameras with old firmware (for example 1.0.1761).**
  These cameras send recorded video and sound in a shorter packet layout than newer firmware and
  leave the sound's rate and channel fields empty, so playback opened but showed nothing. Both
  are now read, in the main and in the playback engine. Cameras on 3.x firmware are read exactly
  as before. Thanks to @george7551858 (#182).

## [2.6.81]

### Fixed
- **A sign-in that CuboAI blocks for security reasons says so.** When the CuboAI sign-in service
  refused a sign-in with "Unable to login because of security reasons", the form answered
  "check your credentials", although the password was not the problem. It now says the sign-in
  was blocked and that resetting the password will not help. The block itself is still being
  looked into (#179).

## [2.6.80]

### Fixed
- **Noise Level is always a number.** At 60 or above the sensor showed the text
  `elevated (>=60)` instead of the value, so Home Assistant recorded the whole sensor as text and
  could not graph it. It now always reports the 0-100 value and keeps statistics; the note is
  still in the `note` attribute. **If an automation matches the text `elevated (>=60)`, change it
  to a numeric condition (above 59).** Thanks to @stieler-it (#175).
- **Mat BPM keeps long-term statistics.** The sensor had a unit but no state class.
- **Mat BPM and Mat Battery are unavailable when no breathing mat is connected.** They stayed
  available and showed `unknown`, because the check for "no mat" compared a word against a
  number. Mat State is unchanged and still reads `none`. Thanks to @stieler-it (#176).

## [2.6.79]

### Fixed
- **Cameras on old firmware (for example 1.0.1761) connect and show video.** These cameras answer
  the local search on a different port, need a different start command for video and send video
  frames without a picture size. All three are now handled. Cameras on current firmware get the
  same requests as before. Thanks to @george7551858 (#169).
- **Sensors on old firmware no longer drop to `unknown` on every poll.** Requests that a camera
  never answers made each poll run past its time limit, so all local readings were thrown away.
  A request that stays unanswered on three polls in a row is now skipped for that camera and
  tried again every six hours, so a firmware update is picked up without a restart. Thanks to
  @george7551858 (#170).
- **go2rtc is downloaded for macOS when Home Assistant runs on a Mac.** The Linux binary was
  downloaded there and could not start, so streams were refused. Thanks to @george7551858 (#168).

## [2.6.78]

### Fixed
- **A failed cloud request no longer blanks the alerts and the camera state.** When the request
  for a camera's alerts or state failed or timed out, the Last Alert sensor and the alert list
  went to `unknown` for one poll and then came back, so an automation or notification could
  fire a second time for an old alert. The last values are now kept until the next good answer,
  and kept alerts still drop out once they are older than the alert time window.

### Security
- **Song and playlist names in the card's music panel are shown as text.** Names, links and
  "added by" values from the shared song library (for example a YouTube or Spotify title) were
  placed into the panel as HTML. They are now always shown as plain text. Normal names look and
  work as before.

## [2.6.77]

### Fixed
- **UniFi Protect with microphone sound no longer falls up to 10 seconds behind.** With the
  microphone turned on for a camera, the picture in Protect could lag about 10 seconds behind
  the camera when the sound arrived late. The video now waits for late sound for no more than
  0.2 seconds. Streams without microphone sound are unchanged. Thanks to @hyzhangsf (#155).

## [2.6.76]

### Security
- **A Spotify song's title is read only from Spotify.** To play a Spotify song, the speaker reads
  the song's page for its title and searches it on YouTube. Any media link that contained the
  text `spotify.com` was treated as a Spotify link and requested as it was. Now only a link to
  `open.spotify.com` is requested, always over https, and no more than 512 KB of the page is
  read. Real Spotify song, album and playlist links work as before.

## [2.6.75]

### Fixed
- **The alert list shows the newest alerts again.** When the time window (12 hours by default)
  held more alerts than the list shows (5 by default), the "last alert" sensor and its alert list
  kept the oldest ones and stopped updating, while the CuboAI app went on showing new cry and
  cough alerts. The list now always holds the newest alerts in the window. Thanks to
  @gcracolici (#158, #159).

## [2.6.74]

### Added
- **Microphone audio for UniFi Protect.** A camera adopted in UniFi Protect can now send its
  microphone sound together with the video. It is off by default: turn it on per camera in the
  integration's options, and set the gain there (-12 to +24 dB) if the sound is too quiet or too
  loud. A camera that was adopted before this version has to be removed from Protect and adopted
  again once for the sound to appear (export the recordings you want to keep first). Thanks to
  @hyzhangsf (#152).

### Changed
- **A lullaby starts sooner.** Play wrote the volume and the timer to the camera every time,
  even when the camera already had exactly these values, and then waited a second and read the
  status back only to write it in the log. The write is now skipped when nothing would change,
  and the wait and the read-back are gone, so the refresh after play also starts about 2 seconds
  earlier. Reported by @essentrix83 (#149).
- **Night vision, flip screen, sleep mode and the status LED show their new value at once.** They
  used to change in Home Assistant only after the camera answered, 1 to 5 seconds later. If the
  camera does not take the command the old value comes back and the error is shown (#149).
- **A refresh is shorter.** One refresh asked the camera about 14 questions one after another and
  took 10 to 11 seconds on a Cubo Plus. Temperature and humidity were read twice; the second read
  now happens only when the first did not carry them. Four settings that only change when you
  change them (night light brightness, cry detection, cough detection, lullaby volume and timer)
  are now read on every fifth refresh, and on every refresh that follows a command from Home
  Assistant. A change made in the CuboAI app to one of these four can therefore take a few
  minutes to show (#149).

### Fixed
- **A night vision change the camera did not take is now an error.** It was only written in the
  log, and the entity showed the new mode until the next refresh put the old one back. The
  command is also tried a second time, like the other camera commands.

## [2.6.72]

### Fixed
- **The night light shows its new state at once.** After turning the night light on or off,
  Home Assistant only showed the change after the next refresh, 12 to 22 seconds later on a
  Cubo Plus, although the light itself had already switched. The new state (and the brightness,
  when the camera took it) is now shown as soon as the camera accepts the command, and the
  refresh still confirms it. Reported by @essentrix83 (#147).

## [2.6.71]

### Fixed
- **The night light turns on again on cameras that ignore the brightness command.** Turning the
  night light on with a brightness sent the brightness first. Some cameras (a Cubo Plus on
  firmware 2.0.2282) never answer that command, and its failure stopped the light from being
  switched at all. The light is now switched first, and a brightness the camera does not answer
  only writes a warning in the log. Reported by @essentrix83 (#145).

## [2.6.70]

### Fixed
- **After unlocking the phone the video plays again by itself.** Locking an iPhone with the camera
  on the screen paused the video. After the unlock the stream was still connected, but the
  picture stayed frozen, with dimmed buttons, until the app was restarted. The card now plays a
  video that the phone paused, a second after the page is back. A pause you made yourself with a
  tap is left alone, and so is a video in a floating window, which has its own pause button. If
  the phone allows sound only after a tap, the picture comes back muted.
- **After unlocking the phone the picture comes back sooner.** The card now reconnects at once
  after an unlock, and no longer cancels its own reconnect half a second later (it counted the
  locked minutes as "no picture for 10 seconds").
- **While the video floats over another view, nothing of the card shows on that view.** The small
  box that keeps the floating video alive was visible in the bottom corner of every view. It now
  sits behind Home Assistant's header bar.

## [2.6.69]

### Fixed
- **No more short audio dropouts every few seconds on iPhone and iPad.** The camera stamps audio
  with whole seconds only, and the stream restarted its count of audio frames at every second.
  An audio frame lasts 64 ms and a second holds 15 or 16 of them, so the step into the next
  second was 104 ms or 40 ms. Chrome plays over that; Apple's HLS player and WebKit trust the
  timestamps and muted the sound for a moment each time. Every audio frame is now stamped exactly
  one frame after the last, and the camera's second is used only as a check: when lost frames or
  a camera clock change move the sound more than 250 ms away from it, it is put back in one step.
  Reported by @rowancoe (#141).

## [2.6.68]

### Security
- **Alert photos are no longer public.** With *Download alert images locally* on (the default),
  the photos were saved in `www/cuboai_images/`. Home Assistant serves everything in `www` at
  `/local/` without a login, also through a remote address, and a photo's name could be guessed
  from the camera's serial number and the alert time. The photos are now kept in `cuboai_images/`
  in the configuration folder, which Home Assistant does not serve, and each one is served only at
  an address that carries a signature (`/api/cuboai/alert_image/<file>?token=…`). Photos found in
  the old folder are moved on the first start, and the folder is removed when nothing else is in
  it. Reported by @DerHerzog7 (#139).

### Changed — BREAKING for anyone who builds the photo address by hand
- The `image` of an alert (*Last Alert* sensor) and the `image_url` of the session history now hold
  the new signed address. The timeline card and anything else that uses the attribute as it is
  keep working. A template, card or notification that builds `/local/cuboai_images/<name>.jpg`
  itself has to use the attribute instead: the old address answers 404.
- Cached YouTube/Spotify songs stay in `www/cuboai_cache/`, because a speaker fetches them without
  a login.

### Fixed
- **Saving the options no longer moves the stream to another port.** With a recorder connected
  (an NVR, UniFi Protect), a reload could move the RTSP port from 8557 to 8558 and the log blamed
  "another process" that did not exist. The connections of the stopped streaming engine stay in
  the system for a minute, and the check for a free port counted them as a holder. It now checks
  the way the engine itself binds, so only a program that is really listening on the port counts.
  Reloads are also faster, because they no longer wait for those connections. Reported, with the
  cause, by @T1M30UT (#137).
- **UniFi Protect is no longer locked out by the NVR stream password.** Protect signs in to the
  video stream with the username and password it was added with, not the NVR stream ones. With a
  different NVR stream password its picture froze on the last frame and nothing showed an error.
  Configure now refuses an NVR stream username and password that differ from the UniFi Protect
  ones while both are on; an install that already has the mismatch gets a warning in the log and
  a line in the diagnostics download. An empty NVR stream password still works with Protect.
  Reported by @T1M30UT (#138).

## [2.6.67]

### Security
- **The streaming engine's API is no longer reachable from your network.** The go2rtc API (port
  `1985`) has no password, and it listened on every network interface. Any device on the same
  network could read the generated configuration (the camera's credentials and the NVR stream
  password), take snapshots, watch and listen live, and use the talk-back stream. The API now
  listens on `127.0.0.1` only. Everything inside Home Assistant already used that address, so the
  card, the camera entities, HomeKit, the NVR streams (RTSP) and UniFi Protect work as before.
  Reported and fixed by @T1M30UT (#135, #136).

### Changed — BREAKING for anyone reading the API from another machine
- `http://<HA-IP>:1985/...` no longer answers from another computer: the `stream.html` test page,
  an external go2rtc or Frigate that pulls over HTTP, or a script that reads `/api/streams`. Use
  the RTSP URL for a recorder, and for diagnostics run the request on the Home Assistant host
  against `127.0.0.1` ([docs/nvr-troubleshooting.md](docs/nvr-troubleshooting.md), step 3).
- If AlexxIT's WebRTC Camera integration points at this Home Assistant by its network address
  (for example `http://192.168.1.10:1985`), the address is changed to `http://127.0.0.1:1985`
  at the next start, and a line in the log says so. When Home Assistant runs in a container on
  bridge networking and the address is not recognised as its own, the log asks you to change it
  by hand.

### Fixed
- An IPv6 address in the WebRTC Camera URL kept its brackets when only the port was updated.

## [2.6.66]

### Fixed
- **The floating-window button no longer stops working.** On an iPhone, pressing it before the
  video had its first picture opened the floating window for a moment and closed it, and after
  that the button did nothing until the app was restarted. The button is now dimmed, and ignores
  a press, until the video has a picture.
- **The floating video window no longer stays black.** With the video in a floating window
  (Picture-in-Picture) and the app in the background, a stream that dropped was not reconnected
  until the app was opened again, because the card leaves pages in the background alone. It now
  reconnects while a floating window is showing. And on an iPhone the floating window went black
  the moment you moved to another dashboard view: an iPhone draws nothing for a video that is no
  longer in the page. The player now stays in the page, hidden, for as long as its floating
  window is open. Back on the dashboard with the window still open, the card no longer starts a
  second stream next to it (the picture showed twice, and the new one took about 8 seconds to
  appear): it carries on with the one you are watching.
- **Opening the dashboard should no longer make the picture jump, flash black or say
  *Reconnecting…*.** Opening the card (most visibly in the iPhone app) showed the snapshot, one
  black frame, then a smaller picture with black bars and *Reconnecting…* over it, and only then
  the live picture at full size, with everything under the picture moving up and down. The card
  now remembers each camera's shape, so after the first time a camera has been opened on a device
  the picture is meant to keep one size from the moment the card opens; the snapshot or the last
  picture is kept on screen until the live picture is showing (on a cold start, from the moment
  the snapshot has loaded, and for at most 25 seconds); and *Reconnecting…* is kept for a real
  reconnect, such as moving between Wi-Fi and mobile data. If opening takes more than 4 seconds
  the card says *Connecting…*. Checked against a model of the player, not yet on an iPhone.

## [2.6.65]

### Added
- **A volume slider for music, under Now Playing.** Music reaches the camera in two ways, and the
  one slider controls whichever is playing: a lullaby the camera plays itself (the camera's own
  lullaby volume), or a song streamed to the speaker (YouTube, Spotify, text-to-speech, any
  `play_media`). A label next to the slider says which of the two it is moving.
- **The Speaker entity's volume now changes the sound.** `media_player.volume_set` on the Speaker
  used to store a number that nothing used. The camera has no working speaker-volume command, so
  the volume is applied to the song before it is sent. Changing it while a song plays takes effect
  within about a second, with no reconnect. 100% is the sound as it was before this version, and
  lower values turn it down. This works from any Home Assistant media control or automation, not
  only from the card. Live talk through the microphone is not affected.

### Changed
- **The Speaker's volume starts at 100% after this update**, whatever it showed before (usually
  50%), because the old number never changed the sound. Set the level you want once; it is kept
  across restarts from then on.

### Fixed
- **Lullaby volume no longer lands one step low or jumps back.** Setting 29% sent 28 to the camera,
  and the entity kept showing the old level until the next poll.
- **A lullaby no longer flips back after a command.** Reading the camera's state takes about 13
  seconds, and a read that began before a command finished after it and overwrote it: a lullaby
  you stopped showed as playing again, one you started showed as idle (and was then stopped by
  the Speaker's queue), and the volume jumped to the old level. For 30 seconds after a command the
  Lullaby entity now shows what was commanded.

## [2.6.64]

### Fixed
- **Other integrations no longer fail to load because of CuboAI's log cleaning** (#133). The log
  cleaning added in 2.6.59 runs on every log line in Home Assistant and assumed each one has a
  logger name. A line without one (Python's `logging.makeLogRecord({})` makes these) made it
  crash, which broke other integrations that log that way, such as the InfluxDB client. Lines
  without a name are now passed through untouched. Thanks @brott8!

## [2.6.63]

### Added
- **YouTube and Spotify playlists play as their songs.** Play a YouTube playlist link (with
  `list=`), a Spotify playlist or a Spotify album, and the speaker queues every song in the list's
  order. Before, a Spotify playlist played one YouTube video found by the list's name, and a YouTube
  playlist only its first song. No Spotify account is needed: the list is read from Spotify's public
  embed page, and each song plays from its YouTube match, as single Spotify songs already did. Lists
  are capped at 300 songs. A YouTube link to one song inside a list (`watch?v=...&list=...`) still
  plays that one song.
- **Add a playlist link to the library in two ways.** Paste a playlist link in *Add Song* and choose
  *the playlist as one item* (plays all its songs, and follows the list when it changes) or *its
  songs, each one on its own*. Either way it can also go into an existing saved playlist, or into a
  new one named after the list. Songs already in the library are not added twice, and the link is
  saved without its tracking parameters (`si=`, `pi=`).
- **New service `cuboai.get_playlist`**: returns the songs (name, link, length) of a YouTube or
  Spotify playlist link. Read-only.

## [2.6.62]

### Fixed
- **A cached song whose file was deleted plays anyway.** If a queued song's cached copy disappears
  before its turn (the cache was cleared, or the file removed), it is downloaded again and played in
  its place instead of being skipped. Measured on a camera: re-downloaded in 3.3 s while the previous
  song was still playing, then played right after it with no silence. A song is downloaded again
  only once; one that still fails is skipped as before.

## [2.6.61]

### Fixed
- **The yt-dlp requirement no longer conflicts with Home Assistant.** 2.6.60 asked for yt-dlp
  2026.10.26 or newer, but Home Assistant's own media extractor pins exactly 2026.07.04, so the two
  could fight over the installed version (and Home Assistant's integration check failed). The floor is
  now 2026.07.04: still a big upgrade for old installs, and the same version Home Assistant uses.

## [2.6.60]

### Changed
- **Songs follow each other without silence.** A queue of YouTube or Spotify songs (Play all, a
  playlist, or songs added while one plays) used to open a new connection to the camera speaker for
  every song, convert the whole song before the first sound, warm up and pad 3.5 s of silence at the
  end: 8-11 s of silence between songs, measured. Now the whole queue streams through one open
  connection, each song is converted while it plays, and the next song is fetched during the current
  one, so it starts on the very next audio frame (0 silence frames, measured on a camera).
- **YouTube downloads refused with 403 are tried once more** with a fresh link. YouTube refuses some
  download links at random; the retry usually gets through. Other errors (a private or removed
  video) are not retried.
- **Requires a recent yt-dlp**, so Home Assistant upgrades an old copy (corrected in 2.6.61).

### Added
- **A song bar under Now Playing**, like any player: time played, a bar to drag to any point, time
  left, and -15 s / +15 s. Moving within a song is instant, with no reconnect and no silence.
- **The Speaker entity supports seek**, with position and length, so Home Assistant's own media
  controls and `media_player.media_seek` work too.

## [2.6.59]

### Changed
- **Logs no longer contain passwords, tokens or personal details** (#130). Log files are what gets
  attached to issues, so every line the integration writes is now cleaned before it is written, with
  nothing to switch on:
  - passwords, tokens, the camera's TUTK UID and your account id are replaced with `**REDACTED**`;
  - your account email shows as its first letter and domain (`n…@gmail.com`);
  - camera ids are shortened to their last 4 characters (`…B447`), so two cameras can still be told
    apart.
  This covers `home-assistant.log` (including Home Assistant's own lines about the integration and
  tracebacks), the debug trace file, and `go2rtc.log`, where the streaming engine's command line used
  to show the camera's UID, account and password with debug logs on. In `go2rtc.log` camera ids stay
  whole, because the downloadable diagnostics read it by camera id (and still replace them with
  `camera_1`, `camera_2` when exporting). Names are unchanged: the integration's title, stream names
  and RTSP addresses stay as they were.

## [2.6.58]

### Added
- **Now Playing shows where the song came from and what's next.** After *Play all* in the song
  collections or a saved playlist's play button, a second line reads e.g. "From: Sleep · Russian ·
  song 3 of 56 — Next: …" (in Hebrew, English or Russian, like the rest of the collections). Every
  device sees the same line; playing a single song clears it.

## [2.6.57]

### Fixed
- **Now Playing shows the song's name for collection songs**, instead of the YouTube link.

## [2.6.56]

### Added
- **Play all in the song collections.** A green *Play all* button under the style and language
  buttons plays every song the view shows, one after another, on the camera's speaker. Shuffle
  mixes the order; Repeat and Play time work as they do for a saved playlist.
- **50 more songs** (135 in all): 49 Russian lullabies from Мир Томми и Молли (Russian sleep now has
  56 songs) and "Синий трактор – По полям" in Russian baby songs. Every new link was opened and
  checked like the first ones.

### Docs
- README: an example for the song collection options (choose languages and styles, or hide the
  collections).

## [2.6.55]

### Fixed
- **Fewer lost video fragments.** The camera sometimes sends a fragment with an extra 8-byte header;
  these were dropped and requested again. They are now read correctly, live and in recordings
  (#132). On the H.264 test camera loss fell from about 1.1 % to under 0.1 %.
- **Lost fragments are rebuilt from the camera's parity data** when one fragment of a group is
  missing, instead of waiting for a resend (#132).
- **The stream recovers after a network blip.** A send error during a Wi-Fi drop no longer ends the
  video reader, and after a long outage the stream re-anchors instead of stalling until a reconnect.
  A lost first fragment is now requested again too (#132).
- **A slow camera answer no longer reconnects the session.** Some reads take the camera 1-4 s; the
  session now waits on the live connection, with the whole call capped at 12 s
  (`CUBOAI_IOCTL_BUDGET_S`) so the regular poll keeps its time (#132).
- **Stream health figures stay honest** over long uptimes (no more recovery above 100 %), and a
  history record with a camera clock that stepped back no longer pins the history (#132).

Each stream fix has its own switch (`CUBOAI_AV_EXT`, `CUBOAI_FEC`, `CUBOAI_RESYNC`,
`CUBOAI_EDGE_WRAP`), all on by default.

Contributed by @Fredde87 (#132).

## [2.6.54]

### Added
- **Song collections in the music library.** 85 ready-made YouTube songs in five styles: sleep,
  morning & play, baby songs, calm music, and white noise & nature sounds. The sung styles come in
  Hebrew, English and Russian; calm music and white noise are instrumental. Open *Song collections*
  in the song library, pick a style and a language, and play a song on the camera's speaker or add
  it to a playlist. Every link was opened and checked (title, channel, length, playable,
  family-safe) before it went in.
- **Choose what the collections show**, in the card editor or YAML: `show_song_collections`,
  `song_languages`, `song_styles`, `default_song_style` and `default_song_language`. Instrumental
  songs always show; with a single language the language buttons are hidden.

## [2.6.53]

### Fixed
- **Settings switches no longer send a damaged command when the camera's reply is cut short** (#131).
  Turning on cry detection, a detection zone or a few other settings first reads the current settings
  and writes them back with the change. If that read came back short, the command could be sent with
  missing fields and no error. It now stops with a clear error in the log instead.
- **Stream tuning values are checked on the live stream too** (#131). A wrong `CUBOAI_*` value was
  only corrected by the command-line tool; the video stream itself now applies the same limits.

### Added
- Diagnostics: the stream statistics now also count what Home Assistant sends to the camera
  (acknowledgements, commands, retries, send errors), and the health line shows command retries and
  send errors when there are any (#131).
- For developers: `set_verified()` reads a setting back after changing it and reports whether the
  camera really applied it, and the `cuboai_validate` tool can fade the lullaby volume with
  `--volume-ramp` (#131). Neither is used by the integration itself.

Contributed by @Fredde87 (#131).

## [2.6.52]

### Changed
- **The browser console now says when a CuboAI card had to be registered again** (#126). When Home
  Assistant's frontend swaps its element registry after the card file has run (#118), the card
  registers itself again and logs `CuboAI: registered cuboai-camera-card after frontend
  initialization`. If a card cannot be registered at all, the console says so with the reason, and
  the other cards still load.
- Tests: a scenario harness runs the whole card file through registry swaps, retries and failures,
  and CI now runs the Node-based card tests.

Contributed by @brott8 (#126).

## [2.6.51]

### Fixed
- **"Custom element doesn't exist: cuboai-camera-card" now and then after a reload** (#118). While the
  Home Assistant frontend starts, it swaps the browser's element registry for a new one. When the card
  file ran before that swap, the cards were defined in the old registry, which the dashboard no longer
  looks at, so it waited 2 seconds and showed the error even though the file had loaded. The card now
  checks again shortly after it loads and defines any card that is missing from the registry in use at
  that moment. It never overrides `customElements.define` for other elements.
- **H.264 cameras: recordings no longer start in the middle of a picture.** By its first byte alone, an
  ordinary H.264 picture looks like an H.265 setup block, so on a recording (which carries no keyframe
  flag of its own) every picture counted as a keyframe. Playback could start mid-sequence, which shows
  as a frozen or black picture on iPhone while Chrome hides it. The codec and keyframe checks now read
  the full two-byte H.265 header, everywhere they are made. The same check also stops a live stream
  from ever being announced as H.265 when the first picture it sees is an ordinary H.264 one.
- **Live stream: a picture is no longer dropped when the camera's fragment counter wraps.** The live
  reader ordered a picture's pieces by their 16-bit number, so a picture spanning 65535 → 0 was put
  together from a middle piece and thrown away, about every 11 minutes at 0.8 Mbps, with a short hold
  each time.

### Changed
- Two test fixtures use invented identifiers instead of values copied from a contributor's camera (#125).

Reported and diagnosed by @brott8 (#118) and @Fredde87 (the H.264 and fragment fixes, #125).

## [2.6.50]

### Fixed
- **HomeKit shows the H.264 transcode instead of "No Response"** (#85). The transcode for H.265
  cameras (Cubo 3 / SW05) reached HomeKit on time, but the Home app still showed nothing. The
  picture's setup information (H.264 SPS/PPS) was sent only once, when the stream was opened, and
  HomeKit does not pass that on to the Apple device, so the device received a picture it could
  not decode. It is now repeated with every keyframe, as the camera's own H.264 does. This applies
  to both the Software and the VAAPI encoder; nothing to change in the settings.
- **Download diagnostics no longer calls a transcode slow because of its first seconds.** The
  "slower than real time" message read ffmpeg's average since the start, so a slow start kept it
  below the limit long after the transcode was keeping up. It now appears only when the picture is
  more than 10 seconds behind.

Diagnosed and tested by @DerHerzog7 (#85).

## [2.6.49]

### Added
- **H.264 encoder: VAAPI (Linux GPU)** (Configure, #117). The H.264 transcode for H.265 cameras
  (Cubo 3 / SW05) can now run on a Linux GPU through VAAPI instead of the processor. Choose
  **VAAPI (Linux GPU)** under **H.264 encoder** and pick the render device. It is offered only when
  Home Assistant can read and write a `/dev/dri/renderD*` device; otherwise only Software is shown.
  Software stays the default, and existing installations are unchanged. At startup the integration
  encodes one test frame on the GPU and uses software instead if that fails. Stream names and URLs
  are the same with either encoder. For Home Assistant Container, pass the render device into the
  container and include a VAAPI driver in the image; see the README.

### Fixed
- **The camera card says when its video player is missing** (#118). The picture comes from the
  WebRTC Camera card, and when that card's code had not loaded (installed from HACS but not added
  under Settings → Devices & Services, or a page from before the install) the camera card showed
  its controls with no picture and no error. After 10 seconds it now shows what to install and to
  reload the page, and the message goes away as soon as the player loads.

Contributed by @divad-iohc (#116). Reported by @kamte (#118).

## [2.6.48]

### Fixed
- **Home Assistant starts several minutes sooner** (#111). The streaming engine's watchdog, which runs
  for as long as the integration does, was started as a task Home Assistant waits for during
  startup. Startup therefore sat out its full wrap-up timeout on every start ("Setup timed out for
  bootstrap waiting on … `_watchdog()`"), and HomeKit Bridge and automations were not started
  until then. The watchdog, the camera's stream warm-up, the speaker queue and the lullaby timer
  now run as background tasks. The reporter measured startup going from about 7 minutes to about 2.
- **The RTSP port no longer moves after a restart** (#111). Home Assistant does not unload
  integrations when it stops, so the streaming engine was only stopped on a reload. Where a restart
  does not also end the container, the engine outlived Home Assistant and kept the RTSP port. The
  next start then took another one (8557 → 8558), and every NVR or Scrypted URL broke until the
  integration was reloaded. The engine is now stopped whenever Home Assistant stops, which also
  lets the camera sessions close properly.

Reported, diagnosed and tested by @mahmoudhamza21 (#111).

## [2.6.47]

### Fixed
- **The H.264 transcode no longer encodes every frame twice** (HomeKit "No Response" on a Cubo 3,
  #85). The transcode writes to the streaming engine's RTSP server, and ffmpeg pads that kind of
  output up to the frame rate it guessed for the camera by repeating frames. A Cubo 3 was guessed at
  29.92 fps while it sends 15, so more than half the frames the encoder worked on were repeats
  (`dup=604` of 1120). On a Raspberry Pi 4 the conversion then ran at 0.53–0.66x real time, so the
  picture fell further behind the longer it was open and HomeKit gave up. Each camera frame is now
  encoded exactly once.
- **The H.264 transcode starts showing sooner.** A new viewer (HomeKit, Home Assistant's player)
  waits for a keyframe before it can show anything. The transcode made one every 50 frames, which
  was 5 seconds on a Cubo 2 measured sending 10 fps. It is now every 15 frames: 1 to 1.5 seconds at
  the 10–15 fps the cameras send.

### Added
- **Size of the H.264 transcode** (Configure): `1080p` (the default, as before) or `720p`, for a
  machine that cannot convert 1080p in real time, such as a Raspberry Pi 4. A smaller camera picture
  is never enlarged. Measured on a Raspberry Pi 5 with a Cubo 2: 0.38 of a processor core at 720p
  against 0.56 at 1080p.
- **Download diagnostics says when a conversion is too slow:** any video conversion that runs below
  0.9x real time after its first 20 seconds gets a verdict with the speed, how far behind the
  picture was, and what to do. The camera is named when it is the only one being converted.

### Changed
- In the diagnostics download, `video_codecs_seen` is now `camera_video_codecs`. It only ever counted
  what the cameras send (for every camera together), never what a conversion outputs: `{"hevc": …}`
  there does not mean HomeKit was handed H.265. The new `transcode` section lists the conversions'
  progress (speed, repeated frames).

## [2.6.46]

### Fixed
- **A rejected CuboAI sign-in no longer needs a reinstall.** When CuboAI refused the saved
  session (`401 Unauthorized` from its token endpoint), the integration stayed on "Failed setup,
  will retry", and the only way back was removing it and deleting its token files. Home Assistant
  now shows **"Sign in to CuboAI again"** on the CuboAI entry instead: sign in with the same account
  (and the two-factor code, if you use one) and it reconnects, keeping your cameras, entity IDs and
  settings. Signing in with a different account is refused. Temporary network or server errors
  still just retry, and never erase the saved session.
- **Each account keeps its own session.** Tokens were also kept in two files shared by every
  CuboAI entry and read in preference to the entry's own, so a fresh sign-in could be replaced by an
  older, revoked pair, and with two accounts one could start up with the other's session. Tokens now
  live only in their own config entry. The old `cuboai_access_token.json` /
  `cuboai_refresh_token.json` files are left in place but no longer read or written. In testing,
  an existing install upgraded without being asked to sign in.

Contributed by @NartsAi (#109). Tested on a live Home Assistant: an expired access token renews into
the entry on startup without a prompt; a rejected session raises the sign-in prompt, and signing in
restores the same entry.

## [2.6.45]

### Fixed
- **Sending a file or text-to-speech to the camera speaker failed on some installs** with
  `avcodec_send_frame() returned 22 (Invalid argument)` (seen with PyAV 17.0.1). The about 3.5
  seconds of silence added to the end of every clip was not silence: a new audio frame is
  uninitialised memory, and about half the time it held invalid numbers (NaN/Inf), which the AAC
  encoder refuses. Where it did not fail, that leftover memory played as a short burst of noise at
  the end of the clip. The padding is now zeroed, so it is real silence and the send always
  completes. The encoder's channel layout is now set to stereo explicitly (it was already stereo by
  default); the camera receives the same format as before (AAC-LC, 16 kHz, 32 kbit/s) at the same
  loudness. Verified against a real camera with a silent file: every frame delivered and decoded.

## [2.6.44]

> Tested on an iPhone in the Home Assistant app with a real camera, and offline: the card's code in
> Node and in a browser against a stand-in Home Assistant, the Home Assistant side against fakes,
> and the whole path from the card's audio to the camera talk as a dry run. How the microphone
> works, for maintainers: [docs/two-way-audio.md](docs/two-way-audio.md).

### Added
- **Talk to the room from the card.** The microphone button on the video (top left) now works:
  tap it to talk through the camera's speaker, tap it again to stop. It turns amber while the
  camera opens its speaker, which takes a few seconds, and red once the camera is listening.
  - The sound travels over Home Assistant's own connection, the one the dashboard already uses, so
    it works at home and away (Home Assistant Cloud, or your own https address or tunnel) with no
    VPN, open port or WebRTC setup. Home Assistant hands it to a separate process on the Home
    Assistant machine, which runs the camera's talk session.
  - It needs Home Assistant opened over **https**: browsers only give a web page the microphone on
    a secure address. On a plain `http://` address the button says so. In the Home Assistant app
    this includes the home (internal) URL.
  - A talk lasts at most **2 minutes**. It also stops when the app goes to the background, the
    connection drops, a call takes the microphone, or no audio arrives for 6 seconds.
  - **One talker per camera.** While the camera's Speaker entity is playing a song or TTS, the
    button refuses and asks you to stop the music first; while someone is talking, songs and TTS are
    refused. Nothing is cut off.
  - **By default talking never changes the speaker.** The room's sound on your phone stays exactly
    as you and the card's audio setting have it; the phone's own echo cancellation keeps its speaker
    out of the microphone.
  - **Option `talk_mutes_speaker`** (also in the visual editor, off by default): mute the room's
    sound on this device while talking. It is muted once the microphone is captured and comes back
    inside your stop tap (an iPhone only turns sound on in a tap); a speaker tap during the talk
    stands; nothing is saved or synced to other devices. The speaker icon simply follows the
    sound. (A first, always-on version restored the sound after the talk and could come out the
    opposite way on an iPhone.)
  - Anyone allowed to control the camera's Speaker entity can talk; an admin user is not needed.
  - **Test mode:** `talk_dry_run: true` in the card's YAML runs everything except the camera, so
    nothing plays in the room. The notice on the video starts with *TEST MODE*.
  - Restart Home Assistant after updating: the talk command is registered at startup.

- **No black gap when the stream changes.** When your phone moves between Wi-Fi and mobile data
  (WebRTC stops, the fallback starts), after a reconnect, or when switching to a recording, the
  video used to go black until the new stream's first full picture (up to the camera's 4-second
  keyframe interval). The last picture now stays on screen until the new picture is really showing,
  with *Reconnecting…* if the gap outlasts a blink; it is held for as long as a reconnect can take
  (up to 25 s), then 8 s once the new stream has arrived, and an old picture is never shown again,
  so a frozen picture can't pass for live. Switching to a recording is not bridged. When Home
  Assistant rebuilds a YAML dashboard after a network change (a brand-new card, a new empty video),
  the new card starts from the old card's last picture of the same camera; and a new stream that an
  iPhone leaves paused is started (muted if the phone refuses sound without a tap). Known: on an
  iPhone, moving from Wi-Fi to mobile data can still show a short black moment; mobile data to
  Wi-Fi is seamless.
- **The picture no longer stays black after a network change.** When the phone moves from Wi-Fi to
  mobile data, the WebRTC Camera player asks Home Assistant for a new stream address at the very
  moment Home Assistant's own connection is down; that request fails and the player never tried
  again, so the picture stayed black until the app was reopened. The card now dials the player
  again once Home Assistant is back (only for a player that has played before, and never while it
  is connected or connecting).

### Fixed
- **On an iPhone the card's audio setting now applies when the camera opens.** Since 2.4.0 every
  player started muted and the card brought the sound up on the first tap, but on Apple devices that
  step is switched off (the player's own speaker button owns mute there), so an iPhone always opened
  muted: *Always Unmuted*, or a remembered unmute, was ignored. On Apple the setting is the starting
  state again, as in 2.3.x. If the phone refuses sound without a tap, the player falls back to muted
  by itself and one tap on its speaker button brings it up. Other devices are unchanged.

### Changed
- The live video no longer carries the microphone. The old, hidden mic button reconfigured and
  reconnected the video player on every tap; the talk now has its own path and never touches the
  picture.

## [2.6.43]

### Fixed
- **Sound and picture away from home.** When WebRTC can't connect (for example on mobile data
  through a Cloudflare tunnel, with no VPN), the WebRTC Camera player falls back to MSE, and two
  things in its MSE code broke playback there:
  - It sets the playback speed to the number of seconds it has buffered, many times a second, so
    over a bursty connection the speed swings between about 0.1x and 3x. The stream carried a song
    continuously (measured) while an iPhone played one-second fragments of it.
  - It trims its buffer to the last 5 seconds, and a browser removes video up to the next
    keyframe. The camera sends one every 4 seconds, so a trim can delete the frames being played:
    the picture freezes and the sound with it.

  The card now keeps the trim at least 8 seconds (two keyframe intervals) behind the playhead, and
  sets the speed itself from the real buffer: normal while 2–4 seconds are buffered, 0.8x below
  that, 1.25x above, changing rarely. Against the live camera with the real player and simulated
  mobile-data delivery, the picture kept moving 99.5% of the time (62% before; the old player
  ended frozen), with no trims into the playing frames and 8 speed changes a minute instead of
  about 500. Away from home the picture runs about 3–4 seconds behind live. At home (WebRTC)
  nothing changes. Nothing in the WebRTC Camera integration is modified; the card hooks only its
  own video element. Confirmed on an iPhone on 5G: continuous sound, moving picture.

## [2.6.42]

### Fixed
- **Two Configure fields showed their raw key**: *Maximum number of downloaded photos to keep*
  (`max_saved_photos`) and the RTSP timestamp choice (`rtsp_timestamp_cameras`, now *Burn the date and
  time into these cameras' NVR recordings*, with an explanation). A test now requires a label for
  every setup and Configure field in both translation files (the per-camera IP fields excepted; their
  keys are per camera).
- **The first-run UniFi Protect text** read "find your first camera and add them as third-party
  cameras" (a v2.6.41 wording slip). It now describes the first camera, and the label says so.
- The `cuboai.play_recording` description claimed "roughly the last 72 hours"; measured retention is
  about two days, or 18–20 hours with baby-presence detection on.

### Changed
- **README rewritten**: every setup and Configure option in one place, entity and service tables,
  one section per feature, and new screenshots of the card, playback, music, editor, timeline, setup,
  Configure, sensors and notifications. Version history and investigation notes left the README
  (they are in this changelog); deep NVR troubleshooting moved to `docs/nvr-troubleshooting.md` and
  engine internals, ports and stall tunables to `docs/advanced.md`.
- **The screenshots are rendered, not captured**: `tools/docs-images/` runs the real card code and
  the real config-flow schema against made-up sample data, so no personal data can appear in them
  and they can be regenerated.
- The example dashboard and its README use a camera named `baby`.

### Removed
- Old screenshots that showed a real device id or a real room, and an unreferenced image in the
  repository root.

## [2.6.41]

### Added
- **Several cameras in UniFi Protect.** Configure now takes a list of cameras to show in Protect
  instead of one. Earlier versions allowed one camera per Home Assistant host on the belief that
  Protect tells third-party cameras apart by the host's MAC address. Tested on a live UDM, it goes
  by the MAC each camera *reports* over ONVIF: a second device on the same address, on another
  port and reporting its own MAC, was adopted as a second camera and both streamed. Each camera
  now gets its own port and MAC. The first keeps the host's real MAC and the port set in
  Configure, so a camera already in Protect is unchanged; each further camera gets the next free
  port and a fixed, locally administered MAC derived from its id. A camera keeps its port for
  good once it has one, even when it is unticked and ticked again, because Protect remembers
  ip:port. A camera whose port is taken is reported and the others keep running.
- **Each camera appears in Protect under its own name.** Protect names a third-party camera
  "Manufacturer Model", and the Model was always "Baby Monitor", so every camera was "CuboAI Baby
  Monitor". The Model is now the device's name as renamed in Home Assistant, else the camera's
  name in the CuboAI app.
  Protect reads the name only when it adds a camera (tested live: it kept the old name through
  several minutes of its once-a-minute re-reads, and took the new one on re-adding). A camera
  added before this version needs one remove-and-add in Protect, or a rename there.
- Diagnostics reports each exposed camera separately (address, port, codec, which stream Protect
  pulls) and names the camera in every Protect verdict. Camera names never appear in it.

### Changed
- An install from v2.6.37–2.6.40 keeps its one camera in Protect on the same port and MAC; the
  first save of Configure records it as the first camera.

## [2.6.40]

### Added
- **UniFi Protect now shows a Cubo 3 as H.265.** ONVIF's original media service (Media v1) can
  only describe JPEG, MPEG-4 or H.264, so a camera sending HEVC was reported to Protect as H.264.
  Protect then labelled it H.264 while passing the real H.265 through to viewers, tested on a
  live UDM. The integration now also offers ONVIF **Media2**, which can say H.265. Offered both,
  Protect reads Media2 only, and on a live UDM it labelled an H.265 stream `h265`, took the H.265
  stream and served snapshots.

  The codec it is told is never guessed. It is H.264 when *Transcode these cameras to H.264* is on
  for that camera. Otherwise it is what the streaming engine is actually receiving from the
  camera, re-checked at most every 30 s from the engine's own status (read-only: checking never
  starts a camera session). Until the camera has streamed once since Home Assistant started, the
  answer stays H.264, as before. Media v1 keeps answering for clients that only speak v1, and
  still says H.264 there, the only value v1 allows.
- Download diagnostics shows the codec Protect is told (`unifi_protect.advertised_encoding`).
- Tested on a live UDM in both directions: Protect re-reads the codec about once a minute, and
  after switching *Transcode these cameras to H.264* its label and the video it serves followed
  within about 20 seconds, with no re-adding. A camera added before v2.6.40 stays on Media v1
  (which can only say H.264), so a Cubo 3 needs to be removed and added again once.

### Changed
- The diagnostics verdict for an H.265 camera in Protect no longer says Protect "cannot play" it.
  Protect accepts H.265 and passes it through unconverted, so the verdict now says that a viewer
  that cannot decode H.265 shows no picture, and what to turn on if that happens.

## [2.6.39]

### Fixed
- **UniFi Protect ignored a change to the H.264 option.** Protect's media server keeps the stream
  address it is given when a camera is adopted. A reconnect, Protect's own "re-adopt" and a restart
  of the streaming engine all left it pulling the old stream, tested on a live UDM. So a Cubo 3
  owner who ticked *Transcode these cameras to H.264* after adding the camera, as diagnostics
  advises, kept sending Protect H.265.

  Protect is now pointed at one fixed stream, `cuboai_protect_<camera>`, which re-reads either the
  camera's native stream or its H.264 transcode, whichever the option selects. The address Protect
  keeps never changes, so the option takes effect at the next reconnect in both directions without
  re-adding the camera. The fixed stream is a plain re-read inside the streaming engine: no
  transcode and no extra process. It only exists while UniFi Protect support is on.

  A camera added with v2.6.37 or v2.6.38 is still on its old address and needs to be removed and
  added again once. Download diagnostics now spots this and says so.

## [2.6.38]

### Fixed
- The manifest now declares the `network` integration, which the UniFi Protect support (2.6.37)
  uses to find Home Assistant's LAN address. Without the declaration Home Assistant does not
  guarantee `network` is set up first. It worked on the test system through load order, and
  Home Assistant's own validator (Hassfest) rejected it. A test now checks that every integration
  this code calls is declared.

## [2.6.37]

### Added
- **UniFi Protect: show a CuboAI camera in a UniFi console.** A new option (first-run setup and
  Configure) presents one camera to **UniFi Protect** as a third-party ONVIF camera. Protect can
  find it through its *Discover Third-Party Cameras* setting, or add it by address with *Advanced
  Adoption*, which works across VLANs. Protect then pulls the video from the integration's
  streaming engine, like an NVR does.

  The integration now runs a small ONVIF device of its own, rather than relying on the ONVIF server
  built into the streaming engine. That built-in server was not fit for Protect:
  - it offered every internal stream as a "camera" (including the speaker-only and playback
    streams);
  - it advertised the same fixed resolution for all of them;
  - it had no password;
  - it rejected the settings Protect 7.2 pushes to cameras, which Protect reports as "invalid
    credentials".

  The new server offers exactly one camera with a high- and a low-quality profile, checks the
  username and password (WS-Security), and hands Protect a video-only stream, since Protect cannot
  play AAC. Settings Protect pushes (time, encoding, reboot) are accepted and ignored, so nothing
  Protect sends can change the integration or the camera. Anything Protect asks for that isn't
  answered yet is logged and shown in Download diagnostics.

  Discovery shares UDP port 3702 with Windows network discovery (the Samba add-on's `wsdd`). It
  answers only ONVIF camera probes, matched by namespace, because Windows asks for `wsdp:Device`
  and ONVIF for `tds:Device`: the same name in different namespaces. Windows network browsing is
  unaffected.

  Limits:
  - **One camera per Home Assistant host.** Protect identifies third-party cameras by the host's
    MAC address.
  - **H.264 only.** A Cubo 3 needs its H.264 transcode on, and diagnostics says so.
  - **Video only.**
  - **Recording needs a drive in the console.**
  - **The ONVIF port (8899) is pinned, never moved automatically.** Protect remembers the address
    it adopted.

  Verified end to end on a UDM Pro Max running Protect 7.2.105: adopted by address across VLANs on
  the first attempt, streaming, snapshots working, and reconnecting on its own after a Home
  Assistant restart. Protect used 8 ONVIF operations, all answered, with zero authentication
  failures. An existing NVR kept recording the same camera throughout.

### Fixed
- Download diagnostics now treats any setting whose name contains "password" or "token" as a
  secret. The list was explicit before, so the new UniFi Protect password would have been published
  in the options section of the report. This was caught before release.

## [2.6.36]

### Fixed
- **Diagnostics now recognises a camera that never connects, and says why.** The first real
  diagnostics report ([#107](https://github.com/niruse/cuboai/issues/107)) came from a user whose
  camera never answered the connection handshake at all. The report told them to open the live view
  for 15 seconds and download it again, which is exactly what they had just done, while the actual
  cause sat in their log. The report now reads the two ways the handshake can fail and gives the
  advice that fits each:
  - **Never answered:** the network path. The camera replies from a different UDP port than the one
    it was probed on, so a NAT or stateful firewall between Home Assistant and the camera drops the
    reply. The report lists what to check in order: the camera IP is still current; bridged (not NAT)
    networking for a VM; camera → Home Assistant UDP allowed as *new* traffic across subnets/VLANs
    (the fix for [#98](https://github.com/niruse/cuboai/issues/98)); the same subnet as a test.
  - **Answered but refused:** the camera itself limits how many sessions it grants and how fast, so
    close extra viewers and retry.

  A camera that fails now and then but streams at other times is reported as an intermittent path
  rather than handed the checklist. Attempts are counted once each: go2rtc repeats every failure to
  each waiting viewer, which made one report look like 30 failures when there were 2. The camera IP
  being probed is now shown too, since a stale address gives the same symptom.

## [2.6.35]

### Added
- **Download diagnostics** — **Settings → Devices & Services → CuboAI → ⋮ → Download diagnostics**
  now produces a single report that is already redacted and safe to attach to a GitHub issue.

  Built for issue [#85](https://github.com/niruse/cuboai/issues/85), where a HomeKit "No Response" on
  a Cubo 3 has outlived five releases because the one question that decides it could not be answered
  from the thread: does HomeKit receive the H.264 transcode, or the camera's native HEVC? The facts
  lived in four places — the integration's options, go2rtc's live state, `go2rtc.log`, and HomeKit's
  own per-entity config, which can override the stream the integration hands out. The report brings
  them together per camera: whether the H.264 transcode is on, which stream the camera hands out (and
  the last five it handed out, so a HomeKit session that ended 25 seconds later is still visible), the
  codec go2rtc actually sees, who is connected, which streams RTSP clients dialed, and whether HomeKit
  exposes the camera with an overriding `stream_source`. It then states its conclusions in plain words,
  e.g. that a camera sends HEVC while its H.264 transcode is off.

  Passwords, account e-mails, login tokens, camera UIDs and the baby's name are removed or replaced
  with aliases such as `camera_1` — including in `go2rtc.log` lines and in HomeKit config. The
  redaction is layered, and each layer is tested on its own.

### Fixed
- The README now says where the `go2rtc stream plan for …` line is actually written: the Home
  Assistant log / `cuboai_debug.log`, not `go2rtc.log`.

## [2.6.34]

Both of these came out of issue [#105](https://github.com/niruse/cuboai/issues/105), where a
reporter soaked a failing stream for weeks against a **549 MB** `go2rtc.log` that contained 21
"verbose ON" banners and **zero** health lines. Neither the stream nor the fix was at fault — the
diagnostics were.

### Fixed
- **The stream-health census could die silently and never come back.** With debug logs on, the
  engine writes a `[health t=…]` line every 10 seconds — fps, bitrate, packet loss, and (since
  v2.6.32) any reconnects it has recovered from. That whole loop ran unguarded, so a single
  unexpected value would end the thread for the rest of the producer's life. The log kept the
  "verbose ON" banner as its last word on the subject, which reads exactly like a stream with
  nothing to report. A monitor that can fail invisibly is worse than no monitor at all.

  The census now survives its own failures: a bad tick is reported once with a traceback, then on
  a 1 / 10 / 100 backoff so a permanent fault stays greppable without flooding the log, and the
  loop keeps running. When it recovers it says so. The failure lines carry the word `health`, so
  the same `grep '\[health\]'` used for the census also finds the reason it stopped.

- **`go2rtc.log` could grow without limit.** The 2 MB cap was only ever applied when go2rtc
  started, so a healthy long-running instance appended to the same file indefinitely — which on a
  Home Assistant OS box means a debug setting left on quietly eats the disk. The cap is now
  enforced while go2rtc runs, and the log is rolled into `go2rtc.log.1` as documented.

  It is rolled by copying and truncating rather than renaming: go2rtc holds an open append handle
  on that file for its whole life, so a rename would leave it writing into the backup and reclaim
  nothing — which is how 549 MB happened.

## [2.6.33]

### Fixed
- **A crashed streaming engine stayed down until someone noticed.** The internal go2rtc server was
  started once and its exit code checked once, a second later. After that nothing watched it, so
  if it ever died on its own the integration carried on as if all was well: the config entry still
  reported *loaded*, every camera, sensor and switch kept its last state, and the only symptom was
  the card showing `Cannot connect to host …:1985` the next time somebody opened it.

  This is not hypothetical — it happened here. go2rtc took a segmentation fault inside its own
  fMP4/MSE consumer while a phone that had the card open dropped its connection mid-frame, exited
  at 23:24, and the camera was blank for **12.5 hours** until it was opened the next morning. On a
  baby monitor that is the worst possible failure mode: silent, total, and indistinguishable from
  a quiet night.

  The engine is now supervised. Every 15 seconds the integration checks whether the process is
  still alive and restarts it if not, turning a permanent outage into a gap of roughly twenty
  seconds. The restart is logged as a warning, so a crash that used to be invisible now leaves a
  trace. A binary that dies repeatedly within a minute of starting is treated as crash-looping
  rather than unlucky: after five such attempts the supervisor logs an error, points at
  `go2rtc.log` and stops, instead of hammering the camera with fresh sessions forever. Reloading
  the integration arms it again.

### Added
- **A notification when the streaming engine had to be restarted**, on by default. A crash that is
  silently repaired is still worth knowing about: an engine that restarts once a month is noise,
  but one that restarts every hour is a problem you want to see rather than discover. The notice
  says what happened, that no action is needed, and where to switch it off. The crash-loop case
  gets its own notification instead, which *does* ask for action and points at `go2rtc.log`.

  Turn it off under **Settings → Devices & Services → CuboAI → Configure**, with
  *Notify me when the streaming engine restarts*. Notifications are per config entry, and each kind
  replaces its own previous notice rather than stacking up.

## [2.6.32]

### Fixed
- **The live stream could go dark for good when the camera fell silent mid-session (issue #105).**
  On a Cubo Plus this happens roughly once an hour — sometimes after a burst of packet loss,
  sometimes with no warning at all — and the streaming engine never noticed: it kept waiting on
  an empty queue with its output open and no bytes, so go2rtc never saw the stream end. The
  producer was only replaced once the last viewer gave up (an NVR after ~10–15 s, a cast to a
  Nest Hub as soon as its buffer ran dry), at which point go2rtc reaped it and the next viewer
  started a fresh one from scratch. On an NVR that showed up as a ~15 s gap in the recording
  about 28 times a day; on a cast it was the dead stream reported in #105.

  The engine now detects total silence (no access unit for 4 s **and** no packet from the camera
  for as long — a survivable loss burst, where packets still arrive, is deliberately not treated as
  a stall) and the producer **reconnects in place**: the session is torn down and re-established
  on the same process, the timeline and muxer carry on, and viewers see a short gap of a few
  seconds instead of a dead stream. The muxer covers the other way a stream dies while data still
  flows — a loss burst that keeps damaging keyframes, so nothing decodable goes out for a long
  stretch (seen live: 21 s) — by requesting the same reconnect after 8 s without a clean keyframe,
  since a fresh session starts on one. Continuity counters, stream identity and presentation
  timestamps all continue, so HLS/MSE/fMP4 consumers survive it. And it covers the in-between
  case seen on the same soak — the camera goes nearly silent while a few late resends still
  trickle in, so the engine holds partial frames internally and sends *nothing* out (no picture,
  and nothing for the keyframe check to react to) while the trickle keeps the silence check from
  firing — by reconnecting after 6 s with no picture delivered, whatever the camera is still
  dribbling. A session that never streams is abandoned after 15 s and retried; after three
  consecutive failures the producer exits so go2rtc respawns it as a last resort.

  Everything is visible in `go2rtc.log` with debug logs on: a `[stall]` line saying how long the
  camera was quiet and what it last sent, then `[reconnect] ok #n in Ns`, and the `[health]` line
  gains a `RECOVERED reconn N … stalls N` suffix whenever a recovery has happened. Tunables (env
  on the producer): `CUBOAI_STALL_S` (4, dead-silent), `CUBOAI_OUTPUT_STALL_S` (6, no picture out
  while data still arrives), `CUBOAI_DESYNC_S` (8, picture out but none decodable),
  `CUBOAI_FIRST_AU_S` (15), `CUBOAI_RECONNECT_MAX` (3).

- **Three teardown bugs the DVR engine had already fixed, now fixed in the live engine too.**
  go2rtc stops a producer with SIGTERM, and Python's default action terminates without running
  the `finally`, so the session-close message was never sent and the camera kept that session
  slot until its own timeout — a slow leak of camera slots on every stream stop. The close
  message was also sent on a non-blocking socket and could be silently dropped at teardown.
  And the health line never showed the recovery counters the engine already kept. All three are
  ported.

- **Corrected a misleading comment in `go2rtc.py`**: the `#timeout=20` on transcode legs is
  ffmpeg's RTSP socket *read* timeout (it bounds mid-stream silence too), not just a dial timeout.

### Not changed
The persistent warm-hold requested in #105 was not added — with a silent producer it would have
pinned the *dead* one and served it to the next viewer. Reconnecting the producer itself is the fix.

## [2.6.31]

### Changed
- **Pressing play no longer installs software.** When a YouTube or Spotify item failed to load, the
  integration ran `pip install --upgrade yt-dlp` and told you to restart Home Assistant. It did that
  on *every* failure, so it changed the Home Assistant environment as a side effect of pressing play,
  ran a network install while the request waited — and the advice was almost always wrong: the usual
  causes are a private, removed or region-locked video, none of which an upgrade can fix. Meanwhile
  the message YouTube actually returned was buried behind the upgrade notice.

  Playback now reports the real reason instead. A video that simply cannot be fetched (private,
  removed, age- or region-restricted, or a playlist that no longer exists) is logged as a plain
  warning naming the item and what YouTube said. Anything else is logged as an error, with the hint
  that if it affects *every* video then yt-dlp likely needs updating — something you do by updating
  the integration or Home Assistant, not something the integration will now do behind your back.

  The same applies to the old "yt-dlp is missing, install it" path: yt-dlp is a declared requirement
  that Home Assistant installs, so if it is genuinely absent the integration now says the environment
  is damaged rather than quietly pip-installing into it.

## [2.6.30]

### Fixed
- **YouTube songs and playlists failed to play with "This video is unavailable" — for videos that
  play fine in a browser.** YouTube's web player hands back stream URLs whose signature must be
  deciphered by running YouTube's own JavaScript, which yt-dlp can only do when a JS runtime (deno)
  is installed — and Home Assistant images ship none. For a growing share of videos the web client
  is refused outright, and the error message points at the video rather than the real cause. A
  playlist hit the same wall on its first track, so the whole list failed too. Playback now asks
  YouTube as the Android client, which returns pre-signed URLs and needs no JavaScript, falling back
  to the previous behaviour for anything it cannot serve. No setting to change.

## [2.6.29]

### Fixed
- **Regression in 2.6.28: a self-healed RTSP port could hop again on an entry reload.** 2.6.28 began
  recording each entry's resolved ports inside that entry's own `hass.data` store — which unloading
  the entry deletes. On a reload the integration therefore no longer remembered which port it had
  been using, and skipped waiting for its own previous port to be released, so the port could move
  (e.g. 8556 → 8557) and strand WebRTC/HomeKit consumers pointing at the old one. The record now
  lives where a reload cannot clear it. Installs with a **pinned** `rtsp_port` were never affected —
  they have a separate wait — which is why this did not show up in the 2.6.28 release testing.

### Added
- **The same CuboAI account can no longer be added twice.** The config entry now carries a unique id
  derived from the account itself (the identifier in the login token, not the e-mail address), so a
  duplicate setup is refused with "This CuboAI account is already configured." Existing installations
  get this id filled in automatically on the next start, with no reconfiguration. Adding a *different*
  account as a second entry is still allowed.

### Known limitation
Two *different* accounts are still not fully supported: the login tokens are cached in a single
shared file, so a second account would overwrite the first one's tokens. Per-account token storage is
a separate change.

## [2.6.28]

Multi-camera and multi-account hardening. Nothing here changes single-camera behaviour, and no
setting was added or altered.

### Fixed
- **The per-camera poll now runs the cameras concurrently instead of one after another.** Each camera
  blocks up to 20s on its local TUTK read (40s with history sensors enabled), so with three cameras a
  poll could take 60–120s against the default 60s update interval — refreshes ran late and every
  entity went stale. A failing camera no longer aborts the whole poll either: it carries its last
  good values forward while the healthy cameras update normally, and only a total failure marks the
  integration unavailable. Local reads are bounded to 4 at a time so a large install cannot burst
  every camera's discovery onto the LAN at once.
- **Two cameras discovering their LAN IP in the same poll could lose one of them.** Each camera wrote
  its own read-modify-write of the entry options, so simultaneous discoveries overwrote each other.
  All discoveries from one poll are now merged into a single options update.
- **A second CuboAI account (a second config entry) collided with the first.** Each entry runs its
  own go2rtc, but the resolved ports were published to a shared key, so whichever entry started last
  won and the other entry's camera, snapshots and NVR URLs pointed at the wrong go2rtc. Ports are now
  published and read per config entry.
- **Two config entries could terminate each other's go2rtc on every restart.** The orphan reclaim
  identifies a stale instance by "answers the API with `cuboai_*` streams" and terminates by binary
  path — an exact description of a healthy sibling entry. A running entry's go2rtc is now never
  treated as an orphan, and the port reclaim skips it, so a second account self-heals onto its own
  ports instead of fighting for them.

Multi-account and 3-camera behaviour is covered by unit tests; it was not reproduced on hardware
(the development camera is a single-camera, single-account install).

## [2.6.27]

### Fixed
- **A pinned `rtsp_port` could still hop after a restart if one of our own go2rtc processes was left
  holding it.** v2.6.24 waits for the configured port to free, but the orphan *reclaim* before that
  wait was keyed on the API port (1985) — so an orphaned instance holding only the RTSP port (its
  API port already free) was never killed, and the port hopped to the next one and stayed, silently
  breaking an NVR that stores the port. Startup now, when a pinned port is busy, terminates our own
  go2rtc processes by binary path (never a foreign holder) before waiting, so the pinned port is
  reclaimed instead of abandoned. Keeps `nvr_rtsp_url` stable across restarts.

## [2.6.26]

Correctness and engine-parity fixes contributed by **@Fredde87** — thank you.
Each fix ships with a test.

### Fixed
- **Lullaby volume in Home Assistant never matched the camera.** `CuboAIClient.get_lullaby_schedule()`
  did not exist, yet the coordinator called it every poll — the `AttributeError` was swallowed and a
  hardcoded `lullaby_volume = 50` fallback made the result look real. The wrapper now exists (the
  builder, RESP constant and parser were already there) and the poll reports the camera's actual
  volume and sleep timer.
- **Starting a lullaby reset the camera volume to 50, and changing the volume cancelled a running
  sleep timer.** `SET_LULLABY_VOL_DURATION` is one coupled struct carrying both fields; call sites
  passed one and defaulted the other. They now go through the read-modify-write helper
  (`build_set_lullaby_schedule`) so each write preserves the field it isn't changing.
- **Night Light Brightness reported a constant.** Nothing polled `GET_LIGHT_STYLE`, so the number
  entity returned a hardcoded 100 and the light reported no brightness despite advertising
  `ColorMode.BRIGHTNESS`. The poll now reads the camera's real brightness.
- **Connection Mode flapped to `unknown` roughly one poll in three.** The embedded-JSON extractor used
  a greedy match that ran past the real object into the response's trailing binary counters; it is now
  brace-counted and string-aware, and a blank session-stats response no longer erases the last-good
  mode.
- **State-key drift** between what several entities read and what the poll wrote (reconciled), and
  **every session is now pinned to the pure-Python backend** instead of half-discovering an optional
  native library.
- **TUTK live-stream engine brought to parity with the DVR-playback copy**, including the
  TransCodePartial tail `Swap` (which mis-encoded any frame whose length mod 16 was 2, 4 or 8), the
  cumulative data-ACK and talkback-resend handling across the u16 counter wrap, the reassembly-window
  anchor so a mid-session read isn't dead, and a randomised AV-MID fallback.

## [2.6.25]

### Fixed
- **HomeKit "No Response" on Cubo 3 (SW05) even after the v2.6.18 producer fix — the H.264
  stream was above HomeKit's resolution limit (issue #85).** The Cubo 3's HEVC sensor is
  2560×1440, so the `cuboai_h264_` compatibility transcode emitted 1440p / H.264 High level ~5.0.
  HomeKit cameras top out at 1920×1080 / level 4.0, so the iOS client set up a full SRTP session
  and then **silently refused the out-of-spec video** — a valid session with a black screen. The
  `cuboai_h264_` stream is now capped at 1080p / High / level 4.0. It only downscales a source
  *above* 1080p, so native-1080p cameras (Cubo 2 / CB02) are unaffected. This is the compatibility
  stream by design; to record a 1440p camera at full resolution, point the NVR at the native
  combined stream instead. (The RTSP `SETUP → 461 Unsupported Transport` some logs show is
  unrelated and harmless — go2rtc's RTSP is TCP-only, so ffmpeg's default UDP attempt is refused
  and it retries over TCP.)

## [2.6.24]

### Fixed
- **A pinned `rtsp_port` no longer hops to a different port on restart.** If you set a specific
  RTSP port (the NVR case — the recorder stores the port, so a hop silently breaks recording), the
  integration could self-heal *off* that port to the next one when its own dying instance from the
  previous run briefly still held it during restart — and never return, so the port drifted
  (e.g. 8557 → 8558) and stranded the recorder. On startup it now reclaims its own previous
  instance and waits (up to 30s) for the *configured* port to release before binding, so a pinned
  port is bound every time. The default port (8555, owned by Home Assistant's own go2rtc) still
  self-heals immediately as before; a pinned port only ever falls back on a genuine *foreign*
  conflict, and now logs a clear error when it does. This keeps `nvr_rtsp_url` (and the
  `cuboai_stamped_` timestamp URL) stable so a recorder needs its URL copied only once.

## [2.6.23]

### Added
- **RTSP timestamp burn-in for NVR recordings (opt-in, per camera).** A new **RTSP timestamp**
  option (Options → the same per-camera checklist as the H.264 toggle) draws the current time
  into the RTSP video image, so an NVR's recordings show when each frame was captured. When on,
  `nvr_rtsp_url` points at a dedicated `cuboai_stamped_<device id>` stream (re-copy the URL into
  your recorder). It's opt-in because it transcodes the NVR stream (extra CPU while the recorder
  is connected); the live card and HomeKit keep the un-stamped passthrough stream, and the card's
  own `show_timestamp` badge covers the live view. Not applied to recorded-playback scrubbing
  (that replays past footage, where a "now" clock would be wrong). Ships a bundled font so it does
  not depend on any system font being present.

## [2.6.22]

### Changed
- **The on-video timestamp badge now stays visible during DVR playback**, showing the footage
  moment being played instead of vanishing when you reverse into a recording (`show_timestamp`).
  It reads the same footage time the scrub bar shows; the stall/red treatment remains a live-only
  "is the picture frozen" signal.

## [2.6.21]

### Fixed
- **DVR timeline: the timecode now follows the playhead when you reverse.** Dragging the scrub
  bar backward while a recording was playing left the big time label stuck on the *playing*
  position — only the small date box tracked the drag — so a reverse looked like "the time isn't
  changing." The label now previews the moment under the playhead throughout the drag (and the
  1-second playback clock stands down so it can't reclaim it), then loads that moment on release.
  Verified live: dragging back reads the target time continuously and never blanks.
- **DVR timeline: a second seek could show the wrong (offset) time.** The running clock measured
  played-seconds from the video element, which is reused across seeks, so a re-seek added the
  previous moment's elapsed time to the new target. It now re-baselines per seek (robust whether
  the player resets its clock or not), clears the previous clock immediately on a new seek, and
  waits for the recording entity's `playing_from` to match the newly requested time before
  switching — instead of swapping on the stale previous value.
- **Card: unchecking the timestamp badge in the editor now takes effect immediately** (the badge's
  1-second updater re-checks the option each tick instead of running until reload).

## [2.6.20]

### Fixed
- **The card no longer shows "?? BPM" / "??°C" over the video when the sensor doesn't exist
  (issue #100).** The sleep mat and smart thermometer are optional accessories, but the video
  badges rendered unconditionally — a camera without them wore permanent "??" placeholders. A
  badge whose sensor is missing/`unavailable`/`unknown` now hides itself; it reappears the
  moment real data arrives. No configuration needed.

### Added
- **Card section toggles (issue #100)**, in the card editor and as YAML keys, all default ON so
  existing setups are untouched: `show_env_overlay` (temperature/humidity badge),
  `show_mat_overlay` (BPM badge), `show_music` (the whole lullabies/music area below the video).
- **Opt-in timestamp badge (issue #99)**: `show_timestamp: true` puts a clock on the video that
  is driven by **frame progress**, not wall time — while frames flow it shows the current time;
  when the stream stalls for more than 4 seconds it freezes at the last-frame moment and turns
  red. A plain clock keeps ticking over a frozen picture, which is exactly the failure this
  exists to expose. Client-side only: no server transcode, no extra CPU on the stream path.

## [2.6.19]

### Changed
- **The handshake failure message now says which leg failed (issue #98).** "No 0x2041" was
  raised both when the discovery probe got no answer at all and when the camera answered but
  refused the grant — opposite causes (the network path vs camera-side rate-limiting) behind
  one message. A cross-VLAN report made the gap concrete, and a live A/B established the
  facts: the transport has **no same-subnet requirement** (a routed client on a different
  /24 was granted a session in 0.1s; discovery is unicast to the configured IP, no broadcast,
  no MAC/TTL gate) — but the camera **replies from ephemeral UDP ports**, so any stateful
  firewall between HA and the camera (one-way inter-VLAN rules, the Proxmox VM firewall
  under HAOS-on-Proxmox) silently drops the replies as unrelated traffic. The
  "discovery never answered" message now spells that out; "answered but no grant" keeps
  pointing at the camera's rate-limit.

## [2.6.18]

### Fixed
- **HomeKit "No Response" persisted after the round-4 fix — pre-warm warmth evaporated instantly, and the pre-warm itself blocked past HomeKit's budget (issue #85, round 5).** Two defects, both proven live:
  1. go2rtc reaps a producer the *instant* its last consumer detaches — measured on a real box: the transcode producer is already gone at t+0s after `frame.jpeg` returns. So the round-4 pre-warm guaranteed nothing for the consumer that dialed next (the reporter's log showed `producer(None …)` six milliseconds after "pre-warm ready").
  2. `stream_source()` *awaited* two sequential pre-warms — ~15s on a cold engine — while HomeKit's session setup waits on it with a ~10s budget. The Home app abandoned the session before the URL was even returned, which is why the reporter's +20s diagnostic showed no producer *and no consumer*: nothing ever dialed.
  Round 5 inverts the model: `stream_source()` returns immediately, and a background **warm-and-hold** task warms the chain (combined first, then the handed-out stream — order unchanged) and then **stays attached as a real consumer** (`/api/stream.mp4`) for 60 seconds, extended by each new stream request. The producers are therefore alive when the real consumer dials, and stay alive across HomeKit's retry. Verified cold-start on a live box: stream request answered in 0.00s, hold attached at t+3s, released cleanly at t+60s, HLS segments flowing.

## [2.6.17]

### Fixed
- **"No cameras found for account" on accounts with no baby profile (issue #94).** The
  `/user/cameras` response has two arrays: `data` (the devices, with the TUTK credentials)
  and `profiles` (the baby profiles). The parser built the camera list by iterating
  `profiles` and only joined `data` in — so an account whose baby profile was never
  created (observed on a new CuboAi 3 / SW05: `profiles` comes back empty while `data`
  carries the camera) produced zero cameras, and setup failed right after a fully
  successful login. Diagnosed from the reporter's Proxyman capture of the iOS app, which
  showed the camera present in `data` — thanks @Vstappers69.
  The parser is now inverted: `data` is the authoritative device list and `profiles` only
  enriches it (baby name, IP hints). Accounts with profiles are unaffected — the baby name
  still comes from the profile, the newest profile per device still wins (issue #84), and a
  profile without a matching device entry is still emitted, exactly as before. A camera
  with no profile gets the existing "Unknown" default name.

## [2.6.16]

### Fixed
- **HomeKit "No Response" on a fresh h264 stream request (issue #85, round 4).** A fresh
  DESCRIBE on `cuboai_h264_<id>` could hit go2rtc's 5-second ffmpeg dial window while the
  transcode chain was still cold-starting (dial the combined stream, wait for a decodable
  IDR, spin up libx264) and get a 404. Two guards, either alone closes it:
  `stream_source()` now pre-warms the stream it actually returns (combined first, then the
  handed-out stream — order matters), and every nested ffmpeg leg carries `#timeout=20` so
  a failed pre-warm degrades to a slow dial instead of an instant 404.

## [2.6.15]

### Fixed
- **A go2rtc API-port self-heal broke the custom card — and only the card.** When port 1985 is briefly held at startup (typically by our own instance from the previous run), go2rtc moves to 1986. Everything in this integration follows automatically, because it reads the effective port — but AlexxIT's **WebRTC Camera integration stores the go2rtc URL as a fixed string in its config entry**, so it kept dialling the old port and the card showed `Cannot connect to host <ip>:1985`. Snapshots, HLS, HomeKit and the NVR all kept working (they use the RTSP port), which makes this look like a card bug rather than a port hop.
  Port resolution now updates that integration's stored URL to the effective port and reloads it. Only a URL whose port is inside the range this manager hands out is touched — a URL pointing at somebody else's go2rtc is left alone.

## [2.6.14]

### Fixed
- **The RTSP port could hop on restart and strand an external recorder permanently.** 2.6.5 added a wait for the *API* port to be released before probing, because a dying go2rtc holds its ports for several seconds — but the same guard was never applied to the **RTSP** port. So on a restart the old instance was often still holding it, the probe found it busy, and go2rtc self-healed to the next port. Home Assistant follows that automatically (the sensors and the card read the effective port), so nothing inside HA breaks and the hop goes unnoticed — but an **NVR stores the port in its channel config**, so it silently reports the host unreachable, forever. Observed live: a restart moved RTSP 8557 → 8558 and stayed there, and the recorder's channel died with `netUnreachable` while every HA consumer carried on happily.
  Startup now waits (up to 15 s) for the port **our own previous instance** was using before probing. Deliberately only that port: waiting on the desired port unconditionally would burn the timeout on every start for the common case where 8555 belongs to Home Assistant's built-in go2rtc and is never coming free.

## [2.6.13]

Documentation release — no code changes. Cut so the corrected NVR guidance ships with a version number and HACS installs it.

### Changed
- **Full RTSP / NVR section in the README**: enabling the export, copying `nvr_rtsp_url` from the WebRTC Stream sensor as the source of truth, the `?video` variant for recorders that reject the two-way-audio track, which of the three streams belongs in a recorder, a symptom→cause table, and the fact that recording shares the single camera session rather than opening a second one.
- **Verified Hikvision / HiLook settings**, proven end to end on an NVR-216MH-C/16P (firmware V3.4.97): custom protocol RTSP / RTP over RTSP, the RTSP port read from the sensor, and the **full** stream path including its `cuboai_` prefix on both main and sub stream. Also records that these recorders take separate address/port/path *fields* rather than a URL, and emit an RTSP URL with no port in it — both normal, and both easy to misread as faults.
- **Ports are documented as resolved values, not constants.** `rtsp_port` starts at 8555 and self-heals (8557 is the common outcome, not a rule); the API port hops from 1985. Examples use `<HA-IP>:<rtsp-port>` placeholders and point at `nvr_rtsp_url` / `go2rtc_server` for the live values — a hardcoded port is what silently breaks a recorder the day go2rtc moves.

### Fixed
- **Retracted a wrong troubleshooting claim.** 2.6.12's README stated Hikvision/HiLook NVRs were incompatible with the embedded go2rtc, citing a measured 33-second session drop. That measurement was test traffic from a laptop, not the NVR. The actual cause of the reported failure was a stream path missing its `cuboai_` prefix — and because **go2rtc logs nothing for a request naming an unknown stream** (no 404, no client address), the recorder was invisible server-side and looked like it had never connected. Fixing the path brought the channel online immediately with no drops. The `GET_PARAMETER` keepalive gap in go2rtc is real (probed live; upstream issue #289) but did not affect that NVR, so it is now documented as something to check *after* the path, with the diagnostic that actually matters: confirm `remote_addr` in `/api/streams` before attributing traffic to a device.

## [2.6.12]

### Changed
- **Self-review follow-ups to the #85 fix.** The stream-source log is now debug-gated (one INFO per stream request was noise for anyone not debugging), the `[stream diag]` failure line names the same stream its success line does, and the pre-warm's deliberate use of the *source* stream — the single most dangerous line in that path to "tidy up", since pointing it at the H.264 stream reintroduces the reverted `bb4bf13` cold-start deadlock — is now commented and pinned by a mutation-tested guard.

## [2.6.11]

### Fixed
- **HomeKit still got HEVC after v2.6.10, and the sensor said why (issue #85, part 3).** v2.6.10 published the H.264-only stream and pointed `stream_source()` at it — but every OTHER consumer of the stream name kept the hardcoded `cuboai_combined_<id>`: the WebRTC Stream sensor's state, its `stream_id` / `rtsp_url` / `web_player_url`, the **NVR copy-paste URLs**, and the `[stream diag]` logging that was supposed to prove which stream HomeKit received. The reporter read that sensor to check the fix and was told the old name — while an NVR pointed at those URLs would record HEVC despite the toggle.
  There is now ONE rule in one place (`const.live_stream_name`), and every consumer uses it. `stream_source()` also logs the name it hands out, so "which stream did HomeKit actually get" is answerable from the log instead of inferred.

### Changed
- The test harness loads the REAL `const` module instead of a hand-written stub that listed only `DOMAIN` — the stub silently broke every entity test the moment `const` grew a function.

## [2.6.10]

### Fixed
- **HomeKit still said "No Response" on an H.265 camera even with the H.264 toggle on (issue #85, part 2).** v2.6.0 correctly gave every consumer ONE stream — but that stream also carries the camera's *native* video, and a plain RTSP consumer (HA's stream worker, which HomeKit rides) takes what is offered first: the HEVC. The reporter's diagnostics show it exactly — `producer(ffmpeg h264) tracks=[] recv=None` sitting idle while `consumer(rtsp) tracks=[hevc:264pkts]`. The transcode was spawned, applied and never consumed.
  A consumer that *must* have H.264 now gets a stream whose only video is H.264: with the toggle on, the camera declares `cuboai_h264_<id>` and `stream_source()` points HomeKit/HLS at it. It declares **no exec** — its single source is a cross-stream reference that reuses the combined stream's producer, so the one-engine invariant that #85 was originally about still holds (verified live: the new stream serves `h264 + aac` to its consumer while exactly one camera engine runs across all streams). The cold-start race that sank the reverted `bb4bf13` cannot happen here either, because `stream_source()` pre-warms the combined stream and only returns a URL once a frame has arrived.

## [2.6.9]

### Changed
- **The scrub bar spans 18 hours by default**, correcting 2.6.8's 6 h (that release misread a 24-hour-clock report and set the span to a quarter of the real window). Measured on the live camera: at 05:37 the oldest playable footage was 11:36 the previous day — 18 hours, matching the sliding ~18-20 h window measured under heavy recording. `timeline_hours` adjusts it, and the learned clamp narrows it when a seek proves where the footage ends.

## [2.6.8]

### Changed
- **The scrub bar spans 6 hours by default.** Measured again on a live camera: at 05:37 the oldest playable footage was 23:36 — six hours. Retention keeps shrinking as the camera records more, so the bar now defaults to the window that is actually there; `timeline_hours` raises it for cards that hold more, and the learned clamp narrows it further when a seek proves where the footage ends.

## [2.6.7]

### Changed
- **The scrub bar spans 8 hours by default** (2.6.6 took it from 24 to 12; this goes further). A night is about eight hours, so the bar now covers the period people actually scrub through, at a resolution where a phone-width drag lands on the minute you meant instead of a ten-minute guess. `timeline_hours` raises it for cards that hold more, and the learned clamp still narrows it when a seek proves where the footage ends.
- The card-span test now guards a measured BAND (6-48 h) rather than one number — the camera's real retention was measured at ~48 h under light recording and a sliding ~18-20 h under heavy recording, so no single value can be correct.

## [2.6.6]

### Changed
- **The scrub bar spans 12 hours by default** (was 24). A day-wide bar is mostly dead space on a camera whose SD card holds a sliding ~18-20 h, and on a phone it made every scrub a coarse guess. `timeline_hours` still raises it, and the learned clamp still narrows it further once a seek proves where the footage ends.
- **The card paints its version faintly on the ruler** (bottom-right). Which build a client is actually running was the question behind hours of cache forensics; now a screenshot answers it.

## [2.6.5]

### Changed
- **The scrub bar now clamps itself to the window that actually plays** — the same window the official app's bar shows. Live measurement showed the camera's playable window *slides* (~18-20 h under heavy recording, oldest hours pruned in bursts), so no fixed span can be right. Once a seek comes back "Nothing recorded", the bar's left edge moves to the oldest playable moment it has learned and keeps tracking it per camera; `timeline_hours` (default 24) is the upper bound. A successful seek older than the mark (privacy-mode gap, not deletion) resets the clamp.

## [2.6.4]

### Fixed
- **Scrubbing while playback was running showed the OLD moment's footage under the NEW label** — the root of every "the time bar is wrong" report. go2rtc reuses a running producer for new consumers, so a new seek only rewrote the request file; the running engine never re-read it, and the viewer got the previous session's footage labeled with the new time (observed live: footage of "now" labeled with a two-day-old timestamp). The playback producer now watches its request file and exits the moment the target changes — go2rtc respawns it on demand and the fresh process seeks the fresh target (verified live: old producer exits and the new moment plays within ~2 s).

### Changed
- **The scrub bar tells the truth about retention.** Empirically (probes held still across a full day): the camera stores whole per-day recording files and deletes the oldest day when the SD card fills — with baby-presence detection recording heavily, everything before local midnight can already be gone. The bar's default span is now **24 hours** (`timeline_hours` raises it for cards that demonstrably hold more), and the bar **learns its dead zone**: a seek that comes back "Nothing recorded" dims the region before that moment in red, per camera, and a later successful seek older than the mark clears it (privacy-mode gaps are not deletion). The README documents the day-file retention model.

## [2.6.3]

### Fixed — DVR playback actually plays now (the whole chain)
- **The card showed "Playing" but the picture stayed live.** Swapping the player's config never re-dialed it: the player's `onconnect()` refuses while a connection is active, and the swap had only ever worked by accident through the visibility observers tearing streams down — observers that 2.4.10's `background: true` (audio keeps playing minimized) rightly disabled. The card now drives the player's own reload cycle when switching between live and recording, polling until the old connection has really closed (a fixed 150 ms delay left remote/4G viewers with a dead player frozen on the last live frame).
- **The swapped stream never started playing.** The video element's autoplay moment is consumed by the live view, and the card's unmute logic deliberately skips `play()` when the user muted (or on Apple) — so MSE buffers filled while the picture stood still. The card now kicks `play()` when the new source has data, muted-first (an unmuted programmatic start is rejected on iOS and can blank the picture), then lifts the mute where the platform allows; otherwise the speaker tap brings sound, same as live.
- **DVR video was black or a single stale frame on iPhone while audio ran fine.** Two independent causes, both fixed:
  - The DVR stream offered AAC-only audio, so WebRTC negotiation failed and viewers fell back to MSE — which iOS renders black for this stream. The DVR stream now carries the same self-referencing ffmpeg leg as the live stream (`#audio=opus#audio=aac`), so playback rides the identical WebRTC path the live view already uses everywhere.
  - The playback engine never emitted a single flagged keyframe (`kf 0/0` in its own health log): DVR replay does not set the FRAMEINFO keyframe bit, and the NAL fallback tested HEVC types only — never H.264. After a seek it began muxing mid-GOP with no parameter sets, so go2rtc's WebRTC offer carried no `sprop-parameter-sets` and Safari could not initialize its decoder (Chrome concealed it). The engine now recognizes H.264 IDR/SPS/PPS, starts output at a keyframe (mirroring the live engine's clean-GOP gate), flags real IDRs into the TS random-access indicator — the DVR stream now declares `H264 Main/4.1` identically to live — and re-arms the gate after mid-stream holes so a lost frame causes a ~1-3 s still instead of freezing the video for good.
- **Playback stopped with an error after ~15 minutes.** The service plays at most 900 s per request; when a chunk ended, the producer exit looked identical to an empty moment. The card now **continues automatically from where the chunk stopped** — playback rolls chunk after chunk until you press LIVE.
- **Scrubbing to a moment the SD card doesn't hold showed a raw error overlay and retried forever.** The camera rotates per-day recordings (heavy recording can shrink retention to roughly the current camera-local day), so empty moments are a fact of life; the card now says *"Nothing recorded at that moment — try another time"* and returns to live. Seek accuracy itself is verified frame-for-frame against the official app — there was no timezone bug.
- **Older alert thumbnails were broken.** Every poll re-downloaded the full alert list's images and then pruned back to `max_saved_photos` — with a photo cap below `alerts_count`, older alerts always pointed at a just-deleted file (and the loop cost ~one cloud download per alert per minute). Images are immutable and are now downloaded once; the README documents keeping the photo cap at or above the alert count.
- **go2rtc could hop off its API port on reload/restart and strand the WebRTC frontend.** Hardened three ways: the desired port is a single constant (no scattered literals), the orphan sweep also clears our own instance dying silently on the port (matched by exact binary path, so foreign processes stay untouched) and any orphan left on the previous self-healed port, and the port-release grace is 15 s (a phone streaming through a reload holds the socket well past the old 5 s).

### Added
- **Running playback timecode**: during playback the label ticks with the actual footage moment and the playhead walks the bar, official-app style.
- **Alert lanes on every report tab** (previously Nighttime only), and the retention knobs to keep last night's markers visible the next day are documented.

### Changed
- **The `Caregiver?` timeline lane is removed from the example dashboard** — a real, known 2 a.m. caregiver visit produced zero of the wellbeing states the lane matched, settling that experiment; visits are clearly visible as strong motion, and the **Moving lane now matches `strong (2)` / `strong (3)`** as well as `moving` (it previously missed most real activity).

## [2.6.2]

### Fixed
- **History sensors blinked unavailable for ~1 minute every few minutes — the last of the timeline dead-air.** Caught live with new instrumentation: when the growing hour's DVR pull transiently fails, the library falls back to the tail of a *completed* hour — a "successful" pull of a record that can be far older than the one already cached (at :20 past the hour it is 20 minutes old, past the 15-minute freshness cutoff), so the entities honestly expired it for one cycle and even the cache got overwritten with the older record. Now the **newest record wins**, both for what is served and what is cached; a fallback pull older than the cached reading re-serves the cached one (marked stale). Gaps now only occur when there is genuinely no fresh data for over 15 minutes.
- **History-path failures are no longer silent**: the history pull and carry-forward error paths now log through the integration logger (visible without the debug option) — being invisible is how both this and the 2.6.1 bug went unnoticed.

## [2.6.1]

### Fixed
- **History sensors no longer flap unavailable on every failed DVR pull (~50% dead air on the dashboard timelines).** The library always had graceful degradation — a failed pull is supposed to re-serve the last-good record with a grown age and `stale: true` — but its cache lived on the TUTK session object, and every poll builds a fresh session, so the cache was always empty and one failed pull meant a full unavailable gap on all five history sensors. The coordinator now keeps a per-camera cache alive across polls and hands it to the pull; and on cycles where the camera connection itself failed, it rebuilds the payload from the last pulled record **re-aged to now** (also fixing a subtle opposite bug where a partially failed poll merged the old payload with a *frozen* age that would never expire). The 15-minute freshness gate is unchanged: transient failures are bridged, but carried data still expires honestly — a stale "baby present" can never masquerade as live.

### Changed
- **Example dashboard:** documented in `dashboards/README.md` that the In crib / Sleeps tiles and the sleep lane stay at 0 until the camera's baby-presence / sleep-safety detection is turned on, and that the `Caregiver?` lane at 0% is the expected exploratory baseline (it matches the rare wellbeing state, not the always-on `flagged active` one).

## [2.6.0]

### Fixed
- **A camera is opened once now, however many things are watching (issue #85).**
  Each camera declared two go2rtc streams and each spawned its own copy of the
  video engine, so a dashboard viewer and a HomeKit viewer were two concurrent
  TUTK sessions against one camera. A Cubo Plus (CB02) tolerates that; a Cubo 3
  (SW05) does not — the second session serves no tracks, so HomeKit gets no
  decodable video and reports "No Response". There is one live-view stream now
  and every consumer names it.
- **A snapshot can no longer kill the stream everything else is using.** Now
  that consumers share one producer, asking go2rtc for a still would start the
  engine and then abandon it 5 seconds into a ~10 second start. Stills are
  skipped while the producer is cold and fall back to the most recent alert
  image, which is what they did before whenever the stream was unavailable.

### Changed — BREAKING for anyone using the RTSP URL directly
- The live-view stream is now named `cuboai_combined_<device_id>`; the old
  `cuboai_<device_id>` no longer exists. **If you pasted an RTSP URL into an
  NVR — Frigate, Synology, HiLook — re-copy it** from the `nvr_rtsp_url`
  attribute of the *WebRTC Stream* sensor, or recording stops silently with a
  404. No alias is offered on purpose: a second name for the same camera is
  precisely the bug above.
- HomeKit, HLS, the custom card, snapshots and the DVR resolve the stream
  themselves and need no change.
- The default `nvr_rtsp_url` now includes the two-way-audio track. Recorders
  that dislike a sendonly PCMA media should use `nvr_rtsp_url_video_only`.

## [2.5.0]

### Added
- **Play back the camera's own recordings, in the card you already have.** The
  camera records to its own storage; this reads it back with no cloud
  subscription. A scrub bar under the picture covers the retention window
  (about two days — measured, not taken from the docs: 48h back returns
  footage, 56h does not), with a date/time field for an exact moment and
  -1m/-10s/+10s/+1m buttons for seconds, because iOS renders `datetime-local`
  as a wheel with no seconds whatever `step` says. Releasing the playhead
  swaps the picture in place and a LIVE button brings it back — no second card
  on the dashboard. Also available as the `cuboai.play_recording` service,
  which takes "10m"/"2h"/"3d" or an absolute time.
- **A timeline card** (`custom:cuboai-timeline-card`): one row per sensor on a
  single shared axis with hour gridlines, which `history-graph` cannot do — it
  gives every entity its own strip and its own axis, so you cannot see that a
  noise spike and the baby leaving the crib were the same moment. Takes a clock
  window (`from`/`to`, spanning midnight), a multi-day span, or the last N
  hours. Tap a bar for its times, tap a row's icon for the sensor.
- **A five-tab example dashboard** — Live, Nighttime, Daytime, Summary, Alerts —
  with a `history_stats` package computing time in crib, time out of it, number
  of sleeps and camera-blind time for each window. The three report tabs
  deliberately measure the same things and differ only in the period covered.
  CuboAI keeps its own Total Sleep, Wake-ups and routine chart behind its paid
  tier, so these are computed locally from the DVR history instead.
- **DVR history sensors** — baby present, motion, noise and privacy from the
  camera's on-board log, each carrying its own age so a stale reading is
  withheld rather than shown as current.

### Fixed
- **The DVR history sensors reported `unknown` instead of their value.** A
  reading the library has no phrase for was suppressed; `baby_present` reads 0
  whenever a room is empty, and 0 is absent from a map covering only 1 "in crib"
  and 2 "not in crib", so the entity sat at `unknown` for a day at a time. That
  is indistinguishable from a broken sensor, cannot be charted and cannot mark
  up a timeline. The number is reported now; a phrase still wins where one
  exists, and a stale reading is still withheld.

### Notes
- The example dashboard ships with placeholder entity ids. Replace them with
  your own or nothing will render — see the README.
- Playback needs the camera's own storage; retention varies with the card and
  how much motion there was.

## [2.4.11]

### Fixed
- **Custom card showed "connection reset by peer" while the generic WebRTC card worked (issue #89)**: the card located its camera by pattern-matching the entity id — it had to start with `camera.cuboai_`, end with `_local_camera`, and contain a "baby name" token sliced out of the speaker's entity id. None of that is guaranteed. The camera entity is named "<baby> Local Camera", so its id is whatever Home Assistant composes from the device and entity names, which differs between installs, HA versions and any rename; HA's `_2` duplicate suffix breaks it outright; and the baby-name token need not appear in the camera id at all. Whenever the match failed, the card silently fell back to a hardcoded `rtsp://127.0.0.1:8555/...` URL — and on Home Assistant OS that port belongs to HA's *own* built-in go2rtc WebRTC listener, which accepts the connection then immediately tears it down. That is the reported error, and it is why the generic card (pointed straight at the entity) kept working. The card now finds its camera by the `device_id` attribute the entity publishes, which is immune to all of the above, and streams through the entity — so the port go2rtc actually bound is always the port used, along with the NVR credentials and stream pre-warm that the hand-built URL silently skipped. With no camera entity at all, the card now says so instead of connecting to a port that will reset.
- **"Transcode this camera to H.264" was permanently greyed out**: the card editor located the camera with the same impossible entity-id filter, so the checkbox was disabled for everyone, silently defeating the H.265/HomeKit fix from 2.4.5.
- **Auto-detect branch of the card was dead code**: it looked for `media_player.cuboai_speaker_<id>`, but the speaker entity is `media_player.<baby>_speaker`, so the device id was always empty and the branch never ran.

### Changed
- **The RTSP port setting finally has a label**: the field appeared in both setup and options with no translation, so Home Assistant rendered the raw key `rtsp_port`. It now has a name and an explanation that the port self-heals and that `8557` is the expected default because Home Assistant's built-in go2rtc normally holds 8555.

## [2.4.10]

### Fixed
- **Sound stopped a few seconds after minimizing the window**: the embedded WebRTC player intentionally disconnects the stream ~5s after the page is hidden (minimized window, background tab, app switch) to save resources — wrong for a baby monitor, and it also cut the stream feeding the Picture-in-Picture mini-window. The card now runs the player with `background: true`, keeping video and audio alive while hidden.

### Added
- **H.265/HomeKit stream diagnostics under "Enable debug logs" (issue #85)**: three new signals to pinpoint why a transcoded stream won't play. (1) On startup, a `go2rtc stream plan` line per camera showing whether the H.264 transcode is actually applied (`video=h264` vs `video=copy`) and the raw `h264_cameras` option. (2) go2rtc's `ffmpeg` module now logs at debug, capturing the full ffmpeg command line of the transcode producer in `go2rtc.log`. (3) When HA/HomeKit requests the stream, a `[stream diag]` line (and a second one 20s later) dumps go2rtc's live view: each producer/consumer's codec per track (`hevc` vs `h264`), packet counts, and byte counters — showing at a glance whether the transcode ran, delivered data, and whether the consumer received any. Credentials are redacted from the logged output.

## [2.4.9]

### Fixed
- **No sound in the camera card (audio regression)**: the card listened over MSE on non-Apple browsers, but the streams offered Opus-only audio — and MSE cannot decode Opus, so the card was silent everywhere even when unmuted. Two-part fix: (1) every stream now offers **both** Opus and AAC audio (`#audio=opus#audio=aac`), and (2) the card listens over **WebRTC** (which negotiates Opus) with MSE as fallback. HLS/HomeKit consumers keep working via the AAC track.
- **"Unmuting failed and the element was paused" console warning**: the card attempted to unmute before the user had interacted with the page, which Chrome's autoplay policy answers by pausing the video and logging the warning. The card now checks `navigator.userActivation` — with no interaction yet it starts muted (clean autoplay) and brings the sound up on the first tap.
- **go2rtc hopped to port 1986 on reload/restart**: after terminating a previous go2rtc instance (orphan kill, or the integration's own stop on reload), the OS needs a moment to release port 1985 — probing immediately saw it still bound and hopped to 1986, stranding the frontend and HomeKit on the old port ("Cannot connect to …:1985"). Startup now waits briefly (up to 5s) for 1985 to free before resolving ports.

## [2.4.8]

### Fixed
- **Old card kept running from a stale manual dashboard resource (follow-up to #86)**: setups that added the card as a Lovelace resource with a *fixed* cache-buster (e.g. `/local/cuboai-card.js?v=111`) had that URL cached by the browser forever, so card updates never reached it — the removed `customElements.define` patch kept executing from the cached copy (`[CuboAI Patch] Prevented duplicate registration…` in the console). On start-up the integration now re-points any such `cuboai-card.js` resource at the live file mtime, forcing a fresh fetch on every update. Best-effort (skipped in YAML-resource mode). If you still see it, delete the manual `cuboai-card.js` resource under Settings → Dashboards → Resources — the integration loads the card automatically.

## [2.4.7]

### Changed
- **Clear guidance when no camera IP is set (issue #83)**: the pure-Python transport reaches the camera with a unicast probe to its LAN IP (no broadcast auto-discovery), so with no IP set the handshake fails with a cryptic "no 0x2041" and local sensors + the stream stay unavailable. The coordinator now logs one actionable warning per camera — telling you to set the camera's LAN IP under Settings → Devices & Services → CuboAI → Configure — instead of only the low-level error. The warning re-arms if the connection later recovers, and covers both failure modes (timeout and empty result).

## [2.4.6]

### Fixed
- **Intermittent blank white screen across all of Home Assistant (issue #86)**: the card globally overrode `customElements.define` to swallow "duplicate registration" errors, which intercepted **every** custom element on the page — including HA's own core UI shell (`home-assistant-main`, `ha-panel-config`, `ha-init-page`, …). It raced HA's frontend bootstrap and blocked those core registrations as "duplicates", producing a blank page that needed many refreshes to load. The global patch is removed; the card's own two elements remain individually guarded with `customElements.get()`, which is all that was ever needed.
- **Android: minimizing the video (Picture-in-Picture) did nothing (issue #87)**: the card renders PiP through a `<canvas>` overlay technique (to keep the BPM/temperature overlays in the floating window). Android Chrome hardware-decodes the video and can't read those frames back into a canvas, so PiP showed black / rejected. Android now uses the browser's **native** PiP (like Apple already did) — it works, without the drawn overlays. Desktop Chrome keeps the overlay technique.

### Added
- **Per-camera H.264 transcoding for HomeKit / HLS (issue #85)**: H.265/HEVC cameras (e.g. Cubo 3 / SW05) can't be consumed by HomeKit or HA's stream pipeline, which are H.264-only — the passthrough stream failed with "demuxing … timed out" / HomeKit "No Response". A new per-camera toggle (in Settings → CuboAI → Configure, in the card's config editor, and via the `cuboai.set_h264_transcode` service) makes go2rtc transcode that camera's video to H.264 (plus AAC audio for HLS, keeping Opus for WebRTC). Default off, so native-H.264 cameras (Cubo 2 / CB02) keep the efficient passthrough with no extra CPU. The camera entity exposes an `h264_transcode` attribute.

## [2.4.5]

### Fixed
- **Combined-stream codec misdetection (issue #85)**: the TS muxer chose its PMT codec from the first video access unit with a blind `hevc` fallback when the FRAMEINFO trailer was missing (mid-GOP join). A wrong PMT poisoned the go2rtc producer — H.264 declared as H.265 yields no parameter sets, go2rtc registers no video track, and every video consumer fails (frame.jpeg "codecs not matched", RTSP resets, HA stream "finding first packet" timeout / HomeKit "No Response"). Now: FRAMEINFO codec when present, else a decisive NAL-header sniff, else wait for the next access unit instead of guessing.
- **One-toggle debug logging**: `enable_debug_logs` now also switches go2rtc into `log: {exec/rtsp/streams: debug}` and runs the stream producers with a verbose FRAMEINFO census (first 300 frames), capturing full streaming diagnostics into `go2rtc.log` for issue reports.

## [2.4.4]

### Fixed
- **go2rtc API port conflict caused an infinite retry loop and resource exhaustion (issue #84)**: when TCP 1985 was held by another process, the integration logged an error but started anyway — camera snapshot/stream/WebRTC requests then landed on the stranger's socket. If that stranger was an *orphaned CuboAI go2rtc* surviving a hard HA crash (it still serves the `cuboai_*` streams from its old config), every request respawned a TUTK producer inside the orphan — an endless `Using native library: libIOTCAPIs_ALL.so` loop that piled up processes until the host locked up. Three layers of fix: (1) the API port now self-heals to a free port exactly like the RTSP port already did (8555→8557), and every consumer — camera snapshots, stream pre-warm, WebRTC offers, sensor attributes — follows the effective port; (2) an orphaned CuboAI go2rtc holding the port is detected (by its `cuboai_*` streams) and terminated on startup, reclaiming the standard ports; (3) if go2rtc could not start at all, camera entities return no stream source and skip live snapshots instead of hammering a port they don't own.
- **Duplicate entity registrations — "Platform cuboai does not generate unique IDs" (issue #84)**: the cloud API returns one entry per *baby profile*, so a renamed or re-created baby profile produced the same camera device twice and every platform collided on its unique IDs. Camera profiles are now deduplicated by device id (newest profile wins), and config entries that already persisted duplicates are healed on startup.

### Added
- README: "Streaming ports & conflicts" troubleshooting section documenting the default ports, the automatic fallback behaviour, and the orphaned-go2rtc cleanup.

## [2.4.3]

### Added
- **Brand icons**: the integration now ships its own CuboAI icon (`custom_components/cuboai/brand/`), served natively by Home Assistant 2026.3+ in Settings → Devices & Services, the config flow, and HACS — no home-assistant/brands entry needed.

## [2.4.2]

### Fixed
- **iOS (iPhone) sound broken by 2.4.0**: the MSE-only listening transport doesn't fit Apple WebKit — iPhones have no classic MSE (`ManagedMediaSource` only from iOS 17.1), and the 2.4.0 audio logic interfered with the native player. iOS now keeps the exact v2.3.x behaviour on all three fronts: legacy `webrtc,mse` dual transport (the configuration proven to deliver sound on iPhones), stock speaker-icon behaviour (appears when audio is detected, tap to unmute), and zero scripted mute interference — the desktop unmute logic, mute watchdog, and pinned speaker icon apply to desktop/Android only.

## [2.4.1]

### Fixed
- **NVR password could never be cleared**: the options form declared the password with `default=<old value>`, so when the field was cleared the frontend omitted the key and voluptuous silently re-inserted the old password — the "no authentication" mode was unreachable and the NVR URL sensor kept showing stale credentials. The field now uses `suggested_value` (still pre-filled, but clearing it really clears it) and an emptied password is stored explicitly as `""`, which disables RTSP auth and updates the sensor URL on reload.

## [2.4.0]

### Fixed
- **Reliable live audio in the card (desktop "no sound" fix)**: the card listed `mode: webrtc,mse` — video-rtc runs BOTH transports simultaneously and they race, with the winner ripping the other's source out of the `<video>` (endless `SourceBuffer` errors, spontaneous mutes, and audio-less WebRTC takeovers — the camera's AAC audio cannot ride WebRTC without a fragile Opus transcode). The card now uses exactly one transport per state: **MSE for listening** (plays the camera's AAC natively, like the mobile app) and **WebRTC only while the two-way mic is active**.
- **Native HA camera view (more-info / device page) lag & reconnect loop**: the entity forced WebRTC on the frontend, which requires an AAC→Opus ffmpeg transcode inside go2rtc that dies on every stream stall — each death killed the WebRTC session and the frontend resubscribed in a loop ("Received event for unknown subscription"). The frontend now defaults to **HLS** (carries H264+AAC natively, no transcode). HA detects WebRTC support by class introspection, so the WebRTC handlers moved to an opt-in subclass: set the `frontend_webrtc` entry option for HEVC models where frontend HLS can't play the video.
- **"Always Start Unmuted" broke the player**: browsers refuse unmuted autoplay, so the video never started and the volume button never rendered. The card now always starts playback muted (video + controls always alive), then tries for sound: if the browser allows unmuted play it's immediate; otherwise the card unmutes on the user's first interaction. An explicit user mute always wins.
- **Spontaneous re-mutes**: video-rtc force-mutes on ANY `play()` rejection, including harmless `AbortError`s from MSE source reloads ("plays with sound, flips to mute seconds later"). A watchdog now reverts mutes nobody asked for, detects Chrome's "unmuting failed, element paused instead" punishment, and degrades gracefully to unmute-on-first-click.
- **Speaker button missing/unclickable**: webrtc-camera creates the volume control `display:none` and only reveals it after audio detection on each (re)connect. The card pins it always-visible and keeps its icon in sync with the real mute state.
- **Card editor showed stale values**: the editor rendered once and ignored the saved config delivered afterwards, so dropdowns (e.g. "Initial Audio State") always showed defaults. The form now re-syncs whenever the config arrives.
- **Repeat mode (and speaker volume) reset on every restart**: the speaker media player is now a `RestoreEntity` — Repeat and volume survive HA restarts, and since the entity is the live cross-device authority for repeat, all devices stay in sync after a reboot.
- **Lullaby Timer / Play Time reset on every integration reload**: both number entities now restore their last value (`RestoreNumber`).
- **Media library wipe guard**: a stale browser could save an empty song/playlist list over a populated library. Saves that would replace >1 items with an empty list are now refused.
- **Video opened slightly zoomed/cropped**: the inner video defaulted to crop-to-fill; it now shows the whole camera frame (`object-fit: contain`).

### Changed
- Repeat chip in the card updates optimistically (instant feedback, entity round-trip confirms).

## [2.3.6]

### Fixed
- **Wrong-architecture go2rtc binary persisted forever (#80 follow-up)**: the repo shipped an ARM64 go2rtc binary, and the downloader skipped downloading whenever the file existed — so x86_64 hosts kept a binary that could never start, nothing listened on the API/RTSP ports, and every stream got "Connection refused". The downloader now validates the ELF architecture (`e_machine`) of the existing binary against the host on every startup and replaces it automatically when it doesn't match. The prebuilt ARM64 binary and the aarch64 TUTK library are no longer shipped in the repository — each host downloads the correct build on first start.

## [2.3.5]

### Fixed
- **RTSP port conflict with Home Assistant's built-in go2rtc (#80)**: on HAOS, HA's own go2rtc holds TCP 8555 (its WebRTC listener), so CuboAI's RTSP listener silently failed to bind while its API kept answering — every RTSP consumer got "connection reset by peer" / "Invalid data found when processing input". go2rtc now probes its ports before starting and self-heals to the nearest free port, publishing the effective port to the camera/sensor `rtsp_port` attributes that the card already reads — no manual reconfiguration or cache clearing needed.

## [2.3.4]

### Fixed
- **Sporadic "Error demuxing stream (Operation timed out)" from the HLS pipeline**: on a cold start the pure-python stream engine needs several seconds (camera handshake + first HEVC keyframe) — longer than HA's HLS demux timeout, so HLS consumers (e.g. the companion app) hit timeout/retry cycles. `stream_source()` now pre-warms the go2rtc producer (blocks until frames are flowing) before handing HA the RTSP URL, so the HLS worker gets packets immediately. WebRTC playback is unaffected.

## [2.3.3]

### Added
- **Clear Song Cache everywhere**: a new "Clear Song Cache" button entity on the CuboAI Media Library device, a trash button in the card's music toolbar (with confirmation), and a "Clear Song Cache" action in the card's configuration dialog — all equivalent to the `cuboai.clear_youtube_cache` service.
- **Cache controls in the card editor**: the card configuration dialog gets a "Song Cache" section with the cache checkbox and the clear action (global settings, shared by all cards/cameras).

### Fixed
- **Cached Spotify songs no longer contact spotify.com on every replay**: the cache key was computed after the Spotify→YouTube conversion, so even cached songs needed a network round-trip for the title (and a Spotify title-format change silently invalidated the cache). The cache is now keyed by the original link and checked before any network access.

### Changed
- The cache switch is renamed to **"Cache YouTube/Spotify Songs"** to reflect that Spotify links are cached too (resolved via YouTube). The internal entity id is unchanged, so state, history and dashboards are preserved.

## [2.3.2]

### Added
- **Cache toggle everywhere**: the "Save YouTube/Spotify songs to local cache" setting is now available as a checkbox in the integration Options and as a Cache ON/OFF button in the card's music panel (next to Shuffle/Repeat). All three controls (including the switch entity) drive the same setting.
- **CuboAI Media Library device**: the global entities (Cache YouTube Songs switch, Media Library sensor) are grouped under a visible device instead of hiding in the raw entity list.
- **Cross-device card settings**: Shuffle now syncs across all devices/browsers via the shared media library (new `cuboai.save_settings` service); Repeat was already synced through the Speaker entity.

### Fixed
- **Speaker Play Time is now a total session budget**: the timer used to restart for every queued song, so playlists of short tracks (or Repeat ALL) never stopped. Playback now stops at the deadline regardless of track count.
- **Card Play Time dropdown was dead**: it targeted a guessed `number.cuboai_speaker_timer_<device>` entity id that never exists; both the write and read paths now derive the real entity id.
- **Lullaby timers**: two coexisting mechanisms, cleanly separated. Playing from the entity controls / automations sends the Lullaby Timer to the camera (native enforcement, camera-supported durations 0/30/60). Playing from the card follows the card's Play Time with an HA-sent stop — any duration works. Lullabies started from the CuboAI app or camera schedule are never touched: the HA stop only exists for card-initiated playback and verifies the playing song before firing.
- Volume changes preserve the running lullaby session's timer mode; Lullaby Timer changes during native playback update the camera.

## [2.3.1]

### Fixed
- **"Unknown error" on `media_player.volume_set`**: the Speaker entity advertised volume support but never implemented `async_set_volume_level` (always crashed); and lullaby/switch/brightness commands could fail transiently because the camera rate-limits rapid session attempts. Camera commands now retry once and raise a descriptive error message instead of the generic toast.
- **Deselected cameras still visible**: unchecking a camera in Options now removes its device and entities from the registry instead of leaving them as "unavailable".
- **RTSP port silently moved on options save**: the options form probed for a free port while the integration's own go2rtc held the current one, suggesting a new port (8555 → 8557) on every save with no stored value and breaking open streams. The options flow now keeps the effective port.

## [2.3.0]

### Added
- **Camera selection**: setup now shows a "Select Cameras" checklist after login instead of automatically adding every camera on the CuboAI account. The same picker is available in the integration Options, so cameras can be added or removed later without reinstalling. New cameras appearing on the account are never set up automatically — they are offered in the Options picker instead. Existing installs keep their current cameras as the initial selection.

### Fixed
- **WebRTC offers rejected**: go2rtc answers `POST /api/webrtc` with `201 Created` on current versions; the handler only accepted `200`, so the frontend fell back to HLS/RTSP (which times out on HEVC).
- **Startup crash on Python 3.13/3.14 (HA 2025.x)**: `asyncio.create_task()` was given an executor `Future` instead of a coroutine in the media-library setup, aborting the whole component setup with `TypeError: a coroutine was expected`. The library load is now properly awaited.
- **Whole-HA segfault from concurrent native TUTK sessions**: the coordinator poll and lullaby/switch commands could each run their own native `TUTKSession` in separate threads; one calling `IOTC_DeInitialize()` while the other was inside `connect()`/`ioctl()` crashed the entire Home Assistant process (seen in `home-assistant.log.fault`). Native session lifetimes are now serialized by a process-wide lock.
- **HA process could be killed by the broadcast-redirect shim**: `os.execve()` in the shim loader replaced the running process; on hosts with `gcc` this could re-exec Home Assistant itself. Re-exec is now restricted to the standalone stream/CLI scripts.
- **Expired tokens were never refreshed during runtime**: all coordinator API errors were gathered with `return_exceptions=True` and only logged, so the 401 → refresh path was dead code and sensors silently went stale until restart. 401s now trigger the central token refresh.
- **Transiently offline cameras were deleted from the config entry** (entities, credentials and streams lost) if the cloud state query failed during startup. Offline cameras are now kept configured.
- **WebRTC on HA 2025.x**: implemented the async WebRTC offer API (`async_handle_async_webrtc_offer`); the legacy handler was removed from HA core, which silently broke the WebRTC/mic button.
- **Sleep/lullaby timers never applied**: timer number-entities were looked up by a guessed entity_id that never matched; now resolved through the entity registry.
- **Switch commands failing silently**: sleep mode / status LED / flip / baby-presence failures now surface as errors instead of optimistically showing the new state while the camera never received the command.
- **Native two-way-talk crash**: the native backend's `send_audio_file` imported a function that doesn't exist; it now clearly reports that talk is pure-Python-only (per upstream cuboai-tutk research).
- **Event-loop blocking I/O** in setup, downloader, config flow, media player, and the debug logger (now a QueueListener writing off-loop); assorted fd leaks (go2rtc log, backchannel stderr) closed.
- **Reload storm on camera-IP discovery**: the coordinator saving an auto-discovered camera IP no longer reloads the whole integration mid-refresh.
- **Interrupted go2rtc download** no longer leaves a permanently broken truncated binary (atomic rename).
- **Duplicate unique_id errors** with multiple config entries (global YouTube-cache switch, media-library sensor) and stale singleton flags after unload.
- Camera-IP autodetection no longer mistakes version strings like `2.1.0.5` for the camera's LAN IP (validates octets and requires a private-range address).

### Changed
- **Device/architecture support**: go2rtc is now downloaded for armv7/armv6/i386 hosts as well (previously anything but x86_64/aarch64 disabled all local features). The native TUTK library is optional everywhere — if it is missing or fails to load, the integration falls back to the pure-Python transport instead of failing.
- go2rtc's HTTP API now binds to `127.0.0.1` only (it exposes stream config including camera credentials).
- Subprocesses (go2rtc exec lines, backchannel) launch with HA's own Python interpreter instead of whatever `python3` is on PATH.
- `yt-dlp` is a declared requirement (no more runtime `pip install`).
- Tokens and camera passwords are no longer written to debug logs.

## [Unreleased]

### Added
- **Debug Logging Configuration**: Added an "Enable Debug Logging to File" checkbox to the Configuration and Options flows. When enabled, this cleanly pipes all integration logs, streaming engine logs (go2rtc/ffmpeg), and background tasks into strict 2MB-capped rotating `.log` files in the Home Assistant configuration directory. This makes troubleshooting networking issues significantly easier without filling up disk space.

### Fixed
- **Configuration Flow Hangs**: Added strict `asyncio.wait_for` timeouts to all background data fetching operations during setup. This prevents the configuration flow from hanging indefinitely when Home Assistant fails to connect to the camera on restrictive networks.
- **Exception Handling Crash**: Fixed an issue where newer Python versions returned `CancelledError` as a `BaseException` instead of an `Exception`, which bypassed the previous exception handlers and crashed the setup process. 
- **Direct IP Connection (Docker/VM Fix)**: Fixed a major issue where providing a static `Camera IP` in the configuration flow was silently ignored due to missing `gcc` compilers on Home Assistant OS/Docker environments. The integration will now automatically bypass the native C networking library and strictly use a pure-Python fallback connection method whenever a static IP is provided. This completely resolves the "Unknown" sensors issue for users running Home Assistant in Docker or Virtual Machines where UDP broadcast discovery is blocked.
