// NOTE: This card must NEVER globally override customElements.define.
// A previous version wrapped it to swallow "duplicate registration" errors,
// but that intercepted EVERY custom element on the page — including Home
// Assistant's own core UI shell (home-assistant-main, ha-panel-config,
// ha-init-page, …). It raced HA's frontend bootstrap and blocked those core
// registrations as "duplicates", producing an intermittent blank white screen
// that needed many refreshes to load (issue #86). Only register our own
// elements, never intercept registrations made by other components.

// HA's scoped registry polyfill can replace the registry after this module
// loads (frontend #52960). Recheck our own definitions as HA starts and for a
// short bounded window afterward. Some registries also reject constructors
// already registered natively, so retry with a fresh subclass if necessary.
// Never throw, not even on the first load: the three cards are defined one
// after another at the top level of this file, so a throw for one would stop
// the file and leave the others undefined. A failure is logged and the
// rechecks below try again.
const CUBOAI_DEFINE_RECHECK_MS = [500, 2000, 5000, 15000];

function defineCuboaiElement(name, elementClass) {
  const ensureRegistered = (initial = false) => {
    const registry = window.customElements;
    if (!registry) return;

    try {
      if (registry.get(name)) return;
    } catch (error) {
      console.error(`CuboAI: failed to inspect registration for ${name}`, error);
      return;
    }

    try {
      registry.define(name, elementClass);
      if (!initial) console.info(`CuboAI: registered ${name} after frontend initialization`);
      return;
    } catch (originalError) {
      try {
        registry.define(name, class extends elementClass {});
        console.info(`CuboAI: registered ${name} using a fallback subclass`);
      } catch (fallbackError) {
        let alreadyRegistered = false;
        try {
          alreadyRegistered = Boolean(registry.get(name));
        } catch (inspectionError) {
          console.error(`CuboAI: failed to inspect registration for ${name}`, inspectionError);
        }
        if (!alreadyRegistered) {
          console.error(`CuboAI: failed to register ${name}`, originalError, fallbackError);
        }
      }
    }
  };

  ensureRegistered(true);

  try {
    window.customElements.whenDefined('home-assistant')
      .then(() => ensureRegistered())
      .catch(error => console.error(`CuboAI: frontend readiness check failed for ${name}`, error));
  } catch (error) {
    console.error(`CuboAI: frontend readiness check unavailable for ${name}`, error);
  }

  CUBOAI_DEFINE_RECHECK_MS.forEach((delay) => {
    setTimeout(() => ensureRegistered(), delay);
  });
}

// Find the CuboAI camera entity by the device_id ATTRIBUTE that camera.py
// publishes — never by entity-id string surgery.
//
// The previous filter required the entity id to both start with
// `camera.cuboai_` and end with `_local_camera`, and then to contain a
// "babyName" token derived by string-slicing the speaker's entity id. None of
// that is guaranteed. The object id is whatever Home Assistant composes from
// the device name and our fixed English one — `camera.cuboai_baby_baby_local_camera`
// on one install, `camera.baby_local_camera` on another, depending on HA version,
// device naming and any rename the user has made. HA's "_2" duplicate suffix
// breaks the endsWith test outright, and the babyName token (the last
// underscore-separated part of the speaker id) need not appear in the camera id
// at all.
//
// When the match failed the card silently fell through to a hardcoded
// rtsp://127.0.0.1:8555/... URL. On HA OS that port belongs to HA's own go2rtc
// WebRTC listener, which accepts the connection then tears it down:
// "connection reset by peer" (issue #89, same collision as #80).
//
// The device_id attribute is immune to all of it. Note the speaker matcher
// below already worked this way — the camera was the odd one out.
// ── The cards' own texts ──
// English is the key, so the code stays readable, and a text without a translation shows
// in English. To add a language, add its table here (tests/test_card_translations.py checks
// that it is complete). The song collections keep their labels next to the songs, below.
// {name} is filled in; <b>, &amp; and &rarr; stay as they are.
const CUBOAI_TEXT = {
  de: {
    // Picture and recordings
    'Reconnecting…': 'Verbindung wird wiederhergestellt …',
    'Connecting…': 'Verbindung wird hergestellt …',
    'Video player not loaded': 'Videoplayer nicht geladen',
    'The picture comes from the <b>WebRTC Camera</b> card by AlexxIT, and its code has not loaded in this browser.':
      'Das Bild kommt von der Karte <b>WebRTC Camera</b> von AlexxIT, und ihr Code wurde in diesem Browser nicht geladen.',
    'Install <b>WebRTC Camera</b> from HACS, add it under Settings &rarr; Devices &amp; Services, then reload this page.':
      'Installiere <b>WebRTC Camera</b> über HACS, füge es unter Einstellungen &rarr; Geräte &amp; Dienste hinzu und lade diese Seite neu.',
    'CuboAI camera unavailable': 'CuboAI-Kamera nicht verfügbar',
    'No camera entity was found.': 'Es wurde keine Kamera-Entität gefunden.',
    'No camera entity was found for device {device}.': 'Für das Gerät {device} wurde keine Kamera-Entität gefunden.',
    'Check Settings &rarr; Devices &amp; Services &rarr; CuboAI (the camera platform may have failed to load), and the Home Assistant log for {message}.':
      'Prüfe Einstellungen &rarr; Geräte &amp; Dienste &rarr; CuboAI (vielleicht wurde die Kamera-Plattform nicht geladen) und suche im Protokoll von Home Assistant nach {message}.',
    '● LIVE': '● LIVE',
    'Live': 'Live',
    'Loading': 'Lädt',
    'Playing': 'Aufnahme von',
    'Go': 'Los',
    'No CuboAI camera found': 'Keine CuboAI-Kamera gefunden',
    'No recording entity — reload the integration': 'Keine Entität für Aufnahmen – lade die Integration neu',
    'Nothing recorded at that moment': 'Zu diesem Zeitpunkt gibt es keine Aufnahme',
    'Nothing recorded at that moment — try another time': 'Zu diesem Zeitpunkt gibt es keine Aufnahme – versuche einen anderen',
    'Older than the camera still holds': 'Älter als die Aufnahmen auf der Kamera',
    'CuboAI Card Error': 'Fehler in der CuboAI-Karte',
    'CuboAI Card Configuration Error': 'Fehler in der Konfiguration der CuboAI-Karte',
    'Invalid configuration (config is undefined)': 'Ungültige Konfiguration (config ist nicht definiert)',

    // Two-way audio
    'Talk': 'Sprechen',
    'Connecting… tap to cancel': 'Verbindung wird hergestellt … Zum Abbrechen tippen',
    'Live: tap to stop': 'Live: zum Beenden tippen',
    'Stopping…': 'Wird beendet …',
    'Connecting to the camera…': 'Verbindung zur Kamera wird hergestellt …',
    'Live — speak now. Tap to stop': 'Live – jetzt sprechen. Zum Beenden tippen',
    'TEST MODE — nothing plays at the camera.': 'TESTMODUS – an der Kamera ist nichts zu hören.',
    'Tap 🔈 to hear the room.': 'Tippe auf 🔈, um das Zimmer zu hören.',
    'This browser does not give web pages a microphone.': 'Dieser Browser gibt Webseiten kein Mikrofon frei.',
    'Two-way audio: no CuboAI camera found for this card.': 'Gegensprechen: Für diese Karte wurde keine CuboAI-Kamera gefunden.',
    'Microphone access was not allowed (iPhone: Settings › Home Assistant › Microphone).':
      'Der Zugriff auf das Mikrofon wurde nicht erlaubt (iPhone: Einstellungen › Home Assistant › Mikrofon).',
    'No microphone found.': 'Kein Mikrofon gefunden.',
    'Microphone busy (a call or another app is using it).': 'Das Mikrofon ist belegt (durch einen Anruf oder eine andere App).',
    'Two-way audio: this camera is not set up in Home Assistant.': 'Gegensprechen: Diese Kamera ist in Home Assistant nicht eingerichtet.',
    "Your Home Assistant user may not use this camera's speaker.": 'Dein Home-Assistant-Benutzer darf den Lautsprecher dieser Kamera nicht verwenden.',
    'The camera speaker is playing. Stop the music first, then talk.': 'Der Lautsprecher der Kamera spielt gerade. Stoppe zuerst die Musik und sprich dann.',
    'Someone is already talking through this camera.': 'Über diese Kamera spricht bereits jemand.',
    'Two-way audio could not start on Home Assistant (see its log).': 'Das Gegensprechen konnte in Home Assistant nicht starten (siehe Protokoll).',
    'Two-way audio needs the CuboAI integration updated and Home Assistant restarted.':
      'Für das Gegensprechen muss die CuboAI-Integration aktualisiert und Home Assistant neu gestartet werden.',
    'Home Assistant did not answer the talk request in time.': 'Home Assistant hat auf die Sprechanfrage nicht rechtzeitig geantwortet.',
    "Couldn't reach the camera.": 'Die Kamera ist nicht erreichbar.',
    "The camera didn't accept the talk (it may be busy).": 'Die Kamera hat das Gespräch nicht angenommen (vielleicht ist sie belegt).',
    'Lost the connection to the camera.': 'Die Verbindung zur Kamera ist abgebrochen.',
    "The camera didn't start the talk in time.": 'Die Kamera hat das Gespräch nicht rechtzeitig gestartet.',
    'Two-way audio failed (see the Home Assistant log).': 'Das Gegensprechen ist fehlgeschlagen (siehe Protokoll von Home Assistant).',
    'Talk stopped: no audio arrived from this device.': 'Gespräch beendet: Von diesem Gerät kam kein Ton an.',
    'Talk stopped at the time limit.': 'Gespräch beendet: Das Zeitlimit ist erreicht.',
    'Talk stopped: the connection to Home Assistant dropped.': 'Gespräch beendet: Die Verbindung zu Home Assistant ist abgebrochen.',
    'Talk stopped: the app went to the background.': 'Gespräch beendet: Die App ist in den Hintergrund gewechselt.',
    'Talk stopped: another app took the microphone.': 'Gespräch beendet: Eine andere App verwendet das Mikrofon.',
    'Talk stopped: the phone interrupted the audio (a call or Siri).': 'Gespräch beendet: Das Telefon hat den Ton unterbrochen (Anruf oder Siri).',
    'TEST MODE was not confirmed by Home Assistant, so nothing was sent.': 'Home Assistant hat den TESTMODUS nicht bestätigt, daher wurde nichts gesendet.',
    'Talk stopped: Home Assistant is restarting.': 'Gespräch beendet: Home Assistant startet neu.',
    'Talk stopped: the camera was reloaded in Home Assistant.': 'Gespräch beendet: Die Kamera wurde in Home Assistant neu geladen.',
    'Talk stopped on the Home Assistant side (see its log).': 'Gespräch von Home Assistant beendet (siehe Protokoll).',
    'The microphone needs Home Assistant opened over HTTPS. This page is {where}, which browsers block. Open Home Assistant through its https:// address (in the HA app, the home/internal URL too).':
      'Für das Mikrofon muss Home Assistant über HTTPS geöffnet sein. Diese Seite ist {where}, und dort sperren Browser das Mikrofon. Öffne Home Assistant über die https://-Adresse (in der HA-App auch die interne URL).',
    'Talk ended ({reason}).': 'Gespräch beendet ({reason}).',
    'Two-way audio failed: {error}': 'Das Gegensprechen ist fehlgeschlagen: {error}',

    // Music
    'Now Playing: {title}': 'Es läuft: {title}',
    'Unknown Song': 'Unbekanntes Lied',
    'Lullaby': 'Schlaflied',
    'Lullabies': 'Schlaflieder',
    'Camera Lullaby': 'Schlaflied der Kamera',
    'Camera Lullabies': 'Schlaflieder der Kamera',
    'CuboAI Lullaby': 'CuboAI-Schlaflied',
    'Song': 'Lied',
    'Song position': 'Position im Lied',
    'Volume': 'Lautstärke',
    'Lullaby volume (the camera\'s own level)': 'Lautstärke des Schlaflieds (in der Kamera eingestellt)',
    'Song volume (streamed to the speaker)': 'Lautstärke des Lieds (an den Lautsprecher übertragen)',
    'Paste YouTube or Spotify link...': 'YouTube- oder Spotify-Link einfügen …',
    'Play': 'Abspielen',
    'Stop': 'Stopp',
    'Saved Playlists': 'Gespeicherte Playlists',
    'No saved playlists yet.': 'Noch keine gespeicherten Playlists.',
    'No playlists created yet.': 'Noch keine Playlists angelegt.',
    'All Users': 'Alle Benutzer',
    'My Playlists': 'Meine Playlists',
    'My Songs': 'Meine Lieder',
    'Shuffle: ON': 'Zufall: AN',
    'Shuffle: OFF': 'Zufall: AUS',
    'Repeat: OFF': 'Wiederholen: AUS',
    'Repeat: ALL': 'Wiederholen: ALLE',
    'Repeat: ONE': 'Wiederholen: EINS',
    'Cache: ON': 'Cache: AN',
    'Cache: OFF': 'Cache: AUS',
    'Save YouTube/Spotify songs to local cache': 'Lieder von YouTube/Spotify lokal zwischenspeichern',
    'Delete all locally cached songs': 'Alle zwischengespeicherten Lieder löschen',
    'Delete all locally cached YouTube/Spotify songs?': 'Alle zwischengespeicherten Lieder von YouTube/Spotify löschen?',
    'Speaker Play Time': 'Wiedergabedauer des Lautsprechers',
    'Play Time: Infinite': 'Dauer: unbegrenzt',
    '{n} mins': '{n} Minuten',
    '1 hour': '1 Stunde',
    '1.5 hours': '1,5 Stunden',
    '2 hours': '2 Stunden',
    'Song Library': 'Liederbibliothek',
    '1 song': '1 Lied',
    '{n} songs': '{n} Lieder',
    'Added by:': 'Hinzugefügt von:',
    'Play playlist': 'Playlist abspielen',
    'Edit playlist': 'Playlist bearbeiten',
    'Delete playlist': 'Playlist löschen',
    'Play song': 'Lied abspielen',
    'Edit song': 'Lied bearbeiten',
    'Delete song': 'Lied löschen',
    'Add': 'Hinzufügen',
    'Add to Playlist': 'Zur Playlist hinzufügen',
    'New Playlist...': 'Neue Playlist …',
    'Create': 'Erstellen',
    'Cancel': 'Abbrechen',
    'Close': 'Schließen',
    'Prev': 'Zurück',
    'Next': 'Weiter',
    'Page {page} of {pages}': 'Seite {page} von {pages}',
    '+ Add Song': '+ Lied hinzufügen',
    'Add Song': 'Lied hinzufügen',
    'Add Song to Library': 'Lied zur Bibliothek hinzufügen',
    'Add New Song to Library': 'Neues Lied zur Bibliothek hinzufügen',
    'Edit Song in Library': 'Lied in der Bibliothek bearbeiten',
    'Save': 'Speichern',
    'Save Changes': 'Änderungen speichern',
    'Song Name': 'Name des Lieds',
    'YouTube or Spotify Link': 'YouTube- oder Spotify-Link',
    'This link is a playlist. Add:': 'Dieser Link ist eine Playlist. Hinzufügen:',
    'The playlist as one item (plays all its songs)': 'Die Playlist als einen Eintrag (spielt alle ihre Lieder)',
    'Its songs, each one on its own': 'Ihre Lieder, jedes einzeln',
    'Library only': 'Nur Bibliothek',
    'Library + a new saved playlist': 'Bibliothek + neue gespeicherte Playlist',
    'Library + playlist "{name}"': 'Bibliothek + Playlist „{name}“',
    'Reading…': 'Wird gelesen …',
    'Could not read the playlist: {error}': 'Die Playlist konnte nicht gelesen werden: {error}',
    'Please enter a valid YouTube URL (e.g. containing youtube.com or youtu.be).': 'Bitte gib eine gültige YouTube-URL ein (z. B. mit youtube.com oder youtu.be).',
    'Please enter a valid Spotify URL (e.g. containing spotify.com).': 'Bitte gib eine gültige Spotify-URL ein (z. B. mit spotify.com).',
    'Search song name...': 'Lied suchen …',
    'All Categories': 'Alle Kategorien',
    'Song collections': 'Liedersammlungen',
    'User Added': 'Selbst hinzugefügt',
    'Newest First': 'Neueste zuerst',
    'Oldest First': 'Älteste zuerst',
    'Name (A-Z)': 'Name (A–Z)',
    'Name (Z-A)': 'Name (Z–A)',
    'Error rendering songs: {error}': 'Fehler beim Anzeigen der Lieder: {error}',

    // Visual editor
    'Select Camera:': 'Kamera auswählen:',
    'Auto-Detect (First Camera)': 'Automatisch (erste Kamera)',
    'No CuboAI cameras found': 'Keine CuboAI-Kameras gefunden',
    'Initial Audio State:': 'Ton beim Öffnen:',
    'Remember Last State (Default)': 'Letzten Zustand merken (Standard)',
    'Always Start Muted': 'Immer stumm starten',
    'Always Start Unmuted': 'Immer mit Ton starten',
    'Default Song Filter:': 'Standardfilter für Lieder:',
    'Default Playlist Filter:': 'Standardfilter für Playlists:',
    'Card Sections:': 'Bereiche der Karte:',
    'Temperature / humidity badge on the video': 'Temperatur und Luftfeuchtigkeit im Video anzeigen',
    'Sleep-mat BPM badge on the video': 'BPM der Schlafmatte im Video anzeigen',
    'Lullabies &amp; music section below the video': 'Schlaflieder &amp; Musik unter dem Video anzeigen',
    'Timestamp badge (freezes and turns red when the stream stalls)': 'Uhrzeit im Video anzeigen (bleibt stehen und wird rot, wenn das Bild hängt)',
    'Badges auto-hide when their sensor has no data (mat / thermometer are optional accessories).':
      'Anzeigen ohne Sensordaten werden ausgeblendet (Matte und Thermometer sind optionales Zubehör).',
    'Song collections:': 'Liedersammlungen:',
    'Show the built-in song collections in the music library': 'Mitgelieferte Liedersammlungen in der Bibliothek anzeigen',
    'Languages (instrumental songs always show):': 'Sprachen (Instrumentalmusik wird immer angezeigt):',
    'Styles:': 'Stile:',
    'Shown first:': 'Zuerst anzeigen:',
    'Microphone:': 'Mikrofon:',
    "Mute the room's sound on this device while talking": 'Ton aus dem Zimmer auf diesem Gerät beim Sprechen stummschalten',
    'Off: talking leaves the speaker as it is. On: the sound comes back when you stop.':
      'Aus: Der Ton bleibt beim Sprechen, wie er ist. An: Der Ton kommt zurück, wenn du fertig bist.',
    'Video Compatibility:': 'Video-Kompatibilität:',
    'Transcode this camera to H.264 (needed for HomeKit / HLS with H.265 cameras like Cubo 3)':
      'Diese Kamera in H.264 umwandeln (für HomeKit / HLS nötig bei H.265-Kameras wie der Cubo 3)',
    'Only enable for H.265/HEVC cameras that fail in HomeKit or the HA stream view. Uses extra CPU; leave off for native-H.264 cameras (Cubo 2). Applies to the whole integration, not just this card.':
      'Nur für H.265/HEVC-Kameras einschalten, die in HomeKit oder der Stream-Ansicht von HA nicht funktionieren. Braucht zusätzliche Rechenleistung; bei Kameras mit H.264 (Cubo 2) ausgeschaltet lassen. Gilt für die ganze Integration, nicht nur für diese Karte.',
    'Saved — reloading the integration to apply the stream change…': 'Gespeichert – die Integration wird neu geladen, um den Stream umzustellen …',
    'Song Cache:': 'Zwischenspeicher für Lieder:',
    'Clear Song Cache': 'Zwischenspeicher leeren',
    'Cache cleared ✓': 'Zwischenspeicher geleert ✓',
    'These are global settings — they apply to all cameras and all CuboAI cards.':
      'Diese Einstellungen gelten für alle Kameras und alle CuboAI-Karten.',
    'Note: By default, the card will automatically find and display the first camera on your account. Use the dropdown above if you have multiple cameras and want to pin this card to a specific one.':
      'Hinweis: Normalerweise zeigt die Karte automatisch die erste Kamera deines Kontos. Hast du mehrere Kameras, kannst du oben eine bestimmte auswählen.',

    // Timeline card
    "cuboai-timeline-card: 'rows' is required": "cuboai-timeline-card: 'rows' fehlt",
    "cuboai-timeline-card: an 'events' row needs an 'entity'": "cuboai-timeline-card: eine Zeile mit 'events' braucht eine 'entity'",
    'History unavailable': 'Verlauf nicht verfügbar',
    '{h}h': '{h} Std.',
    '{h}h {m}m': '{h} Std. {m} Min.',
    '{m}m': '{m} Min.',
    'photo': 'Foto',
    'sensor not found': 'Sensor nicht gefunden',
    'No entity named {entity}': 'Es gibt keine Entität namens {entity}',
    '1 recent alert': '1 aktueller Alarm',
    '{n} recent alerts': '{n} aktuelle Alarme',
    'Only the most recent alerts the integration keeps are available.': 'Es sind nur die neuesten Alarme verfügbar, die die Integration aufbewahrt.',
    'No history returned for this window.': 'Für diesen Zeitraum gibt es keinen Verlauf.',
    'Nothing recorded in this window.': 'In diesem Zeitraum wurde nichts aufgezeichnet.',
    'Tap a bar or a marker for detail, or an icon for the sensor.': 'Tippe für Details auf einen Balken oder eine Markierung, oder auf ein Symbol für den Sensor.',
    'Tap a bar for its times, or an icon for the sensor.': 'Tippe auf einen Balken für die Uhrzeiten, oder auf ein Symbol für den Sensor.',
    // Alert types as the timeline names them (CUBO_ALERT_NOT_IN_BED -> Not in bed)
    'Alert': 'Alarm',
    'Not in bed': 'Nicht im Bett',
    'Baby detected': 'Baby erkannt',
    'Face cover': 'Gesicht bedeckt',
    'Cry': 'Weinen',
    'Cough': 'Husten',
    'Temperature': 'Temperatur',
    'Unknown': 'Unbekannt',

    // Card picker
    'Zero-config CuboAI Live View with Two-Way Audio': 'CuboAI-Livebild mit Gegensprechen, ohne Konfiguration',
    'One row per sensor, all on a single shared time axis.': 'Eine Zeile pro Sensor, alle auf einer gemeinsamen Zeitachse.',
  },
};

// The language of the user's profile, from the last `hass` a card was given. Before the
// first one (a configuration error, the card picker), the page's own language.
let cuboaiTextLang = null;

function cuboaiBaseLang(tag) {
  return String(tag || '').toLowerCase().split(/[-_]/)[0];
}

function cuboaiSetLanguage(hass) {
  const tag = hass && ((hass.locale && hass.locale.language) || hass.language);
  if (tag) cuboaiTextLang = cuboaiBaseLang(tag);
}

function cuboaiTextTable() {
  const page = typeof document !== 'undefined' && document.documentElement && document.documentElement.lang;
  const lang = cuboaiTextLang || cuboaiBaseLang(page);
  return Object.prototype.hasOwnProperty.call(CUBOAI_TEXT, lang) ? { lang, texts: CUBOAI_TEXT[lang] } : null;
}

function cuboaiT(text, vars) {
  const table = cuboaiTextTable();
  const s = table && Object.prototype.hasOwnProperty.call(table.texts, text) ? table.texts[text] : text;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}

// The locale for dates and times: the browser's own, as ever ([]), unless the card is shown
// translated in a browser of another language -- "Fri" would then stand in a German card.
function cuboaiDateLocale() {
  const table = cuboaiTextTable();
  if (!table) return [];
  const browser = typeof navigator !== 'undefined' ? navigator.language : '';
  return cuboaiBaseLang(browser) === table.lang ? [] : table.lang;
}

function cuboaiRepeatText(mode) {
  return mode === 'all' ? cuboaiT('Repeat: ALL') : mode === 'one' ? cuboaiT('Repeat: ONE') : cuboaiT('Repeat: OFF');
}
// ── end of the cards' own texts ──

// Built-in song collections: ready-made YouTube songs by style and language, shown in the music
// library next to the camera lullabies. Each link was opened and checked (title, channel, length,
// playable, family-safe) before it went in. Generated from tools/song_collections.json by
// tools/gen_song_collections.py; edit the JSON, not this block.
// BEGIN CUBOAI_SONG_COLLECTIONS
const CUBOAI_SONG_COLLECTIONS = [
  {"lang": "he", "category": "sleep", "name": "נומי נומי – ילדות ישראלית", "id": "l2tRa4i6lNg", "title": "נומי נומי - שיר ילדים -  שירי ילדות ישראלית", "seconds": 140},
  {"lang": "he", "category": "sleep", "name": "נומי נומי – אריק איינשטיין ושם טוב לוי", "id": "9EctPmhoNhE", "title": "נומי נומי (feat. Shem Tov Levi) [ילדים - רימאסטרינג]", "seconds": 147},
  {"lang": "he", "category": "sleep", "name": "לילה טוב – ילדות ישראלית", "id": "69M3-0zZHxY", "title": "ילדות ישראלית - לילה טוב", "seconds": 96},
  {"lang": "he", "category": "sleep", "name": "שיר ערש – ערוץ בייבי", "id": "P4XwJt6wUHQ", "title": "שיר ערש - שיר לילה טוב לילדים ופעוטות", "seconds": 140},
  {"lang": "he", "category": "sleep", "name": "שיר ערב – ערוץ הופ!", "id": "AU6sblsXnsQ", "title": "שיר ערב - שירי ילדות אהובים - ערוץ הופ! - לגדול בידיים טובות", "seconds": 129},
  {"lang": "he", "category": "sleep", "name": "שיר ערש לצבעים – ילדות ישראלית", "id": "zTOsbTnyiNU", "title": "שיר ערש לצבעים - שיר ילדים -  שירי ילדות ישראלית", "seconds": 124},
  {"lang": "he", "category": "sleep", "name": "נומה ילד – יהורם גאון", "id": "m-CADYKFTP0", "title": "יהורם גאון נומה ילד מתוך שירי ערש 1981", "seconds": 156},
  {"lang": "he", "category": "sleep", "name": "שיר ערש לתרזה – ילדות ישראלית", "id": "xa4fyCeP50o", "title": "ילדות ישראלית - שיר ערש לתרזה", "seconds": 65},
  {"lang": "he", "category": "morning", "name": "בוקר טוב – ערוץ בייבי", "id": "RAbDQApVHBk", "title": "בוקר טוב - שיר ילדים - שירי ערוץ בייבי", "seconds": 108},
  {"lang": "he", "category": "morning", "name": "הי בוקר טוב – מירב האוסמן", "id": "ZrQWEiVG6nU", "title": "הי בוקר טוב מירב האוסמן // חוויה מוסיקלית", "seconds": 110},
  {"lang": "he", "category": "morning", "name": "בוקר טוב עולם – עפרה ועידן", "id": "EUBJ_waKlKg", "title": "בוקר טוב עולם | שיר פעולות בוקר | שיר בוקר לגן ילדים | שיר פתיחה לילדים | עפרה ועידן | ילד מוזיקה", "seconds": 116},
  {"lang": "he", "category": "morning", "name": "בוקר טוב לגוף שלי – אוראן טלמור", "id": "B-lVIf7-fLc", "title": "בוקר טוב לגוף שלי - אוראן טלמור | קליפ רשמי | שיר בוקר ותנועה לילדים", "seconds": 221},
  {"lang": "he", "category": "morning", "name": "נתופף על הגוף – מירב האוסמן", "id": "JCWSe0JShQI", "title": "נתופף על הגוף - מירב האוסמן", "seconds": 65},
  {"lang": "he", "category": "morning", "name": "ידיים למעלה – ערוץ בייבי", "id": "PRBs4F77AAE", "title": "שיר ילדים: ידיים למעלה. גן הצוציקים מארח את לורן סביר. ערוץ בייבי", "seconds": 97},
  {"lang": "he", "category": "morning", "name": "ראש וכתפיים – ערוץ בייבי", "id": "YSjF7JMU_G4", "title": "ראש וכתפיים - שיר ילדים - שירי ערוץ בייבי", "seconds": 84},
  {"lang": "he", "category": "morning", "name": "נגלגל את הידיים – גולי והגיטרה", "id": "WFj_qFak4yM", "title": "ילדות ישראלית  - גולי והגיטרה - נגלגל את הידיים", "seconds": 120},
  {"lang": "he", "category": "baby", "name": "יונתן הקטן – ילדות ישראלית", "id": "QrkDbNul0U8", "title": "ילדות ישראלית - יונתן הקטן", "seconds": 76},
  {"lang": "he", "category": "baby", "name": "השפן הקטן – ילדות ישראלית", "id": "-qH8J3gZ-gI", "title": "השפן הקטן -שירי ילדים - ילדות ישראלית", "seconds": 130},
  {"lang": "he", "category": "baby", "name": "פילפילון – ילדות ישראלית", "id": "AI55ykbv8Xw", "title": "פילפילון - שיר ילדים - שירי חיות ברצף -  ילדות ישראלית", "seconds": 137},
  {"lang": "he", "category": "baby", "name": "בלוני – ילדות ישראלית", "id": "HSBGD_Wdmt0", "title": "בלוני - שירי ילדות אהובים -  ילדות ישראלית", "seconds": 128},
  {"lang": "he", "category": "baby", "name": "לדוד משה הייתה חווה – ילדות ישראלית", "id": "VLWVxMVKxj8", "title": "דוד משה - שירים מהעולם לילדים - שירי  ילדות ישראלית", "seconds": 143},
  {"lang": "he", "category": "baby", "name": "אמא אווזה – כפר השירים", "id": "_MTchRGhayM", "title": "אמא אווזה | שיר ילדים קלאסי בביצוע חדש | כפר השירים", "seconds": 82},
  {"lang": "he", "category": "baby", "name": "פרפר נחמד – ילדות ישראלית", "id": "XFcXcPnhQMw", "title": "פרפר נחמד - שיר ילדים -  שירי ילדות ישראלית", "seconds": 128},
  {"lang": "he", "category": "baby", "name": "בלון גדול בלון קטן – יובל המבולבל", "id": "mB6_6J9OC90", "title": "יובל המבולבל - בלון גדול בלון קטן - הופ! שירים", "seconds": 130},
  {"lang": "en", "category": "sleep", "name": "Twinkle Twinkle Little Star – Super Simple Songs", "id": "yCjJyiqpAuU", "title": "Twinkle Twinkle Little Star | Nursery Rhymes for Kids | Super Simple Songs", "seconds": 154},
  {"lang": "en", "category": "sleep", "name": "Rock-A-Bye Little One – Super Simple Songs", "id": "1jX8XyYvtWs", "title": "Rock-A-Bye Little One | Baby Lullaby for Bedtime 😴 | Super Simple Songs", "seconds": 158},
  {"lang": "en", "category": "sleep", "name": "Hush Little Baby – Super Simple Songs", "id": "f_raDpgx_3M", "title": "Hush Little Baby | Lullaby for Babies | Super Simple Songs", "seconds": 143},
  {"lang": "en", "category": "sleep", "name": "Sweet Dreams (Goodnight Song) – Super Simple Songs", "id": "OKbpLQp509Y", "title": "Sweet Dreams (Goodnight Song) | Soothing Lullaby | Super Simple Songs", "seconds": 188},
  {"lang": "en", "category": "sleep", "name": "Nap Time – Super Simple Songs", "id": "Yq6qYbwqAk8", "title": "Nap Time | Kids Lullaby | Super Simple Sleep Routine Songs", "seconds": 165},
  {"lang": "en", "category": "sleep", "name": "Brahms' Lullaby – The Hound + The Fox", "id": "_79LQh3g7kg", "title": "Brahms' Lullaby (Original Lyrics) | The Hound + The Fox", "seconds": 164},
  {"lang": "en", "category": "sleep", "name": "You Are My Sunshine (Lullaby) – The Hound + The Fox", "id": "dh7LJDHFaqA", "title": "You Are My Sunshine (Lullaby Version) | The Hound + The Fox", "seconds": 204},
  {"lang": "en", "category": "sleep", "name": "Rain, Rain, Go Away (Lullaby) – Bebefinn", "id": "CEY1Xgn0mjk", "title": "Rain, Rain, Go Away (Lullaby Version)", "seconds": 140},
  {"lang": "en", "category": "morning", "name": "Good Morning It's Such A Beautiful Day – Super Simple Songs", "id": "K53J44ioDxI", "title": "Good Morning It's Such A Beautiful Day | Have A Great Day | Happy Song | Super Simple Songs", "seconds": 110},
  {"lang": "en", "category": "morning", "name": "Good Morning Song – The Singing Walrus", "id": "CuI_p7a9VGs", "title": "Good Morning Song for Kids (with lyrics) | The Singing Walrus", "seconds": 156},
  {"lang": "en", "category": "morning", "name": "The Wheels On The Bus – Super Simple Songs", "id": "9UasekNr8KI", "title": "The Wheels On The Bus | @SuperSimpleSongs Nursery Rhymes & Kids Songs | Super Simple Songs", "seconds": 156},
  {"lang": "en", "category": "morning", "name": "If You're Happy And You Know It – Super Simple Songs", "id": "M6LoRZsHMSs", "title": "If You’re Happy And You Know It | Kids Songs | Super Simple Songs", "seconds": 97},
  {"lang": "en", "category": "morning", "name": "Head Shoulders Knees And Toes – Super Simple Songs", "id": "RuqvGiZi0qg", "title": "Head Shoulders Knees And Toes | Noodle & Pals | Super Simple Songs", "seconds": 105},
  {"lang": "en", "category": "morning", "name": "Hokey Pokey – The Wiggles", "id": "Zh2PalZFs0g", "title": "Hokey Pokey 🕺 Party Songs 🥳 Dancing Songs 💃 Singalong Songs for Kids 🎙️ The Wiggles", "seconds": 230},
  {"lang": "en", "category": "morning", "name": "Walking Walking – Super Simple Songs", "id": "fPMjnlTEZwU", "title": "Walking Walking | featuring Noodle & Pals | Super Simple Songs", "seconds": 111},
  {"lang": "en", "category": "morning", "name": "Shake Your Sillies Out – The Learning Station", "id": "NwT5oX_mqS0", "title": "Shake Your Sillies Out ♫ Brain Breaks Songs for Kids ♫ Kids Action Songs by The Learning Station", "seconds": 189},
  {"lang": "en", "category": "baby", "name": "Old MacDonald Had A Farm – Super Simple Songs", "id": "_6HzoUcx3eo", "title": "Old MacDonald Had A Farm | Nursery Rhymes | Super Simple Songs", "seconds": 197},
  {"lang": "en", "category": "baby", "name": "Baa Baa Black Sheep – Cocomelon", "id": "MR5XSOdjKMA", "title": "Baa Baa Black Sheep | @CoComelon Nursery Rhymes & Kids Songs", "seconds": 165},
  {"lang": "en", "category": "baby", "name": "The Itsy Bitsy Spider – Super Simple Songs", "id": "bne3Ix_tJL8", "title": "The Eensy Weensy Spider | Kids Songs and Nursery Rhymes | Super Simple Songs", "seconds": 143},
  {"lang": "en", "category": "baby", "name": "Five Little Ducks – Super Simple Songs", "id": "pZw9veQ76fo", "title": "Five Little Ducks | Kids Songs | Super Simple Songs", "seconds": 174},
  {"lang": "en", "category": "baby", "name": "The Alphabet Song – Super Simple Songs", "id": "vD98OvvDNEs", "title": "The Alphabet Song | Kids Songs | Super Simple Songs", "seconds": 184},
  {"lang": "en", "category": "baby", "name": "Humpty Dumpty – Little Baby Bum", "id": "rgNJP1p6RJM", "title": "Humpty Dumpty | Part 1 | Nursery Rhymes | By LittleBabyBum! | ABCs and 123s", "seconds": 111},
  {"lang": "en", "category": "baby", "name": "Mary Had a Little Lamb – Mother Goose Club", "id": "7tDcw3ozuCY", "title": "Mary Had a Little Lamb | MUFFIN MAN FRIENDS | Mother Goose Club Playhouse Kids Video", "seconds": 119},
  {"lang": "ru", "category": "sleep", "name": "Спят усталые игрушки – Спокойной ночи, малыши!", "id": "-97vgdIk6-g", "title": "Песня \"Спят усталые игрушки\". Из \"Спокойной ночи, малыши!\" (1986)", "seconds": 117},
  {"lang": "ru", "category": "sleep", "name": "Спи, моя радость, усни – Елена Камбурова", "id": "j_mzjJ8MWME", "title": "Спокойной ночи, малыши! Песня \"Спи, моя радость, усни\". Поёт Елена Камбурова (1991)", "seconds": 75},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная медведицы – Аида Ведищева", "id": "lrcc4pd7CxA", "title": "Колыбельная медведицы (Из м/ф \"Умка\")", "seconds": 122},
  {"lang": "ru", "category": "sleep", "name": "Баю-баюшки-баю – Бурёнка Даша", "id": "mzDfGCAPj7w", "title": "Бурёнка Даша. Баю-баюшки-баю | Песни для детей", "seconds": 135},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная – Кукутики", "id": "2rHP57_W2vw", "title": "КОЛЫБЕЛЬНАЯ - КУКУТИКИ - песенка мультик для детей малышей lullaby song for kids", "seconds": 350},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная «Звёздочка» – Кукутики", "id": "kCv1cE1fkZY", "title": "КОЛЫБЕЛЬНАЯ песня Звёздочка - КУКУТИКИ - Баю бай песенка мультик музыка для сна", "seconds": 188},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная «Совушка» – Синий трактор", "id": "h8_jYH6PfcU", "title": "КОЛЫБЕЛЬНАЯ - Совушка - Песенка мультик для детей малышей про животных", "seconds": 527},
  {"lang": "ru", "category": "sleep", "name": "Мир Снов – Мир Томми и Молли", "id": "3FrsfGkh_5w", "title": "🌙 Мир Снов | Спокойной ночи, крошка! Волшебная колыбельная песня для сна | Колыбельные Томми и Молли", "seconds": 169},
  {"lang": "ru", "category": "sleep", "name": "Серый кот зовёт в сны – Мир Томми и Молли", "id": "g_YbS4isYn0", "title": "💤 Серый кот зовёт в сны | ОЙ ЛЮЛИ ЛЮЛИ | Красивая Русская Колыбельная Песня | Мир Томми и Молли", "seconds": 142},
  {"lang": "ru", "category": "sleep", "name": "Баю-баюшки-баю, не ложися на краю, Придет… – Мир Томми и Молли", "id": "mBQXFTqzPK4", "title": "🌙 Баю-баюшки-баю, не ложися на краю, Придет серенький волчок | Русская народная колыбельная песня", "seconds": 137},
  {"lang": "ru", "category": "sleep", "name": "Малыш не спит? – Мир Томми и Молли", "id": "hwj098mVewA", "title": "😴 Малыш не спит? Нежная колыбельная за 3 минуты | Лучшая Русская фольклорная песня на ночь для детей", "seconds": 167},
  {"lang": "ru", "category": "sleep", "name": "Ребенок засыпает СРАЗУ! – Мир Томми и Молли", "id": "sUNx2OWgVmk", "title": "🌙 Ребенок засыпает СРАЗУ! Попробуйте эту русскую колыбельную перед сном", "seconds": 200},
  {"lang": "ru", "category": "sleep", "name": "Мир Снов 2 – Мир Томми и Молли", "id": "-VH3jZo9wGg", "title": "🌙 Мир Снов 2 | Малыш уснёт быстро, без слёз и капризов | Волшебная колыбельная песня для сна", "seconds": 168},
  {"lang": "ru", "category": "sleep", "name": "Спят даже Непоседы! – Мир Томми и Молли", "id": "1z71-AbrED4", "title": "🌜 Спят даже Непоседы! Нежная Колыбельная Песня для сна малышей и новорождённых | Музыка для Сна", "seconds": 203},
  {"lang": "ru", "category": "sleep", "name": "Мир Снов 3 – Мир Томми и Молли", "id": "00IRoBTrFeY", "title": "🌙 Мир Снов 3 | Спокойной ночи, крошка! Новая волшебная колыбельная для сна | Томми и Молли", "seconds": 206},
  {"lang": "ru", "category": "sleep", "name": "Спокойной ночи, заюшка – Мир Томми и Молли", "id": "sjL5nxCyOT8", "title": "💤 Спокойной ночи, заюшка | Колыбельная: Баю-Бай - для самых сладких снов | Музыка для сна малыша", "seconds": 223},
  {"lang": "ru", "category": "sleep", "name": "ПОРА БАИНЬКИ! Добрая Бабушкина Колыбельная – Мир Томми и Молли", "id": "0m8gqzEon74", "title": "🌙 ПОРА БАИНЬКИ! Добрая Бабушкина Колыбельная | Малыши засыпают мгновенно | Мир Томми и Молли", "seconds": 197},
  {"lang": "ru", "category": "sleep", "name": "ПОРА СПАТЬ! Расслабляющая Музыка для Сна – Мир Томми и Молли", "id": "-Lw6a1H8nz0", "title": "💤 ПОРА СПАТЬ! Расслабляющая Музыка для Сна — Тихий Час в Лесу | Колыбельные Песни для Крепкого Сна", "seconds": 197},
  {"lang": "ru", "category": "sleep", "name": "Сон приходит тихо-тихо – Мир Томми и Молли", "id": "6x8bYGUjrSk", "title": "💤 Сон приходит тихо-тихо — колыбельная для сна малыша | музыка на ночь | Колыбельные Томми и Молли", "seconds": 230},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная, которую ищут ВСЕ родители – Мир Томми и Молли", "id": "-qqdBczulMk", "title": "😴 Колыбельная, которую ищут ВСЕ родители ♥ Волшебная птица уносит в сон! ♥ Колыбельные Томми и Молли", "seconds": 185},
  {"lang": "ru", "category": "sleep", "name": "Время спать! Нежная засыпайка – Мир Томми и Молли", "id": "c11SOMrnetg", "title": "💤 Время спать! Нежная засыпайка: Сны не любят ждать - для сна малыша | Колыбельные Томми и Молли", "seconds": 177},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная для вашей принцессы! – Мир Томми и Молли", "id": "rZc_bPe5VNk", "title": "🌙 Колыбельная для вашей принцессы! Спи, дочурка, засыпай | Детская песня для сна | Мир Томми и Молли", "seconds": 172},
  {"lang": "ru", "category": "sleep", "name": "Долина Снов – Мир Томми и Молли", "id": "ZKRlljujd_g", "title": "😴 Долина Снов | Самая нежная колыбельная | Песня для Глубокого Сна ребенка | Мир Томми и Молли", "seconds": 181},
  {"lang": "ru", "category": "sleep", "name": "Спокойная колыбельная – Мир Томми и Молли", "id": "PNPjAfVvFZQ", "title": "😴 Спокойная колыбельная — дети уснут за минуты, без слёз и без капризов", "seconds": 214},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная на ночь – Мир Томми и Молли", "id": "PWyisaaul9c", "title": "😴 Колыбельная на ночь — малыш засыпает быстро, без слёз и капризов", "seconds": 125},
  {"lang": "ru", "category": "sleep", "name": "Волшебная Русская Колыбельная, которая… – Мир Томми и Молли", "id": "24w9jp4A5Yo", "title": "🌙 Волшебная Русская Колыбельная, которая Убаюкает Любого Малыша | Музыка для Сна | Мир Томми и Молли", "seconds": 237},
  {"lang": "ru", "category": "sleep", "name": "Идеальная колыбельная песня на ночь! – Мир Томми и Молли", "id": "6SyDQiSodjc", "title": "🌙 Идеальная колыбельная песня на ночь! Люли Люли, Баю Бай для сна малышей | Мир Томми и Молли", "seconds": 185},
  {"lang": "ru", "category": "sleep", "name": "Мамина любовь на родном языке – Мир Томми и Молли", "id": "H9jZu6v4N04", "title": "🌙 Мамина любовь на родном языке: Спи моя девочка | Русская колыбельная песня | Мир Томми и Молли", "seconds": 254},
  {"lang": "ru", "category": "sleep", "name": "Спи сладко! Волшебная колыбельная с Томми… – Мир Томми и Молли", "id": "uy6E-S7zw0o", "title": "💤 Спи сладко! Волшебная колыбельная с Томми и Молли | Музыка для сна малышей про Замок Сна", "seconds": 293},
  {"lang": "ru", "category": "sleep", "name": "Сказочная колыбельная «Маленькой рыбке» – Мир Томми и Молли", "id": "2EMbU1kP3Q4", "title": "🌌 Сказочная колыбельная «Маленькой рыбке» — путешествие в нежный сон | Колыбельные Томми и Молли", "seconds": 206},
  {"lang": "ru", "category": "sleep", "name": "МГНОВЕННО УСЫПЛЯЕТ! – Мир Томми и Молли", "id": "HHzo2CWRjpk", "title": "💤 МГНОВЕННО УСЫПЛЯЕТ! Колыбельная для глубокого сна малышей | Колыбельные Томми и Молли", "seconds": 232},
  {"lang": "ru", "category": "sleep", "name": "Сыночек уснёт за 5 минут! – Мир Томми и Молли", "id": "v2EMlJ5uXHg", "title": "🌙 Сыночек уснёт за 5 минут! Убаюкивающая мелодия для крепкого сна без слёз", "seconds": 307},
  {"lang": "ru", "category": "sleep", "name": "Волшебный сон! Песня на ночь для детей – Мир Томми и Молли", "id": "wBmtRg3xGjo", "title": "💤 Волшебный сон! Песня на ночь для детей | Тихая колыбельная", "seconds": 251},
  {"lang": "ru", "category": "sleep", "name": "Мамина колыбельная – Мир Томми и Молли", "id": "jkZiujERukM", "title": "👩‍👧‍👦Мамина колыбельная — лучшая песня для сна малыша ♥ Сон за 1 минуту ♥ Колыбельные Томми и Молли", "seconds": 171},
  {"lang": "ru", "category": "sleep", "name": "Магия сладких снов! – Мир Томми и Молли", "id": "liZN6GC6PKM", "title": "🌙 Магия сладких снов! Волшебный Караван: нежная колыбельная песня для сна | Мир Томми и Молли", "seconds": 187},
  {"lang": "ru", "category": "sleep", "name": "Волшебные сны начинаются здесь! – Мир Томми и Молли", "id": "dWWnPe-hdjc", "title": "🌙 Волшебные сны начинаются здесь! Мир Сказочного Сна | Колыбельная для детей | Мир Томми и Молли", "seconds": 207},
  {"lang": "ru", "category": "sleep", "name": "МАМИНО СЕРДЕЧКО – Мир Томми и Молли", "id": "P05bAqma6Ng", "title": "❤️ МАМИНО СЕРДЕЧКО | Колыбельная для Глубокого Сна | Успокаивающая Песня Сна для Дочки", "seconds": 230},
  {"lang": "ru", "category": "sleep", "name": "Волшебная музыка для сна – Мир Томми и Молли", "id": "PMWhH_nTq20", "title": "🌙 Волшебная музыка для сна: Колыбельная для самых любимых | Баю-Бай, Спать пора | Мир Томми и Молли", "seconds": 189},
  {"lang": "ru", "category": "sleep", "name": "Лучшая Колыбельная для Девочек 2026 – Мир Томми и Молли", "id": "IQ0f10ib4k8", "title": "💖 Лучшая Колыбельная для Девочек 2026 | Крепкий Сон без Слёз ∙ Сладкие Сны", "seconds": 220},
  {"lang": "ru", "category": "sleep", "name": "Авторская колыбельная – Мир Томми и Молли", "id": "3mQaN0cou7k", "title": "💤 Авторская колыбельная | Ваш ребёнок полюбит эти ноты! Засыпание гарантировано | Мир Томми и Молли", "seconds": 180},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная для доченьки, дарящая сказку – Мир Томми и Молли", "id": "5Ms--FDFwI4", "title": "🌙 Колыбельная для доченьки, дарящая сказку: Красивая песня перед сном | Мир Томми и Молли", "seconds": 180},
  {"lang": "ru", "category": "sleep", "name": "Ребенок не спит и плачет? – Мир Томми и Молли", "id": "1eTQyns84Dk", "title": "😴 Ребенок не спит и плачет? Русская колыбельная песня | Песня для сна детей | Спи сладко малыш", "seconds": 265},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная самых красивых снов – Мир Томми и Молли", "id": "6TkzY_NDYlY", "title": "🌙 Колыбельная самых красивых снов: Спи моя девочка | Песни для сна девочкам | Мир Томми и Молли", "seconds": 226},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная с чудного острова! – Мир Томми и Молли", "id": "YfUf9__eKM0", "title": "😴 Колыбельная с чудного острова! Добрая колыбельная, лучшая песня для сна | Мир Томми и Молли", "seconds": 189},
  {"lang": "ru", "category": "sleep", "name": "Спасение от капризов! – Мир Томми и Молли", "id": "orpVyaptVy8", "title": "😴 Спасение от капризов! Спи, моя радость: Колыбельная песня для крепких снов | Мир Томми и Молли", "seconds": 163},
  {"lang": "ru", "category": "sleep", "name": "Самая нежная колыбельная для мальчика – Мир Томми и Молли", "id": "Co50b0T7kxE", "title": "🌙 Самая нежная колыбельная для мальчика | Спи, мой мальчик, сладко, сладко | Мир Томми и Молли", "seconds": 225},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная лунного кораблика – Мир Томми и Молли", "id": "DXlVsiRdQec", "title": "😴 Колыбельная лунного кораблика: Игрушки оживают! Колыбельная песня для детей | Мир Томми и Молли", "seconds": 209},
  {"lang": "ru", "category": "sleep", "name": "Детская колыбельная на русском – Мир Томми и Молли", "id": "oW_hZzEWo8E", "title": "🌙 Детская колыбельная на русском | Песенка для глубокого сна! Томми и Молли в Мире Снов", "seconds": 233},
  {"lang": "ru", "category": "sleep", "name": "Ребёнок не спит? – Мир Томми и Молли", "id": "thhhWiMvqSk", "title": "😴 Ребёнок не спит? Включи «Спи мой Воробушек» — уснёт быстро, без слёз и капризов", "seconds": 240},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная песня «Спи, моя радость, усни» – Мир Томми и Молли", "id": "XOFTyJssNEw", "title": "💤 Колыбельная песня «Спи, моя радость, усни» — классика быстрого детского засыпания", "seconds": 212},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная для зайки – Мир Томми и Молли", "id": "nwm4G_s7U7E", "title": "Колыбельная для зайки ♥ Колыбельная для Быстрого Засыпания ♥ Колыбельные Томми и Молли", "seconds": 203},
  {"lang": "ru", "category": "sleep", "name": "Спит как ангелочек – Мир Томми и Молли", "id": "jYBfz-Dhz4I", "title": "🌙 Спит как ангелочек | Колыбельная песня для девочки | Русская песня для сна | Мир Томми и Молли", "seconds": 167},
  {"lang": "ru", "category": "sleep", "name": "БАЮШКИ БАЮ – Мир Томми и Молли", "id": "d6_fYN8A3FY", "title": "😴 БАЮШКИ БАЮ — включи, и малыш уснёт за 1 минуту | лучшая колыбельная на ночь", "seconds": 184},
  {"lang": "ru", "category": "sleep", "name": "Колыбельная для сна – Мир Томми и Молли", "id": "0rj2j6Kcl8s", "title": "😴 Колыбельная для сна — ребёнок уснёт быстро, без слёз и капризов", "seconds": 163},
  {"lang": "ru", "category": "sleep", "name": "ЭТО ХИТ ГОДА! – Мир Томми и Молли", "id": "qCbJ2L0AFhQ", "title": "💤 ЭТО ХИТ ГОДА! Колыбельная песня для Принцессы | Малышка уснёт за 3 минуты, без слёз и капризов", "seconds": 179},
  {"lang": "ru", "category": "sleep", "name": "Идеально для сладких снов! – Мир Томми и Молли", "id": "Ubpyxb_wKtI", "title": "😴 Идеально для сладких снов! Нежная колыбельная для девочки, песня для сна новорожденных", "seconds": 199},
  {"lang": "ru", "category": "morning", "name": "Зарядка – Бурёнка Даша", "id": "jU1zXua1DSY", "title": "Бурёнка Даша. Зарядка | Песни для детей", "seconds": 134},
  {"lang": "ru", "category": "morning", "name": "Зарядка – Кукутики", "id": "7ELMG_9fVeY", "title": "КУКУТИКИ - ЗАРЯДКА - Развивающая полезная песенка мультик для детей малышей", "seconds": 139},
  {"lang": "ru", "category": "morning", "name": "Делай так – Кукутики", "id": "84U7Xp22qIk", "title": "ДЕЛАЙ ТАК - КУКУТИКИ - Развивающая обучающая детская песенка мультик для малышей про зарядку и звуки", "seconds": 190},
  {"lang": "ru", "category": "morning", "name": "Зарядка – Синий трактор", "id": "j4w_ISqdsvY", "title": "Синий трактор представляет | Зарядка | Мультики для детей про машинки", "seconds": 268},
  {"lang": "ru", "category": "morning", "name": "Зарядка – Цветняшки", "id": "ESv44pwl0Xk", "title": "Зарядка — Новая песня Лисёнка Айяяй — Цветняшки — Весёлая песенка и мультик для детей", "seconds": 106},
  {"lang": "ru", "category": "morning", "name": "Солнышко лучистое – Наше всё!", "id": "P7E85_doSYw", "title": "Солнышко лучистое. Мульт-песенка, видео для детей. Наше всё!", "seconds": 107},
  {"lang": "ru", "category": "morning", "name": "Если весело живётся, делай так – Наше всё!", "id": "loq3q6AH25g", "title": "Если весело живется, делай так! Развивающий мультфильм для детей. Наше всё!", "seconds": 181},
  {"lang": "ru", "category": "morning", "name": "Танец маленьких утят – Наше всё!", "id": "hroHApWK578", "title": "Танец маленьких утят. Мультик / Duck dance song. Наше_всё!", "seconds": 169},
  {"lang": "ru", "category": "baby", "name": "В траве сидел кузнечик – Наше всё!", "id": "IFU6Ty3so-c", "title": "В траве сидел кузнечик. Мульт-песенка с хорошим концом. Видео для детей. Наше всё!", "seconds": 93},
  {"lang": "ru", "category": "baby", "name": "Антошка – Союзмультфильм", "id": "D_lJCZ9cIS0", "title": "Антошка, Антошка! Пойдем копать картошку! Союзмультфильм, 1969 г.", "seconds": 143},
  {"lang": "ru", "category": "baby", "name": "Улыбка – Крошка Енот", "id": "OH1d8RR4wlA", "title": "Песня \"Улыбка\" из мультфильма \"Крошка Енот\". Композитор Владимир Шаинский (1975)", "seconds": 161},
  {"lang": "ru", "category": "baby", "name": "Песенка мамонтёнка", "id": "T967sIrSyVE", "title": "Песенка мамонтенка из мультфильма \"Мама для мамонтенка\" (1981)", "seconds": 82},
  {"lang": "ru", "category": "baby", "name": "Голубой вагон", "id": "LgJ9CNjCReg", "title": "Голубой вагон", "seconds": 98},
  {"lang": "ru", "category": "baby", "name": "Песенка крокодила Гены", "id": "TTZ-IB33oYA", "title": "Песенка крокодила Гены (из м/ф \"Чебурашка\")", "seconds": 84},
  {"lang": "ru", "category": "baby", "name": "Жили у бабуси два весёлых гуся", "id": "d9C0U-moNNc", "title": "Жили у бабуси два веселых гуся, Союзмультфильм, 1970 г.- Веселая карусель", "seconds": 173},
  {"lang": "ru", "category": "baby", "name": "Паровозик – Кукутики", "id": "CDU3mD83tlw", "title": "КУКУТИКИ - ПАРОВОЗИК развивающая песня мультик для детей про поезд вагоны трактор машинки животных", "seconds": 288},
  {"lang": "ru", "category": "baby", "name": "Синий трактор – По полям", "id": "glbMish1e1o", "title": "Синий Трактор - Что ты делал Синий трактор и По полям - Песенки для детей", "seconds": 437},
  {"lang": "any", "category": "calm", "name": "Music Box Lullabies", "id": "ZqMN0g5gi2I", "title": "Baby's Music Box Lullabies - Collection of soothing nursery lullaby music for infants", "seconds": 1442},
  {"lang": "any", "category": "calm", "name": "Twinkle Twinkle – piano lullaby", "id": "dUXvkLajeo8", "title": "Twinkle Twinkle Little Star | Bedtime Lullaby | Piano Music | Super Simple Songs", "seconds": 639},
  {"lang": "any", "category": "calm", "name": "Hush Little Baby – piano lullaby", "id": "OheHnFixwVk", "title": "Hush Little Baby | Bedtime Lullaby | Piano Music | Super Simple Songs", "seconds": 619},
  {"lang": "any", "category": "calm", "name": "Brahms' Lullaby – music box (1 h)", "id": "6h-Uvppr7e0", "title": "Brahms' Lullaby Music Box- 1 Hour Loop-", "seconds": 3590},
  {"lang": "any", "category": "calm", "name": "Mozart & Brahms lullabies", "id": "RORK-joDInU", "title": "Mozart & Brahms Lullabies 💕 Sleep Instantly in 3 Minutes😴 Baby Sleep Music 🎶", "seconds": 1971},
  {"lang": "any", "category": "calm", "name": "Brahms' Lullaby – instrumental (1 h)", "id": "3fKKkIZ_3jM", "title": "Brahms Lullaby | 1 Hour of Calm Instrumental Music for Sleep", "seconds": 3648},
  {"lang": "any", "category": "calm", "name": "Brahms' Lullaby – soothing (1 h)", "id": "iXC3dxZw-2A", "title": "1 HOUR Brahms Lullaby ♫♫♫ Soothing Music For Babies To Go To Sleep", "seconds": 3763},
  {"lang": "any", "category": "noise", "name": "White noise (1 h)", "id": "lzmSKX5TF3g", "title": "White Noise 1 Hour Long", "seconds": 3632},
  {"lang": "any", "category": "noise", "name": "White noise (3 h)", "id": "2y6zdAbN9o8", "title": "White Noise 3 Hour Long", "seconds": 10828},
  {"lang": "any", "category": "noise", "name": "Pink noise (1 h)", "id": "BqGoN40VPhE", "title": "Pink Noise for Baby Sleep (1 Hour)", "seconds": 3600},
  {"lang": "any", "category": "noise", "name": "Brown noise (1 h)", "id": "MT0Ta_Qldrs", "title": "Deep Layered Brown Noise ( 1 Hour )", "seconds": 3601},
  {"lang": "any", "category": "noise", "name": "Womb sounds (1 h)", "id": "AQMMgDB3ZEw", "title": "60 Minutes Womb Sounds (Gets Baby to Sleep Fast! Calms Crying Babies & Colic)", "seconds": 3601},
  {"lang": "any", "category": "noise", "name": "Shhh & white noise (1 h)", "id": "FEFzYY8bmw0", "title": "Shhh Sound & White Noise 🌛 to Put a Baby to Sleep the whole night 💤 Hushing Baby", "seconds": 3601},
  {"lang": "any", "category": "noise", "name": "Gentle rain (1 h)", "id": "ox_zQAYaDmE", "title": "1 Hour of Relaxing Smooth Rain Sounds to Fall Asleep", "seconds": 3600},
  {"lang": "any", "category": "noise", "name": "Ocean waves (3 h)", "id": "Tv8wcOn_LpA", "title": "3 Hour Ocean Waves Sounds", "seconds": 10800},
];
// END CUBOAI_SONG_COLLECTIONS

const CUBOAI_SONG_STYLES = [
  { key: 'sleep', icon: 'mdi:weather-night', label: { he: 'שינה', en: 'Sleep', ru: 'Сон', de: 'Schlafen' } },
  { key: 'morning', icon: 'mdi:weather-sunny', label: { he: 'בוקר ופעילות', en: 'Morning & play', ru: 'Утро и игры', de: 'Morgen & Spielen' } },
  { key: 'baby', icon: 'mdi:baby-face-outline', label: { he: 'שירי תינוקות', en: 'Baby songs', ru: 'Детские песни', de: 'Babylieder' } },
  { key: 'calm', icon: 'mdi:piano', label: { he: 'מוזיקה רגועה', en: 'Calm music', ru: 'Спокойная музыка', de: 'Ruhige Musik' } },
  { key: 'noise', icon: 'mdi:waves', label: { he: 'רעש לבן וטבע', en: 'White noise', ru: 'Белый шум', de: 'Weißes Rauschen' } },
];

const CUBOAI_SONG_LANGS = [
  { key: 'all', label: { he: 'הכול', en: 'All', ru: 'Все', de: 'Alle' } },
  { key: 'he', label: { he: 'עברית', en: 'Hebrew', ru: 'Иврит', de: 'Hebräisch' } },
  { key: 'en', label: { he: 'אנגלית', en: 'English', ru: 'Английский', de: 'Englisch' } },
  { key: 'ru', label: { he: 'רוסית', en: 'Russian', ru: 'Русский', de: 'Russisch' } },
];

// The UI language for the collection labels: Hebrew, Russian, German, else English.
function cuboaiUiLang(hass) {
  const l = String((hass && (hass.locale && hass.locale.language || hass.language)) || 'en').toLowerCase();
  return l.startsWith('he') || l.startsWith('iw') ? 'he' : l.startsWith('ru') ? 'ru' : /^de\b/.test(l) ? 'de' : 'en';
}

// Songs of one style, in one language ('all' = every language), matching a search text.
// Instrumental songs (lang 'any') show under every language.
function cuboaiCollectionSongs(list, style, lang, query) {
  const q = String(query || '').trim().toLowerCase();
  return (list || []).filter(s =>
    s.category === style &&
    (lang === 'all' || s.lang === lang || s.lang === 'any') &&
    (!q || String(s.name).toLowerCase().includes(q))
  );
}

// Card options for the collections (all optional; YAML or the visual editor):
//   show_song_collections: false        hide the whole section
//   song_languages: [he, ru]            which sung languages to offer (default: all three;
//                                       instrumental songs always show)
//   song_styles: [sleep, calm, noise]   which styles to offer (default: all five)
//   default_song_style: sleep           the style shown first
//   default_song_language: he           the language shown first ('all' = every allowed one)
// A list may also be a comma-separated string. Unknown values are ignored; an empty style
// list hides the section.
function cuboaiCollectionConfig(config) {
  const c = config || {};
  const list = (v, known) => {
    if (v === undefined || v === null || v === '' || v === 'all') return known.slice();
    const arr = Array.isArray(v) ? v : String(v).split(',');
    const want = arr.map(x => String(x).trim().toLowerCase());
    return known.filter(k => want.includes(k));
  };
  const styles = list(c.song_styles, CUBOAI_SONG_STYLES.map(s => s.key));
  const langs = list(c.song_languages, CUBOAI_SONG_LANGS.map(l => l.key).filter(k => k !== 'all'));
  const show = c.show_song_collections !== false && c.show_song_collections !== 'false' && styles.length > 0;
  const ds = String(c.default_song_style || '').toLowerCase();
  const dl = String(c.default_song_language || '').toLowerCase();
  return {
    show,
    styles,
    langs,
    defaultStyle: styles.includes(ds) ? ds : styles[0],
    defaultLang: langs.length === 1 ? langs[0] : (langs.includes(dl) ? dl : 'all'),
  };
}

// Songs allowed by the card options, for one style and one language chip.
function cuboaiVisibleSongs(list, cfg, style, lang, query) {
  if (!cfg.show || !cfg.styles.includes(style)) return [];
  return cuboaiCollectionSongs(list, style, lang, query)
    .filter(s => s.lang === 'any' || cfg.langs.includes(s.lang));
}

function cuboaiYoutubeUrl(id) {
  return `https://www.youtube.com/watch?v=${id}`;
}

// Where the speaker is in the playing song, in seconds, or null when it does not say (a
// lullaby, a song whose length is unknown). HA's media_position is as of
// media_position_updated_at, so the time since then is added while it plays.
function cuboaiSpeakerPosition(attrs, nowMs) {
  const a = attrs || {};
  const pos = Number(a.media_position), dur = Number(a.media_duration);
  if (a.media_position == null || a.media_duration == null || !isFinite(pos) || !(dur > 0)) return null;
  const at = Date.parse(a.media_position_updated_at || '');
  const live = isFinite(at) ? pos + Math.max(0, (nowMs - at) / 1000) : pos;
  return Math.min(dur, Math.max(0, live));
}

// The point a -15 / +15 s press asks for: never before the start, never past 1 s before the
// end (the song plays out and the next one follows). null when there is nothing to seek in.
function cuboaiSeekTarget(attrs, nowMs, delta) {
  const pos = cuboaiSpeakerPosition(attrs, nowMs);
  if (pos == null) return null;
  const dur = Number(attrs.media_duration);
  return Math.round(Math.min(Math.max(0, dur - 1), Math.max(0, pos + delta)) * 10) / 10;
}

function cuboaiFmtTime(secs) {
  const t = Math.max(0, Math.floor(Number(secs) || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

// Which volume the slider under Now Playing moves. Music reaches the camera two ways, each with
// its own volume: a lullaby the camera plays itself (the Lullaby entity: the camera's own
// level), or a song streamed through the talk channel (the Speaker entity: a gain applied when
// the song is encoded). A playing lullaby wins, as it does for the Now Playing title. percent
// is null when the entity does not report a level. null when there is nothing to control.
function cuboaiVolumeTarget(speakerId, speakerState, lullabyId, lullabyState) {
  const lullaby = !!(lullabyId && lullabyState && lullabyState.state === 'playing');
  const entityId = lullaby ? lullabyId : speakerId;
  const st = lullaby ? lullabyState : speakerState;
  if (!entityId || !st) return null;
  const raw = (st.attributes || {}).volume_level;
  const v = Number(raw);
  const percent = raw == null || !isFinite(v) ? null : Math.round(Math.min(1, Math.max(0, v)) * 100);
  return { entity_id: entityId, kind: lullaby ? 'lullaby' : 'stream', percent };
}

// The collection song's name for a playing URL (any YouTube form), for "Now Playing".
function cuboaiCollectionSongName(url, list = CUBOAI_SONG_COLLECTIONS) {
  const m = String(url || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([0-9A-Za-z_-]{11})/);
  if (!m) return null;
  const song = list.find(s => s.id === m[1]);
  return song ? song.name : null;
}

// Where the playing song came from ("Play all" of a collection view, or a saved playlist),
// for the line under Now Playing. The card stores the list it sent (now_source in the shared
// settings) because the speaker keeps its queue to itself. null when the playing song is not
// in that list (something else was played since).
function cuboaiNowSourceInfo(src, activeUrl, ui, nameOf = cuboaiCollectionSongName) {
  if (!src || !Array.isArray(src.urls) || !src.urls.length || !activeUrl) return null;
  const vid = (u) => (String(u).match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([0-9A-Za-z_-]{11})/) || [])[1] || String(u);
  const ids = src.urls.map(vid);
  const i = ids.indexOf(vid(activeUrl));
  if (i < 0) return null;
  let label = src.name || '';
  if (src.kind === 'collection') {
    const st = CUBOAI_SONG_STYLES.find(s => s.key === src.style);
    const lg = CUBOAI_SONG_LANGS.find(l => l.key === src.lang);
    label = [st && st.label[ui], lg && lg.label[ui]].filter(Boolean).join(' · ');
  }
  const next = src.urls.slice(i + 1, i + 4).map(u => nameOf(u) || u);
  return { label, pos: i + 1, total: src.urls.length, next };
}

function cuboaiNowSourceText(info, ui) {
  if (!info) return '';
  const w = {
    he: { from: 'מתוך', song: 'שיר', of: 'מתוך', next: 'הבא' },
    en: { from: 'From', song: 'song', of: 'of', next: 'Next' },
    ru: { from: 'Из', song: 'песня', of: 'из', next: 'Далее' },
    de: { from: 'Aus', song: 'Lied', of: 'von', next: 'Danach' },
  }[ui] || { from: 'From', song: 'song', of: 'of', next: 'Next' };
  let s = `${w.from}: ${info.label} · ${w.song} ${info.pos} ${w.of} ${info.total}`;
  if (info.next.length) s += ` — ${w.next}: ${info.next.join(', ')}`;
  return s;
}

// A YouTube or Spotify playlist link (Spotify albums too), as the server's playlists.py reads it:
// { source, id, url (the list's own link, no tracking parameters) } or null for a song link.
function cuboaiPlaylistRef(url) {
  const s = String(url || '').trim();
  const sp = s.match(/^https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]{22})(?:[/?#]|$)/);
  if (sp) return { source: 'spotify', id: sp[2], url: `https://open.spotify.com/${sp[1]}/${sp[2]}` };
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(u.hostname.toLowerCase())) return null;
  const list = u.searchParams.get('list') || '';
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(list)) return null;
  return { source: 'youtube', id: list, url: `https://www.youtube.com/playlist?list=${list}` };
}

// Text for an HTML template (element text or a quoted attribute). Song and playlist names, links
// and "added by" come from users and from YouTube/Spotify, so they never go into innerHTML raw.
function cuboaiEsc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Add a playlist to the library in one of two ways, and optionally to a saved playlist too:
//   mode 'whole': ONE library item, the list's own link (played, the speaker expands it into
//                 its songs, so it follows the list as it changes);
//   mode 'songs': each song as its own library item (songs already there are not added twice).
// target: '' = library only, '__new__' = a new saved playlist named after the list, else the id
// of a saved playlist. Returns new copies of songs/playlists plus counts; changes nothing given.
function cuboaiAddPlaylist(mode, list, name, songs, playlists, target, who, now = Date.now()) {
  const lib = (songs || []).map(s => Object.assign({}, s));
  const pls = (playlists || []).map(p => Object.assign({}, p, { songs: (p.songs || []).slice() }));
  const category = list.source === 'spotify' ? 'Spotify' : 'YouTube';
  const have = new Set(lib.map(s => s && s.url));
  const entries = mode === 'songs'
    ? (list.tracks || []).map(t => ({ name: t.name, url: t.url }))
    : [{ name: name || list.name || list.url, url: list.url, isPlaylist: true }];
  let added = 0;
  for (const e of entries) {
    if (have.has(e.url)) continue;
    have.add(e.url);
    lib.push(Object.assign({ category, custom: true, inPlaylist: false, addedBy: who || 'System' }, e));
    added += 1;
  }
  let pl = null;
  if (target === '__new__') {
    pl = { id: String(now), name: name || list.name || 'Playlist', songs: [], addedBy: who || 'System' };
    pls.push(pl);
  } else if (target) {
    pl = pls.find(p => p.id === target) || null;
  }
  if (pl) entries.forEach(e => pl.songs.push(e.url));
  return { songs: lib, playlists: pls, added, inPlaylist: pl ? entries.length : 0, playlistName: pl ? pl.name : '' };
}

// "Play all" for the songs a collection view shows: one play_media per song, the first
// replaces what is playing and the rest queue behind it (same as a saved playlist's play).
// Shuffle follows the card's Shuffle button; Repeat and Play time stay with the speaker.
function cuboaiPlayAllCalls(entityId, urls, shuffle, random = Math.random) {
  let list = [...urls];
  if (shuffle) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return list.map((url, i) => ({
    entity_id: entityId,
    media_content_id: url,
    media_content_type: 'music',
    enqueue: i === 0 ? 'replace' : 'add',
  }));
}

function cuboaiFindCameraState(hass, deviceId) {
  if (!hass || !hass.states) return null;
  const shaped = [];
  for (const entityId in hass.states) {
    if (!entityId.startsWith('camera.')) continue;
    const state = hass.states[entityId];
    const attrs = (state && state.attributes) || {};
    // The attribute pair IS the CuboAI camera signature.
    if (attrs.device_id === undefined || attrs.rtsp_port === undefined) continue;
    if (deviceId && (attrs.device_id === deviceId || attrs.uid === deviceId)) {
      return { entityId, state };
    }
    shaped.push({ entityId, state });
  }
  // Unpinned card, or a device_id matching nothing: only safe when there is
  // exactly one CuboAI camera. The old code took the first arbitrary match,
  // which shows the wrong baby on multi-camera setups.
  return shaped.length === 1 ? shaped[0] : null;
}

// The device_id of a camera cuboaiFindCameraState returned, else null.
function cuboaiCameraDeviceId(found) {
  const attrs = (found && found.state && found.state.attributes) || {};
  return attrs.device_id || null;
}

// The playback entity that belongs to the same camera as the live one.
//
// Matched on attributes, never on the entity id: `dvr` marks it and
// `device_id` pairs it. Issue #89 was this exact mistake made the other way
// round -- a card that tested `entityId.startsWith('camera.cuboai_')` matched
// nothing on installs where the id is `camera.<baby>_recording`, without the
// device's name in front.
function cuboaiFindRecordingState(hass, deviceId) {
  if (!hass || !hass.states) return null;
  const shaped = [];
  for (const entityId in hass.states) {
    if (!entityId.startsWith('camera.')) continue;
    const state = hass.states[entityId];
    const attrs = (state && state.attributes) || {};
    if (attrs.dvr !== true) continue;
    if (deviceId && attrs.device_id === deviceId) return { entityId, state };
    shaped.push({ entityId, state });
  }
  // Same rule as the live camera: an unpinned card is only safe to guess for
  // when there is exactly one, or it shows the wrong baby.
  return shaped.length === 1 ? shaped[0] : null;
}

// What the card's audio setting asks for: sound (true) or silence (false).
// 'unmuted' / 'muted' are fixed; 'remember' takes the shared (cross-device)
// choice first, then this browser's saved one, then silence.
function cuboaiWantUnmuted(mode, sharedMuted, savedMuted) {
  if (mode === 'unmuted') return true;
  if (mode === 'muted') return false;
  if (sharedMuted !== undefined) return !sharedMuted;
  return savedMuted ? savedMuted !== 'true' : false;
}

// The mute state the player starts in, given what the audio setting wants.
// Browsers block UNMUTED autoplay, and a video that can't autoplay leaves
// webrtc-camera with no rendered controls (the speaker button vanished on
// "Always Unmute") — so the card starts muted and brings the sound up on the
// first interaction (the video init). Apple WebKit is the exception: there
// the native speaker owns mute and the card never unmutes by script, so a
// muted start stayed muted whatever the setting said (since v2.4.0). On Apple
// the setting is therefore the STARTING state, as in v2.3.x; if the phone
// refuses sound without a tap, video-rtc falls back to muted by itself.
function cuboaiStartMuted(wantUnmuted, vendor) {
  return String(vendor || '').includes('Apple') ? !wantUnmuted : true;
}

// Picture bridge. When the player swaps its source -- Wi-Fi to mobile data
// (WebRTC dies, MSE starts), a reconnect -- the <video> is black until the new
// stream's first picture: up to the camera's 4 s keyframe interval plus the
// reconnect, which video-rtc may delay by up to 15 s. The card shows the last
// good picture on a canvas over the video instead, with "Reconnecting…" once
// the gap outlasts a blink, until the new source's picture is really on
// screen.
// - Copied about once a second while the video really plays, not at the swap:
//   by then an iPhone may have nothing left to copy. Three triggers, because an
//   iPhone playing WebRTC may not fire timeupdate: presented frames
//   (requestVideoFrameCallback), timeupdate, and a 1 s timer that only copies
//   while currentTime moves. A copy that came out empty (transparent or pure
//   black) never replaces a good one.
// - The ending of a WebRTC stream starts the bridge at once.
// - Held up to CUBOAI_BRIDGE_WAIT_MS while the player has no new source yet,
//   then CUBOAI_BRIDGE_MAX_MS once it has; a copy older than
//   CUBOAI_BRIDGE_STALE_MS is never shown, and a copy let go is not shown again
//   -- a frozen picture cannot pass for live. With no picture, the label alone
//   says what the black is.
// - On an iPhone a new WebRTC stream reports its first frame before it is on
//   screen, so the hide waits for the picture to settle.
// - The card's own switches to and from a recording are not bridged (quiet).
// - A card that is opening (the dashboard was just opened, Home Assistant
//   rebuilt the card, the app came back from the background) is not a
//   reconnect. Its video is covered from the start -- by the picture another
//   card of this camera showed a moment ago, else by the camera's snapshot --
//   inside a box pinned to the camera's shape, so nothing jumps while the
//   player goes from poster to MSE to WebRTC. It says nothing for
//   CUBOAI_BRIDGE_OPEN_LABEL_MS, then "Connecting…". "Reconnecting…" is only
//   for a card whose own picture was on screen. The snapshot cover has one
//   deadline (CUBOAI_BRIDGE_WAIT_MS) that the player's re-dials cannot extend.
// - The player replacing a working source directly with another (MSE first,
//   then WebRTC takes over) is its own upgrade, not a lost stream: held like
//   an opening. A lost stream ends its track or is cleared by the player first.
// Hooks only this element's own src/srcObject; the WebRTC Camera files are
// untouched.
const CUBOAI_BRIDGE_MAX_MS = 8000;         // after the new source is attached
const CUBOAI_BRIDGE_WAIT_MS = 25000;       // until the player attaches one
const CUBOAI_BRIDGE_STALE_MS = 60000;      // an older copy is not shown
const CUBOAI_BRIDGE_LABEL_MS = 600;        // a swap faster than this shows no label
const CUBOAI_BRIDGE_OPEN_LABEL_MS = 4000;  // an opening card says "Connecting…" only after this
const CUBOAI_BRIDGE_SNAP_MS = 1000;        // how often the last good picture is copied
const CUBOAI_BRIDGE_PARK_MS = 60000;       // a detached player's timer stops after this
const CUBOAI_BRIDGE_SETTLE_RTC_MS = 800;   // WebRTC: decoded is not yet on screen (iOS)
const CUBOAI_BRIDGE_SETTLE_MSE_MS = 200;
const CUBOAI_BRIDGE_COPY_W = 960;          // the copy is at most this wide
// A rebuilt card carries on as "reconnecting" only if the old card had been
// live this long, was on the page this recently, and the page did not wake
// this recently (all three: see the handover in cuboaiBridgeGap).
const CUBOAI_BRIDGE_CONT_LIVE_MS = 5000;
const CUBOAI_BRIDGE_CONT_SEEN_MS = 2500;
const CUBOAI_BRIDGE_CONT_WAKE_MS = 10000;
// The last good picture of each camera, kept for the page rather than inside
// one card: after a network change Home Assistant rebuilds a YAML dashboard's
// cards (seen at a Wi-Fi -> 5G switch: a new card, a new empty <video>, black
// while its stream starts). A new card for the same camera starts from the old
// card's picture. Keyed by device id: { canvas, at, wall, st }.
const cuboaiLastPictures = new Map();
// The shape of each camera's picture, so a new card can size its video before
// the first frame. Keyed by device id: { w, h, from: 'video' | 'poster' }.
const cuboaiAspects = new Map();
// How many times the page came back to life (returned from the background, or
// its timers stood still). A card's picture counts as "live" only if it was
// seen since the last wake: the same card resuming after the phone slept is
// opening again, not reconnecting.
let cuboaiPageWakes = 0;
let cuboaiWokeWall = 0;   // when it last woke, by the wall clock
function cuboaiPageWoke() {
  cuboaiPageWakes += 1;
  cuboaiWokeWall = Date.now();
}
// Heard on the window, on the way down to the document (capture), which works
// whether or not the browser lets the event bubble. Nothing is added to the
// document itself: its visibility listeners belong to the microphone, which
// adds and removes its own.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('visibilitychange', () => {
    if (typeof document === 'undefined' || !document.hidden) cuboaiPageWoke();
  }, true);
  window.addEventListener('pageshow', cuboaiPageWoke);
}

// Pin the video's box to the camera's shape. The player gives its <video> no
// size of its own, so the box follows whatever the video has at the moment:
// the poster's shape, then 300x150 (an MSE source with no frame yet), then the
// stream's -- the picture shrinks and grows and everything under it jumps.
// With a plain `aspect-ratio` (not `auto W / H`, which would still follow the
// frameless video) the box has one shape from the start. The shape is
// remembered per camera, in the page and in localStorage; with nothing
// remembered there is no pin (no guess) until the snapshot's size is known.
// The player's own inline width and height are left alone, so a layout with a
// fixed height (fullscreen, panel view) is not affected.
function cuboaiPinPictureBox(video, deviceId, opts) {
  if (!video || !video.style || video.__cuboBox) return;
  const box = video.__cuboBox = { from: null };
  const key = deviceId ? 'cuboai_aspect_' + deviceId : '';
  const ok = (w, h) => w >= 16 && h >= 16 && w / h >= 0.3 && w / h <= 4;
  const apply = (w, h, from) => {
    if (!ok(w, h)) return false;
    const r = w + ' / ' + h;
    if (video.style.aspectRatio !== r) video.style.aspectRatio = r;
    box.from = from;
    return true;
  };
  const known = deviceId ? cuboaiAspects.get(deviceId) : null;
  if (known) {
    apply(known.w, known.h, known.from);
  } else if (key) {
    // Only two plain numbers are taken from storage: its text never reaches
    // the style.
    try {
      const m = /^(\d{2,5})x(\d{2,5})$/.exec(String(localStorage.getItem(key) || ''));
      if (m && apply(Number(m[1]), Number(m[2]), 'video')) {
        cuboaiAspects.set(deviceId, { w: Number(m[1]), h: Number(m[2]), from: 'video' });
      }
    } catch (e) { /* no storage: the shape is learned again */ }
  }
  // The camera chosen in the card editor re-points this same video: a shape is
  // remembered only while the card still shows the camera the pin was made for.
  const sameCamera = () => !(opts && typeof opts.id === 'function') || opts.id() === deviceId;
  // The stream's own size is the truth. A recording being played is shown at
  // its shape but not remembered as the camera's.
  const onVideo = () => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!apply(w, h, 'video')) return;
    if (!deviceId || !sameCamera() || (opts && typeof opts.live === 'function' && opts.live() === false)) return;
    cuboaiAspects.set(deviceId, { w, h, from: 'video' });
    try { localStorage.setItem(key, w + 'x' + h); } catch (e) { /* remembered for this page only */ }
  };
  video.addEventListener('resize', onVideo);
  video.addEventListener('loadedmetadata', onVideo);
  onVideo();
  // The snapshot's size, used only until the stream's is known, and never
  // written to storage.
  box.fromPoster = (w, h) => {
    const m = deviceId && cuboaiAspects.get(deviceId);
    if (box.from === 'video' || (m && m.from === 'video')) return;
    if (apply(w, h, 'poster') && deviceId && sameCamera()) cuboaiAspects.set(deviceId, { w, h, from: 'poster' });
  };
}

function cuboaiBridgeGap(video, deviceId) {
  if (!video || video.__cuboBridge) return;
  const host = video.parentNode;
  const doc = video.ownerDocument;
  if (!host || !doc || typeof host.insertBefore !== 'function') return;
  const canvas = doc.createElement('canvas');
  canvas.style.cssText = 'position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; display: none;';
  const work = doc.createElement('canvas');   // copies land here first, and are checked
  const label = doc.createElement('div');
  label.textContent = cuboaiT('Reconnecting…');
  label.style.cssText = 'position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 1; padding: 3px 10px; border-radius: 10px; background: rgba(0,0,0,0.55); color: #fff; font: 12px/1.4 sans-serif; pointer-events: none; display: none;';
  host.insertBefore(canvas, video.nextSibling);
  // The canvas pans and zooms with the video (it sits in the digital-zoom
  // layer); the label sits above that layer so zoom never moves it off screen.
  const outer = host.parentNode;
  if (outer && typeof outer.appendChild === 'function') outer.appendChild(label);
  else host.insertBefore(label, canvas.nextSibling);
  const st = {
    canvas, label, gap: false, showing: false, cap: 0, labelTimer: 0, armed: false, settle: 0,
    snapAt: -Infinity, hasPicture: false, played: false, lastCt: null, poll: 0, idleMs: 0,
    loopPending: false, loopGen: 0, quietUntil: 0, firstAt: 0, newFrames: 0, hideGen: 0, gapAt: 0, blackSeen: false,
    snaps: 0, empty: 0, tu: 0, frames: 0, polls: 0, drawErr: null, onDiag: null,
    liveWake: -1, liveSince: 0, seenWall: 0, pollWall: 0, opening: false, upgrade: false, coverUntil: 0,
  };
  video.__cuboBridge = st;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  // "Live": this card's own picture has been seen on screen since the page
  // last woke. Only such a card can be reconnecting; any other is opening.
  const isLive = () => st.liveWake === cuboaiPageWakes;
  const markLive = () => {
    if (st.liveWake !== cuboaiPageWakes) st.liveSince = now();
    st.liveWake = cuboaiPageWakes;
  };
  st.isLive = isLive;
  // A gap of a live card is a reconnect, unless it is the player's own
  // upgrade from one working source to another with the last picture held
  // over it. With nothing held the label comes as ever: it explains the black.
  const reconnecting = () => isLive() && !(st.upgrade && st.showing);
  // An attached source. The attribute, where there is one: after `src = ''`
  // the property reads back as the page's own address.
  const hasSource = () => !!(video.srcObject
    || (typeof video.getAttribute === 'function' ? video.getAttribute('src') : video.src));
  const diag = (ev, extra) => {
    if (typeof st.onDiag !== 'function') return;
    try { st.onDiag(Object.assign({ ev }, extra || {})); } catch (e) { /* never break playback */ }
  };
  const isStream = (o) => !!o && typeof o.getVideoTracks === 'function';

  const hide = (why) => {
    clearTimeout(st.cap);
    clearTimeout(st.labelTimer);
    clearTimeout(st.settle);
    st.cap = 0;
    st.labelTimer = 0;
    st.settle = 0;
    st.armed = false;
    st.coverUntil = 0;
    if (!st.gap) return;
    st.opening = false;
    st.upgrade = false;
    diag('hide', { why: why || 'frame', held: st.showing, rs: video.readyState, paused: !!video.paused,
      nf: st.newFrames, ms: Math.round(now() - st.gapAt) });
    // A picture let go by the cap is not shown again: only a fresh copy is.
    if (why === 'cap') st.hasPicture = false;
    st.gap = false;
    st.showing = false;
    canvas.style.display = 'none';
    label.style.display = 'none';
  };
  st.hide = hide;
  // The snapshot cover's own deadline is never extended: a player that
  // re-dials for ever without a picture would otherwise keep an old still up.
  const capIt = (ms) => {
    clearTimeout(st.cap);
    let wait = ms || CUBOAI_BRIDGE_MAX_MS;
    if (st.coverUntil) wait = Math.max(0, Math.min(wait, st.coverUntil - now()));
    st.cap = setTimeout(() => hide('cap'), wait);
  };
  // A WebRTC stream whose video track has ended or stopped delivering shows
  // black on an iPhone: never copy it.
  const streamLive = () => {
    const so = video.srcObject;
    if (!isStream(so)) return true;
    const tracks = so.getVideoTracks();
    return tracks.length > 0 && tracks.every((t) => t.readyState === 'live' && !t.muted);
  };
  // True unless a small patch of the copy is all transparent or all pure black
  // (what a player with nothing to show hands back). A night-vision picture
  // always has noise. A copy that cannot be read is trusted.
  const looksLikeAPicture = (ctx, w, h) => {
    try {
      const n = Math.min(8, w, h);
      const d = ctx.getImageData((w - n) >> 1, (h - n) >> 1, n, n).data;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] !== 0 && (d[i] || d[i + 1] || d[i + 2])) return true;
      return false;
    } catch (e) {
      return true;
    }
  };
  // Copy the picture on screen: into `work`, checked, then onto the canvas.
  // A copy taken while the video plays also proves the card is live. One taken
  // at a swap does not: a stream that died while the phone slept still hands
  // back its last frame.
  const snap = (atSwap) => {
    if (st.gap || !(video.readyState >= 2) || !video.videoWidth || !video.videoHeight || !streamLive()) return false;
    if (doc.hidden) return false;
    const w = Math.min(CUBOAI_BRIDGE_COPY_W, video.videoWidth);
    const h = Math.round((video.videoHeight * w) / video.videoWidth);
    try {
      if (work.width !== w) work.width = w;
      if (work.height !== h) work.height = h;
      const wctx = work.getContext('2d');
      wctx.drawImage(video, 0, 0, w, h);
      if (!looksLikeAPicture(wctx, w, h)) {
        st.empty += 1;
        return false;
      }
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      canvas.getContext('2d').drawImage(work, 0, 0);
    } catch (e) {
      st.drawErr = String((e && e.name) || e);
      return false;
    }
    st.snapAt = now();
    st.hasPicture = true;
    st.played = true;
    if (!atSwap) markLive();
    st.snaps += 1;
    if (deviceId) cuboaiLastPictures.set(deviceId, { canvas, at: st.snapAt, wall: Date.now(), st });
    return true;
  };
  const maybeSnap = () => { if (now() - st.snapAt >= CUBOAI_BRIDGE_SNAP_MS) snap(); };
  // Trigger 1: each presented frame. A pending callback may be dropped with
  // its source, so a swap re-arms it.
  // A generation per registration: a swap starts a fresh loop, and a callback
  // of an older one that did survive the swap ends itself (never two loops).
  const armLoop = (fresh) => {
    if (typeof video.requestVideoFrameCallback !== 'function') return;
    if (fresh) st.loopGen += 1;
    else if (st.loopPending) return;
    const gen = st.loopGen;
    const frameLoop = () => {
      if (gen !== st.loopGen) return;
      st.loopPending = false;
      st.frames += 1;
      maybeSnap();
      startPoll();
      armLoop();
    };
    try { video.requestVideoFrameCallback(frameLoop); st.loopPending = true; } catch (e) { /* not for this source */ }
  };
  // Trigger 3: a timer, copying only when currentTime moves (really playing).
  // Parked while the player is off the page; any sign of playback restarts it.
  const startPoll = () => {
    if (st.poll) return;
    st.idleMs = 0;
    st.pollWall = 0;   // a parked timer is no sign that the page slept
    st.poll = setInterval(() => {
      // This timer ticks every second. A much longer silence means the page
      // stood still (the app was in the background) and has just woken, even
      // where the browser sent no event for it.
      const wall = Date.now();
      if (st.pollWall && wall - st.pollWall > CUBOAI_BRIDGE_SNAP_MS + 5000) cuboaiPageWoke();
      st.pollWall = wall;
      if (!video.isConnected) {
        st.idleMs += CUBOAI_BRIDGE_SNAP_MS;
        if (st.idleMs >= CUBOAI_BRIDGE_PARK_MS) { clearInterval(st.poll); st.poll = 0; }
        return;
      }
      st.idleMs = 0;
      st.seenWall = wall;   // on the page, and the page's timers run
      const ct = video.currentTime;
      if (ct === st.lastCt) return;
      st.lastCt = ct;
      st.polls += 1;
      if (video.readyState >= 2) st.played = true;
      // Sound alone is not a picture: an iPhone's MSE stream plays, with its
      // size known, before its first keyframe (black). So the frame is looked
      // at -- only until the card is live, and never during a gap, where the
      // hide does the looking.
      if (!isLive() && !st.gap && video.readyState >= 2 && video.videoWidth && onScreen()) markLive();
      maybeSnap();
    }, CUBOAI_BRIDGE_SNAP_MS);
  };
  armLoop();
  // Trigger 2: timeupdate while the video plays.
  video.addEventListener('timeupdate', () => { st.tu += 1; maybeSnap(); startPoll(); });
  video.addEventListener('play', () => startPoll());
  startPoll();
  // The label, if the gap outlasts a blink. A card that was live is
  // reconnecting and says so. A card that is opening says nothing at first --
  // opening takes a second or two and needs no explaining -- and "Connecting…"
  // if it takes long, so a still picture is never left unexplained. Decided
  // when the timer fires, not when the gap starts: a wake noticed a moment
  // after the source was cleared still counts.
  const armLabel = () => {
    clearTimeout(st.labelTimer);
    st.labelTimer = setTimeout(() => {
      // Only while no new picture has arrived: a new one that is just settling
      // (WebRTC at home, within a second) is no reconnect to announce.
      if (!st.gap || st.firstAt) return;
      if (reconnecting()) {
        label.textContent = cuboaiT('Reconnecting…');
        label.style.display = 'block';
        return;
      }
      st.opening = true;
      st.labelTimer = setTimeout(() => {
        if (!st.gap || st.firstAt) return;
        label.textContent = reconnecting() ? cuboaiT('Reconnecting…') : cuboaiT('Connecting…');
        label.style.display = 'block';
      }, CUBOAI_BRIDGE_OPEN_LABEL_MS - CUBOAI_BRIDGE_LABEL_MS);
    }, CUBOAI_BRIDGE_LABEL_MS);
  };
  // Start bridging a gap: the last picture if there is a fresh one, and the
  // label (see armLabel). Only once something has played or a picture was
  // handed over -- a card with nothing to hold is covered by the snapshot
  // instead (coverWith) -- and never for the card's own switch to or from a
  // recording.
  const startGap = () => {
    if (st.gap) return true;
    if (now() < st.quietUntil) return false;
    if (!st.hasPicture) snap(true);
    if (!st.played) return false;
    st.gap = true;
    st.gapAt = now();
    st.blackSeen = false;
    st.firstAt = 0;
    if (st.hasPicture && now() - st.snapAt <= CUBOAI_BRIDGE_STALE_MS) {
      st.showing = true;
      canvas.style.display = 'block';
    }
    armLabel();
    return true;
  };
  // The card's own switch to or from a recording: no bridge until the next
  // picture (or 15 s).
  st.quiet = () => {
    st.quietUntil = now() + 15000;
    hide('quiet');
  };
  const brightness = () => {
    if (!st.hasPicture) return null;
    try {
      const n = Math.min(8, canvas.width, canvas.height);
      const d = canvas.getContext('2d').getImageData((canvas.width - n) >> 1, (canvas.height - n) >> 1, n, n).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      return Math.round(sum / (3 * (d.length / 4)));
    } catch (e) {
      return 'err';
    }
  };
  // The video's box on screen, for diagnostics only: one recording from a
  // phone shows whether the pinned shape was honoured.
  const boxSize = () => {
    if (typeof st.onDiag !== 'function' || typeof video.getBoundingClientRect !== 'function') return null;
    try {
      const r = video.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    } catch (e) {
      return null;
    }
  };
  const state = (extra) => Object.assign({
    rs: video.readyState, vw: video.videoWidth, paused: !!video.paused, live: streamLive(), has: st.hasPicture,
    played: st.played, age: st.hasPicture ? Math.round(now() - st.snapAt) : null, snaps: st.snaps, empty: st.empty,
    tu: st.tu, frames: st.frames, polls: st.polls, rvfc: typeof video.requestVideoFrameCallback === 'function',
    err: st.drawErr, lum: typeof st.onDiag === 'function' ? brightness() : null,
    open: st.opening, shown: isLive(), up: st.upgrade, box: boxSize(),
  }, extra || {});
  // Hide once the new source's picture is really on screen: playing, a frame
  // decoded, and settled -- longer for WebRTC, whose first decoded frames an
  // iPhone reports before its display layer shows them.
  // The new source's picture, looked at: a tiny draw of the frame it shows.
  // An iPhone reports an MSE stream "playing" as soon as its sound arrives,
  // while the picture waits for the camera's next keyframe (black), and a new
  // WebRTC stream reports frames before they are on screen.
  const probe = doc.createElement('canvas');
  const onScreen = () => {
    try {
      probe.width = 32;
      probe.height = 18;
      const pctx = probe.getContext('2d');
      pctx.drawImage(video, 0, 0, 32, 18);
      return looksLikeAPicture(pctx, 32, 18);
    } catch (e) {
      return true;
    }
  };
  // The new source has a picture but sits paused: an iPhone does not always
  // start a stream attached without a tap (recorded: the MSE stream after a
  // Wi-Fi -> 5G switch had frames, readyState 4, and stayed paused). Press play
  // for it, at most every 2 s; if the phone refuses sound without a tap, play
  // muted -- what the player itself does on such a refusal -- so the picture
  // moves and the speaker button brings the sound back.
  const kickPlay = () => {
    if (st.kickAt && now() - st.kickAt < 2000) return;
    st.kickAt = now();
    let p;
    try {
      p = video.play();
    } catch (e) {
      p = Promise.reject(e);
    }
    Promise.resolve(p).then(
      () => diag('kick', { ok: true, muted: !!video.muted }),
      (e) => {
        const err = (e && e.name) || String(e);
        diag('kick', { ok: false, err, muted: !!video.muted });
        if (err === 'NotAllowedError' && !video.muted) {
          video.muted = true;
          try { Promise.resolve(video.play()).catch(() => {}); } catch (e2) { /* nothing more to try */ }
        }
      },
    );
  };
  // Hide once the new source's picture is really on screen: playing, settled,
  // frames presented (where this browser reports them), and a drawn frame that
  // is a picture, not black.
  const tryHide = (why) => {
    if (!st.armed) return true;
    if (video.paused && video.readyState >= 2 && video.videoWidth) kickPlay();
    if (video.paused || !(video.readyState >= 2) || !video.videoWidth) return false;
    if (!st.firstAt) st.firstAt = now();
    const rtc = isStream(video.srcObject);
    const settle = rtc ? CUBOAI_BRIDGE_SETTLE_RTC_MS : CUBOAI_BRIDGE_SETTLE_MSE_MS;
    const needFrames = st.frames > 0 ? (rtc ? 3 : 2) : 0;   // frame callbacks work on this browser
    if (now() - st.firstAt < settle || st.newFrames < needFrames) return false;
    if (!onScreen()) {
      if (!st.blackSeen) {
        st.blackSeen = true;
        diag('black', { rs: video.readyState, nf: st.newFrames, ms: Math.round(now() - st.gapAt), rtc });
      }
      return false;
    }
    markLive();
    hide(why);
    return true;
  };
  // Frames presented by the NEW source. Re-armed at every swap: a callback
  // pending from before the source changed may be dropped with it.
  const armFrames = () => {
    const gen = ++st.hideGen;
    st.newFrames = 0;
    const onFrame = () => {
      if (!st.armed || gen !== st.hideGen) return;
      st.newFrames += 1;
      if (!tryHide('frame')) {
        try { video.requestVideoFrameCallback(onFrame); } catch (e) { /* not for this source */ }
      }
    };
    if (typeof video.requestVideoFrameCallback === 'function') {
      try { video.requestVideoFrameCallback(onFrame); } catch (e) { /* not for this source */ }
    }
  };
  // `pollNow`: start looking at once instead of waiting for the video's next
  // event. The snapshot cover can start after 'loadeddata' and 'playing' have
  // already fired; without this a browser without frame callbacks would hold
  // the cover over a live picture until the cap.
  const armHide = (capMs, pollNow) => {
    capIt(capMs);
    st.armed = true;
    armFrames();
    const poll = () => {
      clearTimeout(st.settle);
      if (st.armed && !tryHide('playing')) st.settle = setTimeout(poll, 100);
    };
    video.addEventListener('loadeddata', poll, { once: true });
    video.addEventListener('playing', poll, { once: true });
    if (pollNow) {
      clearTimeout(st.settle);
      st.settle = setTimeout(poll, 100);
    }
  };
  // Cold start: no card showed this camera a moment ago, so there is no last
  // picture, and the player drops its poster to black as soon as it attaches
  // a source. Cover the video with the camera's snapshot (the same picture the
  // poster showed) until the stream's own picture is on screen. The snapshot is
  // not a "last picture": it is never kept for a later gap or handed to
  // another card, and the card does not count as having played.
  st.coverWith = (img) => {
    if (st.gap || st.hasPicture || now() < st.quietUntil) return false;
    // Not over a picture that is really showing. A source that has its size
    // but shows black (MSE before its first keyframe) is what the cover is for.
    if (video.readyState >= 2 && video.videoWidth && onScreen()) return false;
    if (!img || !(img.naturalWidth > 0 && img.naturalHeight > 0)) return false;
    try {
      const w = Math.min(CUBOAI_BRIDGE_COPY_W, img.naturalWidth);
      const h = Math.max(1, Math.round((img.naturalHeight * w) / img.naturalWidth));
      if (work.width !== w) work.width = w;
      if (work.height !== h) work.height = h;
      const wctx = work.getContext('2d');
      wctx.drawImage(img, 0, 0, w, h);
      if (!looksLikeAPicture(wctx, w, h)) return false;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      canvas.getContext('2d').drawImage(work, 0, 0);
    } catch (e) {
      return false;
    }
    st.gap = true;
    st.gapAt = now();
    st.blackSeen = false;
    st.firstAt = 0;
    st.showing = true;
    st.opening = true;
    st.upgrade = false;
    st.coverUntil = now() + CUBOAI_BRIDGE_WAIT_MS;
    canvas.style.display = 'block';
    armLabel();
    armHide(hasSource() ? CUBOAI_BRIDGE_MAX_MS : CUBOAI_BRIDGE_WAIT_MS, true);
    diag('cover');
    return true;
  };
  // A WebRTC stream that ends (the player closes it on a network change) goes
  // black or freezes before the next stream is even requested: bridge from that
  // moment, for as long as the player may take to attach the next one.
  const watchStream = (so) => {
    if (!isStream(so)) return;
    for (const t of so.getVideoTracks()) {
      if (typeof t.addEventListener !== 'function') continue;
      t.addEventListener('ended', () => {
        if (video.srcObject !== so) return;
        diag('ended', state());
        // A stream lost in the middle of the player's own upgrade is a loss.
        const wasUpgrade = st.upgrade;
        st.upgrade = false;
        if (startGap()) {
          if (wasUpgrade) armLabel();
          armHide(CUBOAI_BRIDGE_WAIT_MS);
        }
      });
    }
  };
  // The card usually hooks in while the player is already playing.
  watchStream(video.srcObject);
  // A new card whose player has no picture yet, for a camera another card of
  // this page showed a moment ago: start from that picture (the handover after
  // Home Assistant rebuilt the dashboard), until this player's own is shown.
  // Fresh by the wall clock too: the page's own clock may stand still while
  // the app is in the background, and a picture from before that is not fresh.
  // The new card is opening, unless this is a reconnect going on, and then it
  // says so: the old card was itself already bridging a lost stream, or it had
  // been live for a while and was on the page a moment ago with no page wake
  // in between -- Home Assistant rebuilding the cards at a network change
  // before the old player noticed its frozen stream. A dashboard opened, a
  // view navigated back to, an app back from the background are none of these.
  const prior = deviceId ? cuboaiLastPictures.get(deviceId) : null;
  if (prior && prior.canvas !== canvas && !(video.readyState >= 2) && now() - prior.at <= CUBOAI_BRIDGE_STALE_MS
      && (prior.wall == null || Date.now() - prior.wall <= CUBOAI_BRIDGE_STALE_MS)) {
    try {
      canvas.width = prior.canvas.width;
      canvas.height = prior.canvas.height;
      canvas.getContext('2d').drawImage(prior.canvas, 0, 0);
      st.hasPicture = true;
      st.played = true;
      st.snapAt = prior.at;
      diag('handover', { age: Math.round(now() - prior.at) });
      const was = prior.st;
      if (was && typeof was.isLive === 'function' && was.isLive() && ((was.gap && !was.upgrade)
          || (now() - was.liveSince >= CUBOAI_BRIDGE_CONT_LIVE_MS
            && Date.now() - was.seenWall <= CUBOAI_BRIDGE_CONT_SEEN_MS
            && Date.now() - cuboaiWokeWall > CUBOAI_BRIDGE_CONT_WAKE_MS))) markLive();
      if (startGap()) armHide(CUBOAI_BRIDGE_WAIT_MS);
    } catch (e) {
      /* no picture to hand over: this card starts like a fresh one */
    }
  }

  for (const prop of ['srcObject', 'src']) {
    let proto = Object.getPrototypeOf(video);
    let desc = null;
    while (proto && !desc) {
      desc = Object.getOwnPropertyDescriptor(proto, prop);
      proto = Object.getPrototypeOf(proto);
    }
    if (!desc || !desc.set || !desc.get) continue;
    Object.defineProperty(video, prop, {
      configurable: true,
      enumerable: true,
      get() { return desc.get.call(this); },
      set(v) {
        // The freshest picture if the one on screen is still good, else the
        // last copy; then the swap.
        if (!st.gap && now() - st.snapAt >= 250) snap(true);
        const to = v ? ((v.constructor && v.constructor.name) || typeof v) : String(v);
        diag('swap', state({ prop, to, gap: st.gap }));
        // A working source (attached, decoding, its track alive) replaced
        // directly by another is the player's own upgrade: MSE first, WebRTC
        // takes over. A lost stream has stalled, ended or is cleared first,
        // and clearing one in mid-upgrade makes it a loss.
        if (!st.gap) {
          st.upgrade = !!v && hasSource() && video.readyState >= 2 && streamLive();
        } else if (!v && st.upgrade) {
          st.upgrade = false;
          armLabel();
        }
        const held = startGap();
        if (!held) st.upgrade = false;
        desc.set.call(this, v);
        if (prop === 'srcObject') watchStream(v);
        armLoop(true);
        startPoll();
        if (!held) return;
        // A new source: hide once its picture is on screen, within the cap.
        // Cleared (a disconnect): hold for the source that follows.
        if (v) armHide(CUBOAI_BRIDGE_MAX_MS); else capIt(CUBOAI_BRIDGE_WAIT_MS);
      },
    });
  }
}

// Everything the card does to the player's <video>, done once per video and
// as early as possible: right after the player is put on the page, not on the
// card's first half-second tick -- the player drops its poster to black within
// that time. Pins the box, fits the whole frame in it, installs the bridge,
// and asks for the camera's snapshot when it is needed: as the cover of a cold
// start, or for the box's shape when none is remembered. One request serves
// both, and none is made when a handed-over picture and a remembered shape
// are already there. Returns false while the player has no <video> yet.
function cuboaiDressVideo(card) {
  const c = card && card.content;
  if (!c) return false;
  const root = c.shadowRoot || c;
  const video = typeof root.querySelector === 'function' ? root.querySelector('video') : null;
  if (!video) return false;
  if (video.__cuboDressed) return true;
  video.__cuboDressed = true;
  cuboaiPinPictureBox(video, card._liveDeviceId, { live: () => !card._dvrPlaying, id: () => card._liveDeviceId });
  try { video.style.setProperty('object-fit', 'contain', 'important'); } catch (e) { /* the tick sets it again */ }
  cuboaiBridgeGap(video, card._liveDeviceId);
  const url = card._cuboPosterUrl;
  const st = video.__cuboBridge;
  const box = video.__cuboBox;
  const doc = video.ownerDocument;
  if (url && typeof url === 'string' && url.indexOf('data:') !== 0 && !card._dvrPlaying && doc && doc.createElement
      && ((st && !st.gap) || (box && !box.from))) {
    try {
      const img = doc.createElement('img');
      img.addEventListener('load', () => {
        if (box && box.fromPoster) box.fromPoster(img.naturalWidth, img.naturalHeight);
        if (st && st.coverWith && !card._dvrPlaying) st.coverWith(img);
      });
      img.src = url;
    } catch (e) { /* no snapshot: the card opens as it did before */ }
  }
  return true;
}

// Revive a player left stuck by a network change. Two ways it gets stuck:
// 1. webrtc-camera asks Home Assistant to sign a new stream URL while Home
//    Assistant's own connection is down; the request fails ("error") or never
//    answers ("Loading.."), and it never tries again (seen on iOS 26: the WebRTC
//    stream ended, no new source for 25 s);
// 2. a stream connection being set up over the old network hangs without ever
//    closing, so the player waits for it for good (seen: a card Home Assistant
//    re-created 2 s before the switch never showed a picture).
// Fast path: a player that has played and has had neither a stream nor a
// connection attempt for CUBOAI_REVIVE_AFTER_MS is dialled again. Watchdog: a
// player with no moving picture for CUBOAI_STUCK_MS is restarted from scratch
// (disconnect, then dial once the old connection is gone). Both wait for Home
// Assistant's connection and leave alone a card that is not on screen, a page
// in the background, the card's own recording playback and a video that is
// paused with a picture (the user's pause). A page in the background whose
// video is in a floating window (Picture-in-Picture) is NOT left alone: the
// window is all the user sees then, and a stream that ended stayed black in it
// until the app was opened again. Returns what it did (for diagnostics), else
// null.
const CUBOAI_REVIVE_AFTER_MS = 3000;
const CUBOAI_REVIVE_EVERY_MS = 3000;
const CUBOAI_STUCK_MS = 10000;

// Is this <video> shown in a floating window? iPhone/Safari say so on the
// element; Chrome names the element on the document, and for the card's own
// canvas window (desktop Chrome) that element is the hidden copy.
function cuboaiInPip(video) {
  if (!video) return false;
  if (video.webkitPresentationMode === 'picture-in-picture') return true;
  const doc = video.ownerDocument;
  const el = doc && doc.pictureInPictureElement;
  return !!el && (el === video || el === video._pipVideo);
}

// The player's floating-window button must not be pressed before the video has
// a picture. Measured 2026-11-21 on an iPhone with the card's diagnostics, three
// times: a press while the video had no frame yet (readyState 1, no size)
// opened the floating window and closed it 40 ms later, and from then on every
// press did nothing until the page was reloaded. Since the card shows a
// remembered picture the moment it opens, the button looks ready before the
// video is. Until there is a frame the press is swallowed (capture phase, so
// the player never sees it) and the button is dimmed. Returns whether the
// button is ready, or null when the player has none.
function cuboaiPipReady(video) {
  return !!video && video.readyState >= 2 && video.videoWidth > 0;
}

function cuboaiGuardPipButton(card) {
  const root = card && card.content && (card.content.shadowRoot || card.content);
  const btn = root && typeof root.querySelector === 'function' ? root.querySelector('.pictureinpicture') : null;
  if (!btn) return null;
  const videoNow = () => { try { return card._cuboMedia().video; } catch (e) { return null; } };
  if (!btn.__cuboPipGuard) {
    btn.__cuboPipGuard = true;
    btn.addEventListener('click', (e) => {
      if (cuboaiPipReady(videoNow())) return;
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);
  }
  const ready = cuboaiPipReady(videoNow());
  const want = ready ? '' : '0.35';
  if (btn.style && btn.style.opacity !== want) btn.style.opacity = want;
  return ready;
}

// An iPhone draws nothing in a floating window whose <video> is not in the page.
// Measured 2026-11-21 with the card's diagnostics: the user moved to another
// dashboard view, the card left the page, and the floating window went black
// while the video was still connected, playing and counting time. So while a
// card that is off the page has its video in a floating window, its player is
// kept in the page, in a holder on <body>. The holder must be a real, full-size
// box: measured the same day, a 2 px almost transparent holder left the window
// black, while a 160x90 opaque one kept the picture -- also when it sits behind
// the page (z-index -1), where nobody sees it. So: full size, opaque, behind.
// The player goes back into the card, where it was, when the card is on the
// page again or the window is closed. Only where the element itself says it is
// floating (iPhone, Safari). Returns 'parked' / 'unparked' when it moved the
// player, else null.
// The holder must stay a real, opaque, full-size box INSIDE the screen, but
// nobody should see it. Seen 2026-11-21 on an iPhone: in the bottom corner it
// showed on every view with a see-through background; outside the left edge of
// the screen the floating window went black. So it sits in the top left corner,
// behind Home Assistant's own header bar (an iPhone's is taller than the box),
// with a lid in the header's colour over it for where the bar is lower.
const CUBOAI_PARK_CSS = 'position: fixed; left: 0; top: 0; width: 160px; height: 90px; overflow: hidden; z-index: -1; pointer-events: none;';
const CUBOAI_PARK_LID_CSS = 'position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 2147483647; background: var(--app-header-background-color, var(--primary-background-color, #111));';

function cuboaiParkFloating(card) {
  const p = card && card.content;
  if (!p) return null;
  let video = null;
  try { video = card._cuboMedia().video; } catch (e) { /* no player yet */ }
  const floating = !!video && video.webkitPresentationMode === 'picture-in-picture';
  if (!card._parked) {
    if (card.isConnected || !floating || card._dvrPlaying) return null;
    const doc = video.ownerDocument;
    if (!doc || !doc.body || typeof doc.createElement !== 'function') return null;
    const holder = doc.createElement('div');
    holder.style.cssText = CUBOAI_PARK_CSS;
    // A marker keeps the player's place in the card. Its neighbours cannot: the
    // card moves its overlays into the player every tick, so the element that
    // followed the player when it left is somewhere else by the time it comes
    // back (seen 2026-11-21: the picture came back at the bottom of the card).
    let mark = null;
    try {
      if (p.parentNode === card && typeof doc.createComment === 'function') {
        mark = doc.createComment('cuboai-player');
        card.insertBefore(mark, p);
      }
    } catch (e) { mark = null; }
    card._parked = { holder, mark };
    doc.body.appendChild(holder);
    holder.appendChild(p);
    try {
      const lid = doc.createElement('div');
      lid.style.cssText = CUBOAI_PARK_LID_CSS;
      holder.appendChild(lid);
    } catch (e) { /* the box may show, the window still plays */ }
    return 'parked';
  }
  if (!card.isConnected && floating) return null;        // still the only place it is shown
  const { holder, mark } = card._parked;
  card._parked = null;
  try {
    if (mark && mark.parentNode === card) card.insertBefore(p, mark);
    else if (card.firstChild) card.insertBefore(p, card.firstChild);
    else card.appendChild(p);
  } catch (e) { /* the card is gone: the holder goes, and the player with it */ }
  try { if (mark) mark.remove(); } catch (e) { /* already gone */ }
  try { holder.remove(); } catch (e) { /* already gone */ }
  return 'unparked';
}

function cuboaiPlayerMode(p) {
  const modeEl = p && typeof p.querySelector === 'function' ? p.querySelector('.mode') : null;
  const mode = modeEl ? String(modeEl.innerText || '') : '';
  // A signing that never answered leaves "Loading.." up, and webrtc-camera
  // refuses every retry while it says so.
  if (modeEl && mode === 'Loading..') modeEl.innerText = '';
  return mode || 'blank';
}

// A page that was frozen (a locked phone freezes it for minutes) wakes with
// clocks that jumped. Measured 2026-11-21 on an iPhone after a 5 minute lock:
// the stream had ended, the card dialled again, and half a second later its own
// watchdog -- seeing "no moving picture for 10 s", all of it time spent frozen
// -- tore that dial down and started over. The card's tick runs every 500 ms,
// so a gap of CUBOAI_FROZEN_MS between two calls means the page was frozen:
// the watchdog's clock starts again from the wake, and a player found dead in
// the CUBOAI_WOKE_FOR_MS after it is dialled at once (as soon as Home Assistant
// is connected) instead of after the usual wait.
const CUBOAI_FROZEN_MS = 4000;
const CUBOAI_WOKE_FOR_MS = 10000;

function cuboaiRevivePlayer(card, t) {
  if (card) {
    const last = card._reviveTickAt;
    card._reviveTickAt = t;
    if (last != null && t - last >= CUBOAI_FROZEN_MS) {
      card._wokeAt = t;
      card._progressAt = null;                           // the watchdog counts from now
      card._restartAt = null;
      card._reviveAt = null;
    }
  }
  const p = card && card.content;
  const video = card && typeof card._cuboMedia === 'function' ? card._cuboMedia().video : null;
  const doc = video && video.ownerDocument;
  if (!p || typeof p.onconnect !== 'function' || !p.isConnected || card._dvrRedial || card._dvrPlaying || (doc && doc.hidden && !cuboaiInPip(video))) {
    card._deadSince = null;
    card._progressAt = null;
    card._restartAt = null;
    return null;
  }
  // Progress: the picture moving, or paused with a picture (the user's pause).
  const ct = video ? video.currentTime : null;
  if (card._progressAt == null || ct !== card._progressCt || (video && video.paused && video.readyState >= 3)) {
    card._progressAt = t;
    card._progressCt = ct;
  }
  // A restart under way: dial as soon as the old connection is gone.
  if (card._restartAt != null) {
    if (!p.ws && !p.pc) {
      card._restartAt = null;
      const mode = cuboaiPlayerMode(p);
      try { p.onconnect(); } catch (e) { return 'threw'; }
      return 'restarted:' + mode;
    }
    if (t - card._restartAt >= CUBOAI_REVIVE_EVERY_MS) card._restartAt = null;
    return null;
  }
  const played = !!(video && video.__cuboBridge && video.__cuboBridge.played);
  if (played && !p.ws && !p.pc) {
    if (card._deadSince == null) {
      const justWoke = card._wokeAt != null && t - card._wokeAt <= CUBOAI_WOKE_FOR_MS;
      card._deadSince = justWoke ? t - CUBOAI_REVIVE_AFTER_MS : t;   // after a freeze: no waiting
    }
  } else {
    card._deadSince = null;
  }
  const conn = card._hass && card._hass.connection;
  if (conn && conn.connected === false) return null;
  if (card._deadSince != null && t - card._deadSince >= CUBOAI_REVIVE_AFTER_MS
      && (card._reviveAt == null || t - card._reviveAt >= CUBOAI_REVIVE_EVERY_MS)) {
    card._reviveAt = t;
    const mode = cuboaiPlayerMode(p);
    try { p.onconnect(); } catch (e) { return 'threw'; }
    return mode;
  }
  if (t - card._progressAt >= CUBOAI_STUCK_MS && typeof p.ondisconnect === 'function') {
    card._progressAt = t;
    card._restartAt = t;
    const mode = cuboaiPlayerMode(p);
    try { p.ondisconnect(); } catch (e) { /* the dial below still runs */ }
    return 'stuck:' + mode;
  }
  return null;
}

// A video the PHONE paused is played again when the page is back. Measured
// 2026-11-24 on an iPhone: locking the phone with the video in the page (not
// floating) paused it; after the unlock the stream was still connected (WebRTC
// "connected", readyState 4) but the video stayed paused -- a frozen picture,
// dimmed buttons -- until the app was restarted. Nothing in the card plays a
// paused video, and the revive above leaves a paused video with a picture
// alone ("the user's pause").
// A pause counts as the user's only if it came with a tap (user activation)
// and the page has not been hidden or frozen since. If the phone refuses
// sound without a tap, the picture comes back muted. A video in a floating
// window is left alone: the window has its own pause button, which no tap in
// the page announces. Returns what it did, else null.
const CUBOAI_RESUME_AFTER_MS = 1000;
const CUBOAI_RESUME_EVERY_MS = 3000;
const CUBOAI_RESUME_TRIES = 5;

function cuboaiResumePaused(card, t) {
  const p = card && card.content;
  const video = card && typeof card._cuboMedia === 'function' ? card._cuboMedia().video : null;
  if (!p || !video) return null;
  const doc = video.ownerDocument;
  const floating = cuboaiInPip(video);
  const hidden = !!(doc && doc.hidden) && !floating;
  const woke = card._wokeAt != null && t >= card._wokeAt && t - card._wokeAt <= CUBOAI_WOKE_FOR_MS;   // the page was frozen a moment ago
  if (!video.paused) {
    card._pausedAt = null;
    card._pauseUser = false;
    card._resumeTries = 0;
    return null;
  }
  if (card._pausedAt == null) {
    card._pausedAt = t;
    card._resumeAt = null;
    card._resumeTries = 0;
    const act = typeof navigator !== 'undefined' && navigator.userActivation;
    card._pauseUser = !!(act && act.isActive) && !hidden && !woke;
  }
  if (hidden || woke) card._pauseUser = false;                    // whoever paused it, the phone took the page away
  if (hidden || floating || card._pauseUser || card._dvrRedial || card._dvrPlaying || !p.isConnected) return null;
  if (!p.ws && !p.pc) return null;                                // no stream: the revive's job
  if (!(video.readyState >= 2)) return null;
  if (t - card._pausedAt < CUBOAI_RESUME_AFTER_MS) return null;
  if (card._resumeTries >= CUBOAI_RESUME_TRIES) return null;
  if (card._resumeAt != null && t - card._resumeAt < CUBOAI_RESUME_EVERY_MS) return null;
  card._resumeAt = t;
  card._resumeTries += 1;
  try {
    Promise.resolve(video.play()).catch((err) => {
      const name = (err && err.name) || String(err).slice(0, 60);
      if (name !== 'NotAllowedError' || video.muted) return;
      video.muted = true;                                         // sound needs a tap: at least the picture
      card.isMuted = true;
      card._soundNeedsGesture = true;
      Promise.resolve(video.play()).catch(() => {});
    });
  } catch (e) { return 'resume-threw'; }
  return 'resume';
}

// Home Assistant sometimes replaces a dashboard's cards with new ones (seen on
// the iPhone app about 8 s after a page load). With `background: true` the old
// card's player keeps its stream up although nobody can see it: a second
// stream on mobile data, and a second consumer at the camera. A card off the
// page for CUBOAI_REPLACED_MS while another card shows the same camera stops
// its player; put back on the page, webrtc-camera dials again by itself. A
// card merely off screen (another dashboard view) keeps playing, as before.
// A replaced card whose video is in a floating window is left playing (its
// player is kept in the page, see cuboaiParkFloating): the window is where the
// user is watching. It is stopped as soon as the window is closed.
const CUBOAI_REPLACED_MS = 10000;
const cuboaiCardRefs = [];

function cuboaiRegisterCard(card) {
  if (card.__cuboRegistered || typeof WeakRef !== 'function') return;
  card.__cuboRegistered = true;
  cuboaiCardRefs.push(new WeakRef(card));
}

// Back on the dashboard with the floating window still open, Home Assistant
// builds a NEW card. It used to start a second stream of its own: the picture
// showed twice (in the card and in the window), and the new stream sat for
// about 8 s without a frame before the watchdog restarted it (both measured
// 2026-11-21). The old card, with its player parked for the floating window, is
// still alive and complete -- player, overlays, music bar, every listener. So
// the new card starts nothing: it takes the old card in as its only child and
// passes Home Assistant's updates on to it (card._proxy). The old card is on
// the page again, its player goes back into it, and the video the user is
// watching is the one the card shows. Only a card with the very same
// configuration is taken in. Returns that card, else null.
function cuboaiFloatingHost(card) {
  if (!card || card.content || card._proxy) return null;
  let cfg;
  try { cfg = JSON.stringify(card._config || null); } catch (e) { return null; }
  for (let i = cuboaiCardRefs.length - 1; i >= 0; i -= 1) {
    const other = cuboaiCardRefs[i].deref();
    if (!other) {
      cuboaiCardRefs.splice(i, 1);
      continue;
    }
    if (other === card || other.isConnected || !other._parked || !other.content) continue;
    let video = null;
    try { video = other._cuboMedia().video; } catch (e) { /* no player */ }
    if (!video || video.webkitPresentationMode !== 'picture-in-picture') continue;
    let theirs;
    try { theirs = JSON.stringify(other._config || null); } catch (e) { continue; }
    if (theirs === cfg) return other;
  }
  return null;
}

function cuboaiStopReplaced(card, t) {
  if (card.isConnected) {
    card._detachedAt = null;
    card._stoppedAsReplaced = false;
    return false;
  }
  if (card._detachedAt == null) {
    card._detachedAt = t;
    return false;
  }
  if (card._stoppedAsReplaced || t - card._detachedAt < CUBOAI_REPLACED_MS) return false;
  const id = card._liveDeviceId;
  const p = card.content;
  if (!id || !p || typeof p.ondisconnect !== 'function') return false;
  for (let i = cuboaiCardRefs.length - 1; i >= 0; i -= 1) {
    const other = cuboaiCardRefs[i].deref();
    if (!other) {
      cuboaiCardRefs.splice(i, 1);
      continue;
    }
    if (other !== card && other.isConnected && other._liveDeviceId === id) {
      let floating = false;
      try { floating = cuboaiInPip(card._cuboMedia().video); } catch (e) { /* no player */ }
      if (floating) return false;                        // still watched, in its floating window
      card._stoppedAsReplaced = true;
      try { p.ondisconnect(); } catch (e) { /* already stopped */ }
      return true;
    }
  }
  return false;
}

// Single source of truth for the webrtc-camera child config. This object was
// duplicated at three call sites, so flags added to one copy silently missed
// the others. There is deliberately NO `url:` fallback — resolving through the
// entity makes camera.stream_source() supply the healed RTSP port, the NVR
// credentials, and the producer pre-warm, none of which a hand-built URL has.
// The microphone is NOT part of it: two-way audio has its own path over Home
// Assistant's websocket (_cuboStartMic), so a mic tap never reconnects the
// picture. Adding the mic to the video connection reconnected it on every tap
// (black picture, and on iOS the session came back without the mic).
function cuboaiWebrtcConfig(found, isMuted) {
  const attrs = (found && found.state && found.state.attributes) || {};
  return {
    type: 'custom:webrtc-camera',
    entity: found.entityId,
    mode: 'webrtc,mse',
    ui: true,
    muted: isMuted,
    poster: attrs.entity_picture || undefined,
    // Baby monitor: keep the stream (and its audio) running when the window is
    // minimized or the tab is hidden. Without this, video-rtc disconnects ~5s
    // after the page hides and the sound stops.
    background: true,
    media: 'video,audio',
  };
}

// ── WebRTC Camera not loaded (issue #118) ──
// The picture is AlexxIT's `webrtc-camera` element; this card only waits for
// it (customElements.whenDefined). When that card's JavaScript never loads --
// WebRTC Camera installed from HACS but its integration never added, or a
// browser still running the page from before the install -- the wait never
// ends: no picture and no error, and the badges fall onto the scrub bar
// because there is no picture under them. After a grace period, say so.
const CUBOAI_PLAYER_WAIT_MS = 10000;

function cuboaiWatchForPlayer(card, registry = customElements, doc = document) {
  if (card.content || card._playerWait || registry.get('webrtc-camera')) return;
  card._playerWait = setTimeout(() => {
    card._playerWait = null;
    if (card.content || registry.get('webrtc-camera') || card._noPlayerEl) return;
    const el = doc.createElement('div');
    el.style.cssText = 'background: #fee; border: 1px solid #fcc; color: #c00; padding: 15px; border-radius: 8px;';
    el.innerHTML =
      `<h3>${cuboaiT('Video player not loaded')}</h3>` +
      `<p>${cuboaiT('The picture comes from the <b>WebRTC Camera</b> card by AlexxIT, and its code has not loaded in this browser.')}</p>` +
      `<p>${cuboaiT('Install <b>WebRTC Camera</b> from HACS, add it under Settings &rarr; Devices &amp; Services, then reload this page.')}</p>`;
    card._noPlayerEl = el;
    // Where the picture would be: above the scrub bar, so the badges sit on it.
    const bar = card.dvrBar && card.dvrBar.parentNode === card ? card.dvrBar : null;
    card.insertBefore(el, bar);
  }, CUBOAI_PLAYER_WAIT_MS);
}

function cuboaiPlayerArrived(card) {
  if (card._playerWait) { clearTimeout(card._playerWait); card._playerWait = null; }
  if (card._noPlayerEl) { card._noPlayerEl.remove(); card._noPlayerEl = null; }
}

// ── cuboai mic helpers ──
// Two-way audio over Home Assistant's own websocket. The card captures the
// microphone, resamples it to 16 kHz 16-bit mono and sends it as binary
// messages -- [handler id byte] + PCM -- to the `cuboai/talk` command, which
// feeds a camera talk session running in a child process on the HA box.
// Pure helpers only (no DOM), so tests/test_mic_capture.py runs them in Node.
const CUBOAI_MIC_RATE = 16000;            // what the card sends: s16le mono
const CUBOAI_MIC_CHUNK = 640;             // samples per message: 40 ms, 1281 bytes, 25 a second
const CUBOAI_MIC_MAX_BUFFERED = 32768;    // bytes already queued in the socket (~1 s): drop, don't lag
const CUBOAI_MIC_LOWPASS_ABOVE = 17600;   // context rates above this get the anti-alias filter
const CUBOAI_MIC_SUBSCRIBE_MS = 10000;    // Home Assistant must accept the talk within this
const CUBOAI_MIC_NO_LIVE_MS = 40000;      // ...and the camera start pulling audio within this (server: 35 s)
const CUBOAI_MIC_BACKUP_MS = 125000;      // hard stop even if the server's 120 s cap never arrives
const CUBOAI_MIC_ENDED_WAIT_MS = 4000;    // after the end message, wait this long for `ended`

// Test mode (a dry run: everything but the camera, nothing plays). Fails safe:
// ANY value given for a switch turns it on, except the literal `false`. YAML
// hands `talk_dry_run: "true"`, `yes`, `on` or `1` over as strings or numbers,
// and each of those quietly becoming a real, audible talk in the nursery is the
// one mistake this must never allow. Only a missing switch or `false` is off.
function cuboaiMicDryRunAsked(value) {
  return value !== undefined && value !== false;
}

// Browsers expose the microphone only in a secure context (https, or
// localhost). On a plain http:// LAN address `navigator.mediaDevices` does not
// exist at all, whatever the transport.
function cuboaiMicCanCapture(win) {
  const md = win && win.navigator && win.navigator.mediaDevices;
  return !!(win && win.isSecureContext && md && typeof md.getUserMedia === 'function');
}

// Stateful linear interpolation, float [-1, 1] in, Int16 out, continuous
// across pieces of any size: it keeps the fractional read position and the
// previous piece's last sample. Anti-aliasing happens before it, in the audio
// graph (two native low-pass biquads). Out-of-range input is clamped, never
// wrapped round to the opposite sign.
function cuboaiMicResampler(inRate, outRate = CUBOAI_MIC_RATE) {
  const step = inRate / outRate;
  let pos = 1, last = 0;                  // virtual input: v[0] = last, v[i] = input[i - 1]
  return (input) => {
    const n = input ? input.length : 0;
    if (!n) return new Int16Array(0);
    const out = new Int16Array(Math.max(0, Math.ceil((n - pos) / step)) + 1);
    let k = 0;
    while (pos < n) {
      const i = pos | 0, f = pos - i;
      const a = i === 0 ? last : input[i - 1], b = input[i];
      let s = a + (b - a) * f;
      s = s < -1 ? -1 : s > 1 ? 1 : s;
      out[k++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      pos += step;
    }
    pos -= n;
    last = input[n - 1];
    return out.subarray(0, k);
  };
}

// Fixed-size frames out of pieces of any size. The remainder waits for the
// next piece; nothing is padded and nothing is lost.
function cuboaiMicChunker(size = CUBOAI_MIC_CHUNK) {
  let buf = new Int16Array(size), len = 0;
  return (pcm) => {
    const out = [];
    for (let i = 0; pcm && i < pcm.length;) {
      const n = Math.min(size - len, pcm.length - i);
      buf.set(pcm.subarray(i, i + n), len);
      len += n;
      i += n;
      if (len === size) { out.push(buf); buf = new Int16Array(size); len = 0; }
    }
    return out;
  };
}

function cuboaiMicCheckId(id) {
  if (!Number.isInteger(id) || id < 1 || id > 255) throw new RangeError(`cuboai mic: bad handler id ${id}`);
}

// One binary websocket message: byte 0 is the binary handler id Home Assistant
// gave this talk (1..255), the PCM follows. The Int16Array's own bytes are
// little-endian on every browser platform, which is what s16le means -- HA's
// Assist sends its microphone the same way.
function cuboaiMicFrame(id, pcm) {
  cuboaiMicCheckId(id);
  const frame = new Uint8Array(1 + pcm.byteLength);
  frame[0] = id;
  frame.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 1);
  return frame;
}

// End of the talk: the handler id alone, exactly one byte. A 0-byte binary
// message makes Home Assistant drop the WHOLE websocket connection.
function cuboaiMicEndFrame(id) {
  cuboaiMicCheckId(id);
  return new Uint8Array([id]);
}

// May a frame go out on this socket now? 'closed' (not open: never queue into
// a dead socket), 'backlog' (over ~1 s already waiting, e.g. a slow mobile
// uplink: drop this frame rather than let the voice fall ever further
// behind), or 'ok'.
function cuboaiMicSendGate(sock) {
  if (!sock || sock.readyState !== 1) return 'closed';
  if (sock.bufferedAmount > CUBOAI_MIC_MAX_BUFFERED) return 'backlog';
  return 'ok';
}

// The button's life: idle -tap-> connecting -live-> live; a tap or any stop
// while connecting or live -> stopping -stopped-> idle. Anything else is
// ignored: a late `live` after a cancel must not light the button up again,
// and a tap while stopping must not start a second talk.
function cuboaiMicNextState(state, ev) {
  switch (state) {
    case 'idle': return ev === 'tap' ? 'connecting' : 'idle';
    case 'connecting':
      if (ev === 'live') return 'live';
      return ev === 'tap' || ev === 'stop' ? 'stopping' : 'connecting';
    case 'live': return ev === 'tap' || ev === 'stop' ? 'stopping' : 'live';
    case 'stopping': return ev === 'stopped' ? 'idle' : 'stopping';
    default: return 'idle';
  }
}

const CUBOAI_MIC_TEXT = {
  no_capture: 'This browser does not give web pages a microphone.',
  no_camera: 'Two-way audio: no CuboAI camera found for this card.',
  NotAllowedError: 'Microphone access was not allowed (iPhone: Settings › Home Assistant › Microphone).',
  NotFoundError: 'No microphone found.',
  NotReadableError: 'Microphone busy (a call or another app is using it).',
  // Refusals from Home Assistant (the talk never started).
  not_found: 'Two-way audio: this camera is not set up in Home Assistant.',
  unauthorized: "Your Home Assistant user may not use this camera's speaker.",
  speaker_busy: 'The camera speaker is playing. Stop the music first, then talk.',
  busy: 'Someone is already talking through this camera.',
  spawn_failed: 'Two-way audio could not start on Home Assistant (see its log).',
  unknown_command: 'Two-way audio needs the CuboAI integration updated and Home Assistant restarted.',
  timeout: 'Home Assistant did not answer the talk request in time.',
  // The camera side.
  camera_unreachable: "Couldn't reach the camera.",
  camera_refused: "The camera didn't accept the talk (it may be busy).",
  camera_lost: 'Lost the connection to the camera.',
  camera_timeout: "The camera didn't start the talk in time.",
  internal: 'Two-way audio failed (see the Home Assistant log).',
  // Why a talk ended.
  idle: 'Talk stopped: no audio arrived from this device.',
  max_duration: 'Talk stopped at the time limit.',
  disconnected: 'Talk stopped: the connection to Home Assistant dropped.',
  hidden: 'Talk stopped: the app went to the background.',
  track_ended: 'Talk stopped: another app took the microphone.',
  audio_interrupted: 'Talk stopped: the phone interrupted the audio (a call or Siri).',
  dry_run_refused: 'TEST MODE was not confirmed by Home Assistant, so nothing was sent.',
  shutdown: 'Talk stopped: Home Assistant is restarting.',
  unloaded: 'Talk stopped: the camera was reloaded in Home Assistant.',
  child_exit: 'Talk stopped on the Home Assistant side (see its log).',
  client_end: '',
  card_removed: '',
};
const CUBOAI_MIC_ALIAS = {
  SecurityError: 'NotAllowedError',
  OverconstrainedError: 'NotFoundError',
  AbortError: 'NotReadableError',
};

// Text for anything that stops or refuses a talk: a code or reason string
// ('speaker_busy', 'idle', ...), a Home Assistant error {code, message}, or a
// getUserMedia exception (by its name). `where` is the page's origin, shown
// when the page is not secure. '' means "say nothing" (the user's own stop).
function cuboaiMicErrorText(errOrCode, where) {
  if (errOrCode === 'insecure') {
    return cuboaiT('The microphone needs Home Assistant opened over HTTPS. This page is {where}, which browsers block. ' +
      'Open Home Assistant through its https:// address (in the HA app, the home/internal URL too).',
      { where: where || 'http://…' });
  }
  const e = errOrCode || {};
  // A DOMException also has a numeric legacy `code`; only a string code is
  // Home Assistant's, otherwise the exception's name decides.
  const key = typeof e === 'string' ? e : (typeof e.code === 'string' ? e.code : e.name);
  const k = CUBOAI_MIC_ALIAS[key] || key;
  if (typeof k === 'string' && Object.prototype.hasOwnProperty.call(CUBOAI_MIC_TEXT, k)) return cuboaiT(CUBOAI_MIC_TEXT[k]);
  if (typeof e === 'string') return cuboaiT('Talk ended ({reason}).', { reason: e });
  return cuboaiT('Two-way audio failed: {error}', { error: e.message || key || String(errOrCode) });
}

// The capture tap, loaded into the AudioContext from a Blob URL: copies
// channel 0 into 1024-frame batches and posts each batch to the main thread
// (transferred, not copied). 'stop' ends processing.
const CUBOAI_MIC_WORKLET_SRC = `
class CuboaiMicTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = 1024; this.buf = new Float32Array(this.n); this.len = 0; this.on = true;
    this.port.onmessage = (e) => { if (e.data === 'stop') this.on = false; };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (this.on && ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.len++] = ch[i];
        if (this.len === this.n) {
          this.port.postMessage(this.buf, [this.buf.buffer]);
          this.buf = new Float32Array(this.n); this.len = 0;
        }
      }
    }
    return this.on;
  }
}
registerProcessor('cuboai-mic-tap', CuboaiMicTap);
`;
// ── end mic helpers ──

// MSE playback away from home. On Wi-Fi a phone plays WebRTC (Opus audio).
// On mobile data through the Cloudflare tunnel WebRTC can't connect, so
// video-rtc falls back to MSE (H.264 + the camera's AAC), and two things in
// its MSE `updateend` handler (WebRTC Camera 3.6.1) broke the sound there:
//  1. It sets `playbackRate = seconds buffered ahead` (floor 0.1) on every
//     fragment, so over bursty delivery the speed swings 0.1x-3x many times
//     a second. The stream carried a song continuously while the iPhone
//     played one-second fragments of it.
//  2. It trims the SourceBuffer to its last 5 s, and MSE removes video up to
//     the NEXT keyframe — this camera sends one every 4 s — so a trim can
//     delete the very frames being played whenever the playhead keeps any
//     cushion. The picture then freezes and the sound with it (why a plain
//     speed clamp, which kept a cushion, froze every few seconds).
// So the card (a) never lets a trim come closer than two keyframe intervals
// behind the playhead and (b) owns the speed: normal while 2-4.2 s are
// buffered, a little slower below that, a little faster above, switching
// rarely (hysteresis). The ~3 s cushion absorbs the bursts; video-rtc still
// jumps ahead past 5 s, so the delay stays bounded. All hooks are per
// element — the WebRTC Camera files are never edited.
const CUBOAI_TRIM_KEEP_S = 8;          // never trim closer than this behind the playhead
const CUBOAI_RATE_SLOW = 0.8;
const CUBOAI_RATE_FAST = 1.25;
const CUBOAI_AHEAD_LOW = 2.0;          // less buffered than this: slow down...
const CUBOAI_AHEAD_LOW_EXIT = 2.6;     // ...until this much is buffered
const CUBOAI_AHEAD_HIGH = 4.2;         // more buffered than this: speed up...
const CUBOAI_AHEAD_HIGH_EXIT = 3.6;    // ...until back under this
const CUBOAI_RANGE_GAP_S = 0.3;        // buffered ranges this close play as one
const CUBOAI_MSE_TICK_MS = 250;
const CUBOAI_MSE_PARK_MS = 60000;      // stop the timer of a detached, paused player

// Seconds of media ahead of the playhead; null when nothing is buffered
// (WebRTC, or before the first fragment). A playhead outside every range has
// nothing ahead of it.
function cuboaiBufferedAhead(video) {
  const r = video && video.buffered;
  if (!r || !r.length) return null;
  const t = Number(video.currentTime);
  if (!Number.isFinite(t)) return null;
  let end = null;
  for (let i = 0; i < r.length; i++) {
    const s = r.start(i), e = r.end(i);
    if (end === null) {
      if (t >= s - CUBOAI_RANGE_GAP_S && t < e) end = e;
    } else if (s - end <= CUBOAI_RANGE_GAP_S) {
      end = Math.max(end, e);
    } else {
      break;
    }
  }
  return end === null ? 0 : Math.max(0, end - t);
}

// The next speed from the current one and the seconds buffered ahead. Only
// 1, SLOW or FAST ever come out, and each is held until its exit threshold.
function cuboaiNextRate(rate, ahead) {
  if (ahead === null || ahead === undefined) return 1;
  const b = Number(ahead);
  if (!Number.isFinite(b)) return 1;
  if (rate === CUBOAI_RATE_SLOW) return b > CUBOAI_AHEAD_LOW_EXIT ? 1 : CUBOAI_RATE_SLOW;
  if (rate === CUBOAI_RATE_FAST) return b < CUBOAI_AHEAD_HIGH_EXIT ? 1 : CUBOAI_RATE_FAST;
  if (b < CUBOAI_AHEAD_LOW) return CUBOAI_RATE_SLOW;
  if (b > CUBOAI_AHEAD_HIGH) return CUBOAI_RATE_FAST;
  return 1;
}

// Give one SourceBuffer a remove() that stops short of the playhead: the end
// is pulled back to CUBOAI_TRIM_KEEP_S behind it, and a trim that would free
// less than a second is skipped. Instance-level, so no other player changes.
function cuboaiGuardSourceBuffer(video, sb) {
  if (!sb || sb.__cuboTrimGuard) return;
  const remove = sb.remove;
  if (typeof remove !== 'function') return;
  Object.defineProperty(sb, 'remove', {
    configurable: true,
    writable: true,
    value(start, end) {
      const e = Math.min(Number(end), Number(video.currentTime) - CUBOAI_TRIM_KEEP_S);
      if (!(e - Number(start) >= 1)) return undefined;
      return remove.call(this, start, e);
    },
  });
  sb.__cuboTrimGuard = true;
}

// ManagedMediaSource (iPhone, Safari 17+) is reachable as video.srcObject;
// every reconnect makes a new one, so this runs on every tick. (Chrome's
// classic MediaSource hides behind a blob URL; Chrome also keeps playing
// through a trimmed range, so it doesn't need the guard.)
function cuboaiGuardMseTrim(video) {
  const list = video && video.srcObject && video.srcObject.sourceBuffers;
  if (!list) return;
  for (let i = 0; i < list.length; i++) cuboaiGuardSourceBuffer(video, list[i]);
}

// Take over this <video>'s playback speed and guard its MSE trims. video-rtc
// keeps writing playbackRate; an own accessor on the element shadows
// HTMLMediaElement's and ignores those writes, while a timer sets the speed
// from the real buffer.
function cuboaiSteerMsePlayback(video) {
  if (!video || video.__cuboMse) return;
  const proto = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
  if (!proto || !proto.set || !proto.get) return;
  const st = { rate: 1, timer: 0, idleMs: 0 };
  video.__cuboMse = st;
  const apply = (rate) => { st.rate = rate; proto.set.call(video, rate); };
  const tick = () => {
    // With `background: true` a detached player keeps playing (the sound
    // must go on), so only a detached AND paused one parks its timer.
    if (!video.isConnected && video.paused) {
      st.idleMs += CUBOAI_MSE_TICK_MS;
      if (st.idleMs >= CUBOAI_MSE_PARK_MS) { clearInterval(st.timer); st.timer = 0; }
      return;
    }
    st.idleMs = 0;
    cuboaiGuardMseTrim(video);
    // WebRTC (a live MediaStream) has no buffer to steer: always normal speed.
    const live = typeof MediaStream !== 'undefined' && video.srcObject instanceof MediaStream;
    const next = live ? 1 : cuboaiNextRate(st.rate, cuboaiBufferedAhead(video));
    if (next !== st.rate || proto.get.call(video) !== next) apply(next);
  };
  st.start = () => { if (!st.timer) st.timer = setInterval(tick, CUBOAI_MSE_TICK_MS); };
  Object.defineProperty(video, 'playbackRate', {
    configurable: true,
    enumerable: true,
    get() { return proto.get.call(this); },
    // The value (video-rtc's "seconds buffered") is ignored; a write only
    // shows the player is live again, so a parked timer restarts.
    set() { if (this.isConnected || !this.paused) st.start(); },
  });
  apply(1);   // whatever speed was set before we hooked in: start from normal
  st.start();
}

class CuboAICameraCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config;
    // HA may deliver `hass` (which triggers the one-time render) BEFORE
    // setConfig, or update the config after the first render. Since render()
    // only runs once, re-sync the form controls here — otherwise the dropdowns
    // show stale defaults (e.g. "Remember Last State" while the saved config is
    // actually "unmuted").
    if (this._rendered) this._applyConfigToForm();
  }

  _applyConfigToForm() {
    const c = this._config || {};
    const set = (sel, val) => {
      const el = this.querySelector(sel);
      if (el) el.value = val;
    };
    set('#camera-select', c.device_id || '');
    set('#mute-select', c.default_mute_state || 'remember');
    set('#song-filter-select', c.default_song_filter || 'all');
    set('#playlist-filter-select', c.default_playlist_filter || 'all');
    const check = (sel, on) => {
      const el = this.querySelector(sel);
      if (el) el.checked = on;
    };
    check('#show-env-toggle', c.show_env_overlay !== false);
    check('#show-mat-toggle', c.show_mat_overlay !== false);
    check('#show-music-toggle', c.show_music !== false);
    check('#show-timestamp-toggle', c.show_timestamp === true);
    check('#talk-mute-toggle', c.talk_mutes_speaker === true);
    this._applyCollectionConfig();
  }

  // Song-collection options: the form shows the effective values (defaults = everything on).
  _applyCollectionConfig() {
    const cc = cuboaiCollectionConfig(this._config);
    const show = this.querySelector('#show-collections-toggle');
    if (show) show.checked = (this._config || {}).show_song_collections !== false;
    this.querySelectorAll('.collection-lang-check').forEach(el => { el.checked = cc.langs.includes(el.dataset.key); });
    this.querySelectorAll('.collection-style-check').forEach(el => { el.checked = cc.styles.includes(el.dataset.key); });
    const ds = this.querySelector('#collection-default-style');
    if (ds) ds.value = cc.defaultStyle || 'sleep';
    const dl = this.querySelector('#collection-default-lang');
    if (dl) dl.value = cc.defaultLang || 'all';
  }

  // Write the collection options back: a full list (= the default) is left out of the YAML.
  _collectionConfigFromForm(newConfig) {
    const show = this.querySelector('#show-collections-toggle');
    if (show && !show.checked) newConfig.show_song_collections = false; else delete newConfig.show_song_collections;
    const pick = (cls) => [...this.querySelectorAll(cls)].filter(el => el.checked).map(el => el.dataset.key);
    const langs = pick('.collection-lang-check');
    const styles = pick('.collection-style-check');
    if (langs.length === 3) delete newConfig.song_languages; else newConfig.song_languages = langs;
    if (styles.length === 5) delete newConfig.song_styles; else newConfig.song_styles = styles;
    const ds = this.querySelector('#collection-default-style');
    if (ds && ds.value !== 'sleep') newConfig.default_song_style = ds.value; else delete newConfig.default_song_style;
    const dl = this.querySelector('#collection-default-lang');
    if (dl && dl.value !== 'all') newConfig.default_song_language = dl.value; else delete newConfig.default_song_language;
    return newConfig;
  }

  set hass(hass) {
    this._hass = hass;
    cuboaiSetLanguage(hass);
    if (!this._rendered) {
      this._rendered = true;
      this.render();
    }
  }

  render() {
    if (!this._hass) return;

    const cameras = [];
    for (const entity_id in this._hass.states) {
      if (entity_id.startsWith('media_player.') && entity_id.endsWith('_speaker')) {
        const state = this._hass.states[entity_id];
        if (state.attributes && state.attributes.device_id) {
          // The device's name: the entity's own ends in a translated "Speaker".
          const entry = this._hass.entities && this._hass.entities[entity_id];
          const device = entry && this._hass.devices && this._hass.devices[entry.device_id];
          const name = (device && (device.name_by_user || device.name))
            || (state.attributes.friendly_name || entity_id).replace(' Speaker', '');
          cameras.push({ entity_id, name, deviceId: state.attributes.device_id });
        }
      }
    }

    let optionsHtml = `<option value="">${cuboaiT('Auto-Detect (First Camera)')}</option>`;
    optionsHtml += cameras.map(cam => 
      `<option value="${cam.deviceId}">${cam.name}</option>`
    ).join('');

    if (cameras.length === 0) {
      optionsHtml = `<option value="" disabled>${cuboaiT('No CuboAI cameras found')}</option>`;
    }

    this.innerHTML = `
      <div class="card-config">
        <label for="camera-select" style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Select Camera:')}</label>
        <select id="camera-select" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--divider-color, #ccc); background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); margin-bottom: 16px;">
          ${optionsHtml}
        </select>
        
        <label for="mute-select" style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Initial Audio State:')}</label>
        <select id="mute-select" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--divider-color, #ccc); background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); margin-bottom: 16px;">
          <option value="remember">${cuboaiT('Remember Last State (Default)')}</option>
          <option value="muted">${cuboaiT('Always Start Muted')}</option>
          <option value="unmuted">${cuboaiT('Always Start Unmuted')}</option>
        </select>

        <label for="song-filter-select" style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Default Song Filter:')}</label>
        <select id="song-filter-select" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--divider-color, #ccc); background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); margin-bottom: 16px;">
          <option value="all">${cuboaiT('All Users')}</option>
          <option value="me">${cuboaiT('My Songs')}</option>
        </select>
        
        <label for="playlist-filter-select" style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Default Playlist Filter:')}</label>
        <select id="playlist-filter-select" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--divider-color, #ccc); background: var(--card-background-color, #fff); color: var(--primary-text-color, #000);">
          <option value="all">${cuboaiT('All Users')}</option>
          <option value="me">${cuboaiT('My Playlists')}</option>
        </select>

        <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color, #eee);">
          <label style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Card Sections:')}</label>
          <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;">
            <input type="checkbox" id="show-env-toggle">
            <span>${cuboaiT('Temperature / humidity badge on the video')}</span>
          </label>
          <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;">
            <input type="checkbox" id="show-mat-toggle">
            <span>${cuboaiT('Sleep-mat BPM badge on the video')}</span>
          </label>
          <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;">
            <input type="checkbox" id="show-music-toggle">
            <span>${cuboaiT('Lullabies &amp; music section below the video')}</span>
          </label>
          <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
            <input type="checkbox" id="show-timestamp-toggle">
            <span>${cuboaiT('Timestamp badge (freezes and turns red when the stream stalls)')}</span>
          </label>
          <p style="color: var(--secondary-text-color); font-size: 12px; margin-top: 8px;">
            ${cuboaiT('Badges auto-hide when their sensor has no data (mat / thermometer are optional accessories).')}
          </p>
        </div>

        <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color, #eee);">
          <label style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Song collections:')}</label>
          <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer;">
            <input type="checkbox" id="show-collections-toggle">
            <span>${cuboaiT('Show the built-in song collections in the music library')}</span>
          </label>
          <div style="font-size: 13px; margin-bottom: 4px;">${cuboaiT('Languages (instrumental songs always show):')}</div>
          <div id="collection-langs" style="display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 8px;">
            ${CUBOAI_SONG_LANGS.filter(l => l.key !== 'all').map(l => `
              <label style="display: flex; align-items: center; gap: 4px; cursor: pointer;">
                <input type="checkbox" class="collection-lang-check" data-key="${l.key}"><span>${l.label[cuboaiUiLang(this._hass)]}</span>
              </label>`).join('')}
          </div>
          <div style="font-size: 13px; margin-bottom: 4px;">${cuboaiT('Styles:')}</div>
          <div id="collection-styles" style="display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 8px;">
            ${CUBOAI_SONG_STYLES.map(s => `
              <label style="display: flex; align-items: center; gap: 4px; cursor: pointer;">
                <input type="checkbox" class="collection-style-check" data-key="${s.key}"><span>${s.label[cuboaiUiLang(this._hass)]}</span>
              </label>`).join('')}
          </div>
          <label style="display: block; font-size: 13px; margin-bottom: 4px;">${cuboaiT('Shown first:')}</label>
          <div style="display: flex; gap: 8px;">
            <select id="collection-default-style" style="flex: 1;">
              ${CUBOAI_SONG_STYLES.map(s => `<option value="${s.key}">${s.label[cuboaiUiLang(this._hass)]}</option>`).join('')}
            </select>
            <select id="collection-default-lang" style="flex: 1;">
              ${CUBOAI_SONG_LANGS.map(l => `<option value="${l.key}">${l.label[cuboaiUiLang(this._hass)]}</option>`).join('')}
            </select>
          </div>
        </div>

        <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color, #eee);">
          <label style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Microphone:')}</label>
          <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
            <input type="checkbox" id="talk-mute-toggle">
            <span>${cuboaiT('Mute the room\'s sound on this device while talking')}</span>
          </label>
          <p style="color: var(--secondary-text-color); font-size: 12px; margin-top: 8px;">
            ${cuboaiT('Off: talking leaves the speaker as it is. On: the sound comes back when you stop.')}
          </p>
        </div>

        <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color, #eee);">
          <label style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Video Compatibility:')}</label>
          <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
            <input type="checkbox" id="h264-toggle">
            <span>${cuboaiT('Transcode this camera to H.264 (needed for HomeKit / HLS with H.265 cameras like Cubo 3)')}</span>
          </label>
          <p id="h264-help" style="color: var(--secondary-text-color); font-size: 12px; margin-top: 8px;">
            ${cuboaiT('Only enable for H.265/HEVC cameras that fail in HomeKit or the HA stream view. Uses extra CPU; leave off for native-H.264 cameras (Cubo 2). Applies to the whole integration, not just this card.')}
          </p>
        </div>

        <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--divider-color, #eee);">
          <label style="display: block; font-weight: 500; margin-bottom: 8px;">${cuboaiT('Song Cache:')}</label>
          <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 12px; cursor: pointer;">
            <input type="checkbox" id="cache-toggle">
            <span>${cuboaiT('Save YouTube/Spotify songs to local cache')}</span>
          </label>
          <div style="display: flex; align-items: center; gap: 8px;">
            <button id="clear-cache-btn" style="padding: 8px 14px; border-radius: 4px; border: none; background: var(--error-color, #f44336); color: white; font-weight: 500; cursor: pointer;">${cuboaiT('Clear Song Cache')}</button>
            <span id="clear-cache-status" style="font-size: 12px; color: var(--secondary-text-color);"></span>
          </div>
          <p style="color: var(--secondary-text-color); font-size: 12px; margin-top: 8px;">
            ${cuboaiT('These are global settings — they apply to all cameras and all CuboAI cards.')}
          </p>
        </div>

        <p style="color: var(--secondary-text-color); font-size: 12px; margin-top: 12px;">
          ${cuboaiT('Note: By default, the card will automatically find and display the first camera on your account. Use the dropdown above if you have multiple cameras and want to pin this card to a specific one.')}
        </p>
      </div>
    `;
    
    const selectEl = this.querySelector('#camera-select');
    if (selectEl) {
      selectEl.value = this._config ? (this._config.device_id || '') : '';
      selectEl.addEventListener('change', (e) => this._valueChanged(e));
    }
    
    const muteSelect = this.querySelector('#mute-select');
    if (muteSelect) {
      muteSelect.value = this._config ? (this._config.default_mute_state || 'remember') : 'remember';
      muteSelect.addEventListener('change', (e) => this._valueChanged(e));
    }
    
    const songFilter = this.querySelector('#song-filter-select');
    if (songFilter) {
      songFilter.value = this._config ? (this._config.default_song_filter || 'all') : 'all';
      songFilter.addEventListener('change', (e) => this._valueChanged(e));
    }
    
    const plFilter = this.querySelector('#playlist-filter-select');
    if (plFilter) {
      plFilter.value = this._config ? (this._config.default_playlist_filter || 'all') : 'all';
      plFilter.addEventListener('change', (e) => this._valueChanged(e));
    }

    // Section toggles (issues #99/#100). Defaults: everything on except the
    // timestamp badge, which is opt-in.
    for (const [id, key, dflt] of [
      ['#show-env-toggle', 'show_env_overlay', true],
      ['#show-mat-toggle', 'show_mat_overlay', true],
      ['#show-music-toggle', 'show_music', true],
      ['#show-timestamp-toggle', 'show_timestamp', false],
      ['#talk-mute-toggle', 'talk_mutes_speaker', false],
    ]) {
      const el = this.querySelector(id);
      if (el) {
        const v = this._config ? this._config[key] : undefined;
        el.checked = v === undefined ? dflt : v !== false && v !== 'false';
        el.addEventListener('change', (e) => this._valueChanged(e));
      }
    }

    // Song-collection options
    this._applyCollectionConfig();
    this.querySelectorAll('#show-collections-toggle, #collection-default-style, #collection-default-lang, .collection-lang-check, .collection-style-check')
      .forEach(el => el.addEventListener('change', (e) => this._valueChanged(e)));

    // Global song-cache controls (drive the shared switch entity / service,
    // not the per-card config)
    const findCacheSwitch = () => {
      if (!this._hass) return null;
      return Object.keys(this._hass.states).find(
        id => id.startsWith('switch.') && id.includes('cache_youtube')
      ) || null;
    };

    const cacheToggle = this.querySelector('#cache-toggle');
    if (cacheToggle) {
      const cacheEnt = findCacheSwitch();
      if (cacheEnt) {
        cacheToggle.checked = this._hass.states[cacheEnt].state === 'on';
        cacheToggle.addEventListener('change', () => {
          this._hass.callService('switch', cacheToggle.checked ? 'turn_on' : 'turn_off', { entity_id: cacheEnt });
        });
      } else {
        cacheToggle.disabled = true;
      }
    }

    // Per-camera H.264 transcode. This is an INTEGRATION option (it fixes
    // HomeKit/HLS, which use the camera entity, not the card) — the toggle
    // reflects the camera entity's h264_transcode attribute and writes it via
    // the cuboai.set_h264_transcode service, which reloads the integration.
    // Was a `camera.cuboai_*` entity-id filter that never matched, so camEnt was
    // always null and the H.264 toggle below was permanently disabled (#89).
    const findCameraEntity = () => {
      const found = cuboaiFindCameraState(
        this._hass, this._config && this._config.device_id);
      return found ? found.state : null;
    };
    const h264Toggle = this.querySelector('#h264-toggle');
    if (h264Toggle) {
      const camEnt = findCameraEntity();
      const camDevId = camEnt && camEnt.attributes && camEnt.attributes.device_id;
      if (camDevId) {
        h264Toggle.checked = !!camEnt.attributes.h264_transcode;
        h264Toggle.addEventListener('change', () => {
          this._hass.callService('cuboai', 'set_h264_transcode', {
            device_id: camDevId,
            enabled: h264Toggle.checked,
          });
          const help = this.querySelector('#h264-help');
          if (help) help.textContent = cuboaiT('Saved — reloading the integration to apply the stream change…');
        });
      } else {
        h264Toggle.disabled = true;
      }
    }

    const clearCacheBtn = this.querySelector('#clear-cache-btn');
    const clearCacheStatus = this.querySelector('#clear-cache-status');
    if (clearCacheBtn) {
      clearCacheBtn.addEventListener('click', () => {
        if (this._hass && window.confirm(cuboaiT('Delete all locally cached YouTube/Spotify songs?'))) {
          this._hass.callService('cuboai', 'clear_youtube_cache', {});
          if (clearCacheStatus) {
            clearCacheStatus.textContent = cuboaiT('Cache cleared ✓');
            setTimeout(() => { clearCacheStatus.textContent = ''; }, 4000);
          }
        }
      });
    }
  }

  _valueChanged(ev) {
    if (!this._config || !this._hass) return;
    const target = ev.target;
    
    let newConfig = { ...this._config };
    if (target.id === "camera-select") {
      newConfig.device_id = target.value;
    } else if (target.id === "mute-select") {
      newConfig.default_mute_state = target.value;
    } else if (target.id === "song-filter-select") {
      newConfig.default_song_filter = target.value;
    } else if (target.id === "playlist-filter-select") {
      newConfig.default_playlist_filter = target.value;
    } else if (target.id === "show-env-toggle") {
      if (target.checked) delete newConfig.show_env_overlay; else newConfig.show_env_overlay = false;
    } else if (target.id === "show-mat-toggle") {
      if (target.checked) delete newConfig.show_mat_overlay; else newConfig.show_mat_overlay = false;
    } else if (target.id === "show-music-toggle") {
      if (target.checked) delete newConfig.show_music; else newConfig.show_music = false;
    } else if (target.id === "show-timestamp-toggle") {
      if (target.checked) newConfig.show_timestamp = true; else delete newConfig.show_timestamp;
    } else if (target.id === "talk-mute-toggle") {
      if (target.checked) newConfig.talk_mutes_speaker = true; else delete newConfig.talk_mutes_speaker;
    } else if (target.id === "show-collections-toggle" || target.id === "collection-default-style"
               || target.id === "collection-default-lang"
               || target.classList.contains('collection-lang-check')
               || target.classList.contains('collection-style-check')) {
      newConfig = this._collectionConfigFromForm(newConfig);
    }

    // Use CustomEvent so `detail` is delivered reliably (a plain Event with a
    // manually-attached detail is ignored by newer HA editors, leaving Save
    // greyed out because HA never sees the config change).
    this.dispatchEvent(new CustomEvent("config-changed", {
      detail: { config: newConfig },
      bubbles: true,
      composed: true,
    }));
  }
}

defineCuboaiElement('cuboai-camera-card-editor', CuboAICameraCardEditor);


class CuboAICameraCard extends HTMLElement {
  disconnectedCallback() {
    // The DVR timeline keeps a repaint interval and a ResizeObserver alive;
    // drop both when the card leaves the DOM so a dashboard that is opened and
    // closed repeatedly does not accumulate timers.
    if (this._dvrTick) { clearInterval(this._dvrTick); this._dvrTick = null; }
    if (this._dvrWait) { clearInterval(this._dvrWait); this._dvrWait = null; }
    if (this._dvrNudge) { clearTimeout(this._dvrNudge); this._dvrNudge = null; }
    if (this._dvrResize) { this._dvrResize.disconnect(); this._dvrResize = null; }
    if (this._tsClock) { clearInterval(this._tsClock); this._tsClock = null; }
    if (this._seekTick) { clearInterval(this._seekTick); this._seekTick = null; }
    if (this._playerWait) { clearTimeout(this._playerWait); this._playerWait = null; }
    // Never leave the microphone open on a card nobody is looking at. Checked a
    // moment later, not now: a dashboard that re-flows its columns (masonry, on
    // rotating the phone) takes the card out and puts it straight back, which
    // must not end a talk. A card really gone is still stopped, one task later.
    if (this._mic) setTimeout(() => { if (!this.isConnected && this._mic) this._cuboStopMic('card_removed'); }, 0);
    // A floating window must not wait for the next tick: an iPhone blanks it the
    // moment its video is off the page. One task later, for the same reason as
    // the microphone above (a re-flow takes the card out and puts it back).
    setTimeout(() => { try { cuboaiParkFloating(this); } catch (e) { /* the tick tries again */ } }, 0);
    if (super.disconnectedCallback) super.disconnectedCallback();
  }

  
  static getConfigElement() {
    return document.createElement("cuboai-camera-card-editor");
  }

  static getStubConfig() {
    return { type: "custom:cuboai-camera-card", device_id: "" };
  }

  // A short message over the video (why the mic cannot start, that it is
  // live, why it stopped). ms = 0 keeps it until the next one.
  _cuboNotice(text, ms = 5000) {
    const host = (this.micButton && this.micButton.parentNode) || this;
    if (!this._noticeEl) {
      this._noticeEl = document.createElement('div');
      this._noticeEl.style.cssText = 'position: absolute !important; top: 64px !important; left: 16px !important; right: 16px !important; z-index: 2147483647 !important; background: rgba(0,0,0,0.75) !important; color: #fff !important; padding: 8px 12px !important; border-radius: 8px !important; font-size: 13px !important; line-height: 1.4 !important; pointer-events: none !important;';
    }
    if (this._noticeEl.parentNode !== host) host.appendChild(this._noticeEl);
    this._noticeEl.textContent = text;
    this._noticeEl.style.display = 'block';
    clearTimeout(this._noticeTimer);
    this._noticeTimer = ms > 0 ? setTimeout(() => this._cuboNoticeHide(), ms) : null;
  }

  _cuboNoticeHide() {
    clearTimeout(this._noticeTimer);
    this._noticeTimer = null;
    if (this._noticeEl) this._noticeEl.style.display = 'none';
  }

  // ── Two-way audio ────────────────────────────────────────────────────
  // Tap to talk, tap again to stop. The microphone is captured here as 16 kHz
  // 16-bit mono and streamed over Home Assistant's own websocket to the
  // `cuboai/talk` command, which runs the camera talk in a child process (see
  // the helpers at the top). The video player is never reconfigured for it.
  // The speaker is never touched: talking leaves the room sound exactly as the
  // user and the card's audio setting have it (the phone's echo cancellation
  // keeps its own speaker out of the mic).

  _cuboMicSet(ev) {
    this._micState = cuboaiMicNextState(this._micState || 'idle', ev);
    this._cuboMicPaint();
  }

  _cuboMicPaint() {
    const b = this.micButton;
    if (!b) return;
    const st = this._micState || 'idle';
    const [icon, bg, label] = {
      idle: ['mdi:microphone-off', 'rgba(0, 0, 0, 0.5)', cuboaiT('Talk')],
      connecting: ['mdi:microphone', 'rgba(255, 160, 0, 0.9)', cuboaiT('Connecting… tap to cancel')],
      live: ['mdi:microphone', 'rgba(220, 53, 69, 0.9)', cuboaiT('Live: tap to stop')],
      stopping: ['mdi:microphone-off', 'rgba(0, 0, 0, 0.35)', cuboaiT('Stopping…')],
    }[st];
    b.innerHTML = `<ha-icon icon="${icon}"></ha-icon>`;
    b.style.backgroundColor = bg;
    b.setAttribute('title', label);
    b.setAttribute('aria-label', label);
    // Disabled while stopping: that also spaces out the camera handshakes,
    // which the camera rate-limits.
    b.disabled = st === 'stopping';
    b.style.pointerEvents = st === 'stopping' ? 'none' : '';
    b.style.opacity = st === 'stopping' ? '0.6' : '';
    // Animated through the element itself: the button lives inside the
    // player's shadow root, where the page's @keyframes do not reach.
    if (this._micAnim) { try { this._micAnim.cancel(); } catch (e) { /* gone */ } this._micAnim = null; }
    if (typeof b.animate === 'function') {
      if (st === 'connecting') {
        this._micAnim = b.animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }],
          { duration: 1000, iterations: Infinity });
      } else if (st === 'live') {
        this._micAnim = b.animate([
          { boxShadow: '0 0 0 0 rgba(220, 53, 69, 0.75)' },
          { boxShadow: '0 0 0 14px rgba(220, 53, 69, 0)' },
        ], { duration: 1200, iterations: Infinity });
      }
    }
  }

  // The camera the talk is for: the pinned device, else the camera the live
  // picture was built for (_liveDeviceId). Never re-resolved per tap: an
  // unpinned card finds its speaker as the FIRST match in hass.states, an order
  // that changes when an entity is re-added (an entry reload), and the voice
  // must go to the nursery on screen, not to whichever camera sorts first.
  _cuboMicDeviceId() {
    const pinned = (this._config || {}).device_id;
    if (pinned) return pinned;
    return this._liveDeviceId || null;
  }

  // Read fresh on every send and never kept: the frontend replaces the socket
  // on every reconnect, and a handler id belongs to one connection only.
  _cuboMicSocket() {
    const conn = this._hass && this._hass.connection;
    return conn ? conn.socket : null;
  }

  _cuboMicLabel(mic, text) {
    return mic.dryRun ? `${cuboaiT('TEST MODE — nothing plays at the camera.')} ${text}` : text;
  }

  _cuboMicSay(mic, what) {
    const text = cuboaiMicErrorText(what);
    if (!text) return;
    mic.noticed = true;
    this._cuboNotice(text, 8000);
  }

  _cuboMedia() {
    const root = this.content ? (this.content.shadowRoot || this.content) : null;
    if (!root || typeof root.querySelector !== 'function') return {};
    return { video: root.querySelector('video'), audio: root.querySelector('audio'), icon: root.querySelector('.volume') };
  }

  async _cuboStartMic() {
    if ((this._micState || 'idle') !== 'idle' || this._mic) return;
    if (!cuboaiMicCanCapture(window)) {
      const where = (window.location && window.location.origin) || '';
      this._cuboNotice(cuboaiMicErrorText(window.isSecureContext ? 'no_capture' : 'insecure', where), 12000);
      return;
    }
    const deviceId = this._cuboMicDeviceId();
    const conn = this._hass && this._hass.connection;
    if (!deviceId || !conn || typeof conn.subscribeMessage !== 'function') {
      this._cuboNotice(cuboaiMicErrorText('no_camera'), 6000);
      return;
    }
    const dryRun = cuboaiMicDryRunAsked(window.__cuboaiMicDryRun) ||
      cuboaiMicDryRunAsked((this._config || {}).talk_dry_run);
    const mic = {
      deviceId, dryRun, conn, handlerId: null, timers: [], sent: 0, dropped: 0,
      closed: false, chunk: cuboaiMicChunker(CUBOAI_MIC_CHUNK),
    };
    mic.endedP = new Promise((resolve) => { mic.endedResolve = resolve; });
    this._mic = mic;
    this._cuboMicSet('tap');
    this._cuboNotice(this._cuboMicLabel(mic, cuboaiT('Connecting to the camera…')), 0);
    // iOS starts audio only inside the tap itself: create and resume the
    // context synchronously, BEFORE anything is awaited. No sampleRate option:
    // Firefox refuses a microphone on a context of another rate, and a
    // Bluetooth headset on iOS changes the hardware rate.
    try {
      mic.ctx = new (window.AudioContext || window.webkitAudioContext)();
      Promise.resolve(mic.ctx.resume()).catch(() => {});
    } catch (e) {
      return this._cuboMicFail(mic, e);
    }
    try {
      mic.stream = await this._cuboMicGetStream();
      if (mic.closed) return this._cuboMicTeardown(mic);    // cancelled at the permission prompt
      await this._cuboMicCapture(mic);
      if (mic.closed) return this._cuboMicTeardown(mic);
    } catch (e) {
      return this._cuboMicFail(mic, e);
    }
    this._cuboMicArm(mic);
    if (mic.closed) return;                               // ended by the state the arming found
    this._cuboTalkMuteOn(mic);
    // Only now is the talk opened: a refused or missing microphone never
    // makes the camera's speaker click. `resubscribe: false` -- after a
    // reconnect the frontend would otherwise quietly re-open a talk that
    // nobody is holding.
    const msg = { type: 'cuboai/talk', device_id: deviceId, sample_rate: CUBOAI_MIC_RATE, dry_run: dryRun };
    mic.timers.push(setTimeout(() => {
      if (this._micState === 'connecting') this._cuboMicEnd(mic, 'camera_timeout');
    }, CUBOAI_MIC_NO_LIVE_MS));
    mic.timers.push(setTimeout(() => this._cuboMicEnd(mic, 'max_duration'), CUBOAI_MIC_BACKUP_MS));
    let timer = null;
    try {
      const pending = conn.subscribeMessage((ev) => this._cuboMicEvent(mic, ev), msg, { resubscribe: false });
      // Registered first, so it runs before the race below resumes. A talk
      // that is accepted after a stop or a timeout is released at once.
      pending.then((unsub) => {
        mic.unsub = unsub;
        if (mic.closed) this._cuboMicRelease(mic);
      }, () => {});
      await Promise.race([pending, new Promise((resolve, reject) => {
        timer = setTimeout(() => reject({ code: 'timeout' }), CUBOAI_MIC_SUBSCRIBE_MS);
      })]);
    } catch (e) {
      return this._cuboMicFail(mic, e);
    } finally {
      clearTimeout(timer);
    }
  }

  async _cuboMicGetStream() {
    const md = navigator.mediaDevices;
    try {
      return await md.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      // Constraints some devices cannot meet: take whatever microphone there is.
      if (e && (e.name === 'OverconstrainedError' || e.name === 'TypeError')) return md.getUserMedia({ audio: true });
      throw e;
    }
  }

  // source -> 2x low-pass 7.2 kHz (only above 17.6 kHz) -> tap -> Gain(0) ->
  // destination. The silent gain keeps the graph pulled without playing the
  // microphone back. The tap is an AudioWorklet from a Blob URL, or a
  // ScriptProcessor where worklets are missing or refuse to load.
  async _cuboMicCapture(mic) {
    const ctx = mic.ctx;
    const src = ctx.createMediaStreamSource(mic.stream);
    mic.nodes = [src];
    let head = src;
    if (ctx.sampleRate > CUBOAI_MIC_LOWPASS_ABOVE) {
      for (let i = 0; i < 2; i++) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 7200;
        lp.Q.value = 0.707;
        head.connect(lp);
        head = lp;
        mic.nodes.push(lp);
      }
    }
    const sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    mic.nodes.push(sink);
    const resample = cuboaiMicResampler(ctx.sampleRate, CUBOAI_MIC_RATE);   // the REAL rate
    const onPcm = (f32) => this._cuboMicSend(mic, resample(f32));
    let tap = null;
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      const url = URL.createObjectURL(new Blob([CUBOAI_MIC_WORKLET_SRC], { type: 'application/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
        tap = new AudioWorkletNode(ctx, 'cuboai-mic-tap', {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
          channelCount: 1, channelCountMode: 'explicit',
        });
        tap.port.onmessage = (ev) => onPcm(ev.data);
        mic.path = 'worklet';
      } catch (e) {
        tap = null;
        console.warn('CuboAI mic: AudioWorklet unavailable, using ScriptProcessor', e);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (!tap) {
      tap = ctx.createScriptProcessor(2048, 1, 1);
      tap.onaudioprocess = (ev) => {
        onPcm(ev.inputBuffer.getChannelData(0));
        ev.outputBuffer.getChannelData(0).fill(0);
      };
      mic.path = 'script';
    }
    mic.tap = tap;
    mic.nodes.push(tap);
    if (mic.closed) return;
    head.connect(tap);
    tap.connect(sink);
  }

  // Every way a talk can end without a tap on the button.
  _cuboMicArm(mic) {
    const end = (reason) => () => this._cuboMicEnd(mic, reason);
    const track = mic.stream.getAudioTracks ? mic.stream.getAudioTracks()[0] : null;
    if (track) track.onended = end('track_ended');     // the OS or another app took the mic
    mic.onVis = () => { if (document.visibilityState === 'hidden') this._cuboMicEnd(mic, 'hidden'); };
    document.addEventListener('visibilitychange', mic.onVis);
    // Handler ids die with the socket; there is no automatic restart after a
    // reconnect -- a talk nobody asked for again must not resume. Armed until
    // the talk is fully released: a drop while _cuboStopMic waits for `ended`
    // ends that wait too (`ended` can no longer arrive), and nothing is
    // unsubscribed after it (_cuboMicRelease).
    mic.onDisc = () => {
      mic.connLost = true;
      mic.endedResolve();
      this._cuboMicEnd(mic, 'disconnected');
    };
    try { mic.conn.addEventListener('disconnected', mic.onDisc); } catch (e) { /* old frontend */ }
    const onState = () => {
      const s = mic.ctx.state;
      if (s === 'interrupted' || s === 'closed') this._cuboMicEnd(mic, 'audio_interrupted');
      else if (s === 'suspended') Promise.resolve(mic.ctx.resume()).catch(() => {});
    };
    mic.ctx.onstatechange = onState;
    // What changed while the microphone and the worklet were loading has
    // already fired (or never will): look now, before the talk is opened. A
    // phone locked during the permission prompt must not start a talk that
    // only the server's idle timer would end.
    if (document.visibilityState === 'hidden') this._cuboMicEnd(mic, 'hidden');
    else if (track && track.readyState === 'ended') this._cuboMicEnd(mic, 'track_ended');
    else onState();
  }

  _cuboMicDisarm(mic) {
    mic.timers.forEach((t) => clearTimeout(t));
    mic.timers = [];
    if (mic.onVis) document.removeEventListener('visibilitychange', mic.onVis);
    if (mic.onDisc) { try { mic.conn.removeEventListener('disconnected', mic.onDisc); } catch (e) { /* old frontend */ } }
    mic.onVis = mic.onDisc = null;
  }

  // Release the microphone completely: tracks stopped and the context CLOSED.
  // HA's own recorder only suspends and disables the track, which keeps the
  // iOS play-and-record audio session (and the orange dot) alive. Safe to
  // call again, e.g. for a stream that arrived after a cancel.
  // Option `talk_mutes_speaker` (off by default): mute the room's sound on
  // this device while talking, so the phone's speaker is not heard back
  // through the camera. Only the video element is touched; the player's own
  // speaker icon follows it (volumechange), so icon and sound never disagree.
  // Nothing is saved: not in this browser, not in the shared setting. Setting
  // `isMuted` makes the card's own unmute paths (the watchdog, a recording
  // swap, a rebuilt video) stand down for the talk.
  _cuboTalkMuteOn(mic) {
    if (!this._config || this._config.talk_mutes_speaker !== true || mic.talkMute) return;
    const { video, audio } = this._cuboMedia();
    mic.talkMute = { wasMuted: video ? video.muted : this.isMuted, wasIsMuted: this.isMuted, touched: false };
    this.isMuted = true;
    if (video) video.muted = true;
    if (audio) audio.muted = true;
  }

  // Back to what the speaker was before the talk -- unless the user tapped the
  // speaker during it: that choice stands. The unmute runs inside the stop tap
  // when there is one (iOS unmutes a playing video only in a gesture); when the
  // talk ended by itself and the browser pauses the video for it, the picture
  // goes on muted and the next tap brings the sound back.
  _cuboTalkMuteOff(mic) {
    const tm = mic && mic.talkMute;
    if (!tm) return;
    mic.talkMute = null;
    const { video, audio } = this._cuboMedia();
    if (tm.touched) {
      if (video) this.isMuted = video.muted;
      return;
    }
    this.isMuted = tm.wasIsMuted;
    if (tm.wasMuted || !video) return;
    const inTap = !!(navigator.userActivation && navigator.userActivation.isActive);
    video.muted = false;
    if (audio) audio.muted = false;
    if (video.paused) Promise.resolve(video.play()).catch(() => {});
    if (inTap) return;
    setTimeout(() => {
      if (!video.paused || (this._mic && this._mic.talkMute)) return;
      this._soundNeedsGesture = true;
      this.isMuted = true;
      video.muted = true;
      if (audio) audio.muted = true;
      Promise.resolve(video.play()).catch(() => {});
      if (this._armGestureUnmute) this._armGestureUnmute();
      // Added to a notice that is up (why the talk ended), never in its place.
      const hint = cuboaiT('Tap 🔈 to hear the room.');
      const up = this._noticeEl && this._noticeEl.style.display !== 'none' ? this._noticeEl.textContent : '';
      this._cuboNotice(up ? `${up} ${hint}` : hint, up ? 8000 : 6000);
    }, 250);
  }

  _cuboMicTeardown(mic) {
    this._cuboTalkMuteOff(mic);
    const tap = mic.tap;
    if (tap) {
      try { if (tap.port) { tap.port.onmessage = null; tap.port.postMessage('stop'); } } catch (e) { /* closed */ }
      tap.onaudioprocess = null;
    }
    (mic.nodes || []).forEach((n) => { try { n.disconnect(); } catch (e) { /* never connected */ } });
    mic.nodes = [];
    if (mic.stream) {
      try { mic.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); }); } catch (e) { /* gone */ }
    }
    if (mic.ctx) {
      mic.ctx.onstatechange = null;
      try { if (mic.ctx.state !== 'closed') Promise.resolve(mic.ctx.close()).catch(() => {}); } catch (e) { /* gone */ }
    }
  }

  _cuboMicSend(mic, pcm) {
    const st = this._micState;
    if (mic.closed || this._mic !== mic || mic.handlerId == null || (st !== 'connecting' && st !== 'live')) return;
    for (const chunk of mic.chunk(pcm)) {
      const sock = this._cuboMicSocket();
      if (cuboaiMicSendGate(sock) !== 'ok') { mic.dropped += 1; continue; }
      try {
        sock.send(cuboaiMicFrame(mic.handlerId, chunk));
        mic.sent += 1;
      } catch (e) {
        mic.dropped += 1;
      }
    }
  }

  _cuboMicEvent(mic, ev) {
    if (!ev) return;
    if (ev.type === 'ended') {
      // Also while stopping: _cuboStopMic is waiting for exactly this.
      mic.ended = ev;
      mic.endedResolve();
      // Already stopping: whatever was said about it (an `error`) stands.
      if (mic.closed) return;
      if (ev.reason !== 'client_end') this._cuboMicSay(mic, ev.reason || 'internal');
      this._cuboStopMic(ev.reason || 'ended', mic);
      return;
    }
    if (mic.closed || this._mic !== mic) return;
    if (ev.type === 'started') {
      if (mic.dryRun && ev.dry_run !== true) {
        // Asked for a test and got a real talk: send it nothing, end it now.
        this._cuboMicSay(mic, 'dry_run_refused');
        this._cuboStopMic('dry_run_refused', mic);
        return;
      }
      const id = Number(ev.handler_id);
      if (!Number.isInteger(id) || id < 1 || id > 255) {
        this._cuboMicSay(mic, 'internal');
        this._cuboStopMic('internal', mic);
        return;
      }
      mic.handlerId = id;
      // End our side a second before the server's own cap, so no frame is
      // ever sent to a handler it has already dropped.
      const cap = Number(ev.max_secs);
      if (cap > 0) {
        mic.timers.push(setTimeout(() => this._cuboMicEnd(mic, 'max_duration'), Math.max(1, cap - 1) * 1000));
      }
    } else if (ev.type === 'live') {
      this._cuboMicSet('live');
      const how = mic.dryRun ? ` (${mic.path}, ${mic.ctx.sampleRate} Hz)` : '';
      this._cuboNotice(this._cuboMicLabel(mic, cuboaiT('Live — speak now. Tap to stop') + how), mic.dryRun ? 0 : 5000);
    } else if (ev.type === 'status') {
      // Debug only. In test mode it shows the audio really flows.
      mic.status = ev;
      if (mic.dryRun && this._micState === 'live') {
        this._cuboNotice(this._cuboMicLabel(mic, `Live (${mic.path}, ${mic.ctx.sampleRate} Hz): ` +
          `${mic.sent} sent, ${mic.dropped} dropped here; camera frames ${ev.speech}.`), 0);
      }
    } else if (ev.type === 'error') {
      // The server ends this talk itself; `ended` follows.
      mic.serverError = ev.code || 'internal';
      this._cuboMicSay(mic, ev.code ? ev : 'internal');
      this._cuboStopMic(mic.serverError, mic);
    }
  }

  // A stop that did not come from the button: say why, then stop.
  _cuboMicEnd(mic, reason) {
    if (mic.closed || this._mic !== mic) return;
    this._cuboMicSay(mic, reason);
    this._cuboStopMic(reason, mic);
  }

  _cuboMicFail(mic, e) {
    if (!mic.closed) this._cuboMicSay(mic, e);
    this._cuboMicTeardown(mic);
    return this._cuboStopMic('error', mic);
  }

  // The unsubscribe, once -- and never after the connection dropped. Home
  // Assistant ended the talk when the socket closed, and the frontend has
  // already forgotten this command: after its reconnect the command ids start
  // again, so the old id may now be another card's subscription, which this
  // unsubscribe would cancel.
  _cuboMicRelease(mic) {
    if (!mic.unsub || mic.released || mic.connLost) return Promise.resolve();
    mic.released = true;
    return Promise.resolve().then(() => mic.unsub()).catch(() => { /* already gone server-side */ });
  }

  // Idempotent. Capture first and completely, then the talk: a 1-byte end
  // message, up to 4 s for the server's `ended`, then unsubscribe. After a
  // dropped connection there is nobody to tell: Home Assistant ends the talk
  // itself when the socket closes.
  async _cuboStopMic(reason = 'client_end', mic = this._mic) {
    if (!mic || mic.closed) return;
    mic.closed = true;
    if (this._mic === mic) this._cuboMicSet('stop');
    if (!mic.noticed) this._cuboNoticeHide();
    // The stop paths stay armed until the end (every one is a no-op once
    // `closed`): a dropped connection must still cut the wait below short.
    this._cuboMicTeardown(mic);
    let endSent = false;
    if (reason !== 'disconnected' && mic.handlerId != null && !mic.ended && !mic.serverError) {
      const sock = this._cuboMicSocket();
      if (cuboaiMicSendGate(sock) !== 'closed') {
        try { sock.send(cuboaiMicEndFrame(mic.handlerId)); endSent = true; } catch (e) { /* socket closing */ }
      }
    }
    mic.handlerId = null;
    if (reason !== 'disconnected' && !mic.ended && (endSent || mic.serverError)) {
      let wait = null;
      await Promise.race([mic.endedP, new Promise((resolve) => { wait = setTimeout(resolve, CUBOAI_MIC_ENDED_WAIT_MS); })]);
      clearTimeout(wait);
    }
    await this._cuboMicRelease(mic);
    this._cuboMicDisarm(mic);
    if (this._mic === mic) {
      this._mic = null;
      this._cuboMicSet('stopped');
    }
  }

  // ── Shared per-camera settings (synced across all devices via the media
  //    library sensor + cuboai.save_settings service) ─────────────────────
  _findLibrarySensor() {
    if (!this._hass || !this._hass.states) return null;
    for (const k in this._hass.states) {
      if (k.startsWith('sensor.cuboai_media_library')) return this._hass.states[k];
    }
    return null;
  }
  _getSharedSetting(deviceId, key) {
    const lib = this._findLibrarySensor();
    const s = lib && lib.attributes && lib.attributes.settings && lib.attributes.settings[deviceId];
    return s ? s[key] : undefined;
  }
  _setSharedSetting(deviceId, patch) {
    try {
      const lib = this._findLibrarySensor();
      const all = (lib && lib.attributes && lib.attributes.settings)
        ? JSON.parse(JSON.stringify(lib.attributes.settings)) : {};
      all[deviceId] = Object.assign({}, all[deviceId] || {}, patch);
      this._settingsWriteTs = Date.now();
      if (this._hass) this._hass.callService('cuboai', 'save_settings', { settings: all });
    } catch (e) {}
  }

  set hass(hass) {
    cuboaiSetLanguage(hass);
    if (this._error) {
      this.innerHTML = `<div style="background: #fee; border: 1px solid #fcc; color: #c00; padding: 15px; border-radius: 8px;"><h3>${cuboaiT('CuboAI Card Configuration Error')}</h3><p>${this._error.message}</p><pre>${this._error.stack}</pre></div>`;
      return;
    }
    try {
      if (!hass || !hass.states) return;
      this._hass = hass;
      
      // This card only hosts the card whose video is in a floating window
      // (cuboaiFloatingHost): that one does all the work.
      if (this._proxy) { this._proxy.hass = hass; return; }
      if (!this.content) {
        const host = cuboaiFloatingHost(this);
        if (host) {
          this._proxy = host;
          this.style.display = 'block';
          this.appendChild(host);
          cuboaiParkFloating(host);                        // its player back into it, at once
          host.hass = hass;
          return;
        }
      }

      let deviceId = this._config?.device_id;
      this._speakerEntityId = null;
      this._lullabyEntityId = null;
      
      for (const entity_id in hass.states) {
        if (entity_id.startsWith('media_player.') && entity_id.endsWith('_speaker')) {
          const state = hass.states[entity_id];
          if (state.attributes && state.attributes.device_id) {
            if (!deviceId || deviceId === state.attributes.device_id) {
              deviceId = state.attributes.device_id;
              this._speakerEntityId = entity_id;
              break;
            }
          }
        }
      }

      if (this._speakerEntityId) {
        const candidate = this._speakerEntityId.replace('_speaker', '_lullaby');
        if (hass.states[candidate]) {
          this._lullabyEntityId = candidate;
        } else {
          // Fallback search
          for (const entity_id in hass.states) {
            if (entity_id.startsWith('media_player.') && entity_id.endsWith('_lullaby')) {
              this._lullabyEntityId = entity_id;
              break;
            }
          }
        }
      }

      if (!this.content) {
        this.style.display = 'block';
        this.style.position = 'relative';
        if (!deviceId || !this._speakerEntityId) return;

      const savedMuted = localStorage.getItem(`cuboai_muted_${deviceId}`);
      const defaultMuteState = this._config?.default_mute_state || 'remember';
      
      // Decide whether the user ultimately wants SOUND (unmuted) or silence.
      const wantUnmuted = cuboaiWantUnmuted(defaultMuteState, this._getSharedSetting(deviceId, 'muted'), savedMuted);
      // The state the player starts in (cuboaiStartMuted): muted everywhere
      // but Apple, where the setting itself is the starting state.
      this.isMuted = cuboaiStartMuted(wantUnmuted, navigator.vendor);
      this._wantUnmuted = wantUnmuted;

      // Resolve the camera by attribute (#89). Bail out visibly rather than
      // streaming from a fabricated URL: if no CuboAI camera entity exists the
      // camera platform did not load, so nothing is listening on any port.
      // `set hass` re-runs on every state update, so this self-heals as soon as
      // the entity appears (HA startup race).
      const found = cuboaiFindCameraState(hass, deviceId);
      if (!found) {
        if (!this._noCamEl) {
          this._noCamEl = document.createElement('div');
          this._noCamEl.style.cssText = 'background: #fee; border: 1px solid #fcc; color: #c00; padding: 15px; border-radius: 8px;';
          this.appendChild(this._noCamEl);
        }
        this._noCamEl.innerHTML =
          `<h3>${cuboaiT('CuboAI camera unavailable')}</h3>` +
          `<p>${deviceId ? cuboaiT('No camera entity was found for device {device}.', { device: `<code>${deviceId}</code>` }) : cuboaiT('No camera entity was found.')}</p>` +
          `<p>${cuboaiT('Check Settings &rarr; Devices &amp; Services &rarr; CuboAI (the camera platform may have failed to load), and the Home Assistant log for {message}.',
            { message: '<code>CuboAI go2rtc is not running</code>' })}</p>`;
        return;
      }
      if (this._noCamEl) {
        this._noCamEl.remove();
        this._noCamEl = null;
      }

      // The poster (camera's last snapshot, shown while (re)connecting instead
      // of a black frame) comes from the entity's entity_picture — an
      // access-token URL served by HA, so it works from any device.
      const webrtcConfig = cuboaiWebrtcConfig(found, this.isMuted);

      // Two-way audio button: tap to talk, tap again to stop (_cuboStartMic).
      if (!this.micButton) {
        this.micButton = document.createElement('ha-icon-button');
        // Visible. It was created `display: none !important` and nothing ever
        // revealed it, so no install had a mic button. box-shadow is not
        // !important: the live state animates it (_cuboMicPaint).
        this.micButton.style.cssText = 'position: absolute !important; top: 16px !important; left: 16px !important; z-index: 2147483647 !important; border-radius: 50% !important; color: white !important; box-shadow: 0 4px 6px rgba(0,0,0,0.3); transition: all 0.2s !important; display: inline-flex !important; align-items: center; justify-content: center; cursor: pointer;';
        // Never touches the video player: no reconfigure, no reconnect.
        this.micButton.addEventListener('click', () => {
          const st = this._micState || 'idle';
          if (st === 'idle') this._cuboStartMic();
          else if (st === 'connecting' || st === 'live') this._cuboStopMic('client_end');
          // 'stopping': ignored until the talk has really ended.
        });
        this._cuboMicPaint();
      }
      
      if (!this.bpmOverlay) {
        this.bpmOverlay = document.createElement('div');
        this.bpmOverlay.style.cssText = 'position: absolute !important; top: 16px !important; left: 50% !important; transform: translateX(-50%) !important; z-index: 2147483647 !important; color: white !important; text-shadow: 1px 1px 3px black !important; font-weight: bold !important; font-size: 14px !important; pointer-events: none !important; background: rgba(0,0,0,0.3) !important; padding: 4px 10px !important; border-radius: 12px !important; align-items: center; justify-content: center;';
        this.appendChild(this.bpmOverlay);
      }
      
      // ── DVR timeline ────────────────────────────────────────────────
      // A scrub bar over the camera's own recording: hour ticks, a draggable
      // playhead, and the moment under it shown above. Releasing the playhead
      // asks cuboai.play_recording for that moment, and the Recording camera
      // entity plays it. Hidden unless the integration exposes that entity, so
      // older installs are unaffected.
      if (!this.dvrBar && this._config && this._config.show_timeline !== false) {
        // Measured against a real camera, twice, with opposite results: on
        // 2026-08-07 (light recording) 48h back returned frames; on 2026-08-10
        // (baby-presence detection on, heavy recording) everything before
        // roughly LOCAL MIDNIGHT was gone, and the boundary held still all
        // day — the camera stores whole per-day files and drops the oldest
        // day under space pressure. Retention is therefore "some whole days,
        // possibly just today", so the default span is one day; raise
        // timeline_hours if your SD card demonstrably holds more. The bar
        // also LEARNS its dead zone (see covNote below) and dims it.
        const HOURS = Number(this._config.timeline_hours) || 18;   // span shown
        // A minute of footage then silence looked like playback had failed.
        // Fifteen minutes is long enough to watch something; the bar restarts
        // it wherever you drop the playhead next.
        const PLAY_SECONDS = Number(this._config.timeline_play_seconds) || 900;
        // The freshest minute is still being written and will not play, so the
        // right-hand edge stops short of "now" rather than offering a moment
        // the camera will refuse.
        const EDGE_LAG_S = 120;
        // Painted faintly on the ruler so a phone screenshot settles "which
        // card build is this client actually running" — hours of cache-forensics
        // this session were exactly that question. Keep in sync with manifest.
        const CARD_VERSION = 'v2.6.82';

        const bar = document.createElement('div');
        bar.className = 'cuboai-dvr';
        bar.style.cssText = 'position:relative;width:100%;background:#000;color:#fff;' +
          'padding:6px 0 10px;font-family:inherit;user-select:none;touch-action:none;';

        const head0 = document.createElement('div');
        head0.style.cssText = 'display:flex;align-items:center;gap:10px;padding:0 12px 6px;';
        const stamp = document.createElement('div');
        stamp.style.cssText = 'font-size:13px;opacity:.9;flex:1 1 auto;';
        // Returning to live needs its own control. Dragging the playhead back
        // to the right-hand edge is fiddly on a phone and impossible to hit
        // exactly, so there was no reliable way out of playback.
        const liveBtn = document.createElement('button');
        liveBtn.textContent = cuboaiT('● LIVE');
        liveBtn.style.cssText = 'flex:0 0 auto;background:none;border:1px solid #03dac6;' +
          'color:#03dac6;border-radius:12px;padding:3px 10px;font:inherit;font-size:12px;' +
          'cursor:pointer;';
        head0.appendChild(stamp);
        head0.appendChild(liveBtn);
        bar.appendChild(head0);

        const track = document.createElement('div');
        track.style.cssText = 'position:relative;height:46px;margin:0 12px;cursor:ew-resize;';
        bar.appendChild(track);

        const ruler = document.createElement('canvas');
        ruler.style.cssText = 'width:100%;height:46px;display:block;';
        track.appendChild(ruler);

        const head = document.createElement('div');
        head.style.cssText = 'position:absolute;top:0;bottom:0;width:2px;background:#03dac6;' +
          'pointer-events:none;';
        const knob = document.createElement('div');
        knob.style.cssText = 'position:absolute;top:-6px;left:50%;transform:translateX(-50%);' +
          'width:14px;height:14px;border-radius:50%;background:#03dac6;';
        head.appendChild(knob);
        track.appendChild(head);

        // frac 0..1 across the visible span; 1 = the recent edge.
        let frac = 1;
        const FULL_SPAN_MS = HOURS * 3600 * 1000;
        const edgeAt = () => Date.now() - EDGE_LAG_S * 1000;
        // The bar CLAMPS itself to what the camera actually still holds: once
        // a seek has come back empty (emptyMax learned, see covNote below),
        // the left edge moves to that moment — the same window the official
        // app's own bar shows — and keeps tracking it as the camera prunes
        // oldest hours (observed sliding ~18-20h under heavy recording).
        // timeline_hours is the UPPER bound, not a promise.
        const spanNow = () => {
          const cov = covGet(this._dvrDev || (this._config || {}).device_id);
          if (cov && cov.emptyMax != null) {
            const s = edgeAt() - cov.emptyMax;
            if (s > 1800 * 1000 && s < FULL_SPAN_MS) return s;
          }
          return FULL_SPAN_MS;
        };
        const timeAt = (f) => new Date(edgeAt() - (1 - f) * spanNow());

        // Learned DVR coverage. The camera drops whole day-files under space
        // pressure, so part of the bar can be dead space that only reveals
        // itself when a seek comes back empty. Remember, per camera, the
        // newest moment known EMPTY (emptyMax) and the oldest known to PLAY
        // (okMin); the ruler dims everything at or before emptyMax. A later
        // success older than emptyMax contradicts it (the gap was privacy
        // mode, not rotation) and clears the mark.
        const covKey = (dev) => `cuboai_dvr_gap_${dev}`;
        const covGet = (dev) => {
          try { return JSON.parse(localStorage.getItem(covKey(dev)) || 'null'); } catch (e) { return null; }
        };
        const covNote = (dev, kind, tMs) => {
          if (!dev) return;
          const c = covGet(dev) || { emptyMax: null, okMin: null };
          if (kind === 'ok') {
            c.okMin = c.okMin == null ? tMs : Math.min(c.okMin, tMs);
            if (c.emptyMax != null && c.emptyMax >= tMs) c.emptyMax = null;
          } else if (c.okMin == null || tMs < c.okMin) {
            c.emptyMax = c.emptyMax == null ? tMs : Math.max(c.emptyMax, tMs);
          }
          try { localStorage.setItem(covKey(dev), JSON.stringify(c)); } catch (e) { /* private mode */ }
        };

        const drawRuler = () => {
          const w = track.clientWidth || 300;
          const dpr = window.devicePixelRatio || 1;
          ruler.width = w * dpr; ruler.height = 46 * dpr;
          const g = ruler.getContext('2d');
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          g.clearRect(0, 0, w, 46);
          const end = edgeAt(), start = end - spanNow();
          g.fillStyle = 'rgba(255,255,255,0.28)';
          g.font = '9px sans-serif';
          g.textAlign = 'right';
          g.fillText(CARD_VERSION, w - 3, 44);
          g.textAlign = 'left';
          // Dim the learned dead zone (rotated-away footage) before drawing
          // ticks over it, so scrubbing there is visibly a long shot.
          const cov = covGet(this._dvrDev || (this._config || {}).device_id);
          if (cov && cov.emptyMax != null && cov.emptyMax > start) {
            const x = Math.min(w, ((cov.emptyMax - start) / spanNow()) * w);
            g.fillStyle = 'rgba(255, 99, 99, 0.12)';
            g.fillRect(0, 0, x, 46);
          }
          // Tick spacing has to follow the span. Fifteen minutes was right for
          // a 12-hour bar and is 288 unreadable ticks across three days, so
          // pick the finest step that still leaves ticks ~8px apart, and label
          // roughly every sixth one.
          const MIN_PX = 8;
          const STEPS = [5, 15, 30, 60, 120, 180, 360, 720, 1440].map((m) => m * 60000);
          const step = STEPS.find((s) => (s / spanNow()) * w >= MIN_PX) || STEPS[STEPS.length - 1];
          const labelEvery = Math.max(1, Math.round((w / 6) / ((step / spanNow()) * w)));
          const overADay = spanNow() > 26 * 3600 * 1000;

          const first = Math.ceil(start / step) * step;
          g.textAlign = 'center';
          g.font = '10px system-ui, sans-serif';
          let i = 0;
          for (let t = first; t <= end; t += step, i++) {
            const x = ((t - start) / spanNow()) * w;
            const at = new Date(t);
            const major = i % labelEvery === 0;
            g.strokeStyle = major ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.35)';
            g.beginPath();
            g.moveTo(x, major ? 22 : 30); g.lineTo(x, 44); g.stroke();
            if (major) {
              g.fillStyle = 'rgba(255,255,255,.85)';
              // Centred text runs off both ends of the canvas -- the first
              // label was rendering as "d, 15" instead of "Wed, 15". Pull the
              // edge labels inside instead of letting them clip.
              g.textAlign = x < 28 ? 'left' : (x > w - 28 ? 'right' : 'center');
              // Across more than a day, an hour alone is ambiguous: 03:00 today
              // and 03:00 yesterday look identical on the same bar.
              g.fillText(
                overADay
                  ? at.toLocaleString(cuboaiDateLocale(), { weekday: 'short', hour: '2-digit' })
                  : at.toLocaleTimeString(cuboaiDateLocale(), { hour: '2-digit', minute: '2-digit' }),
                x, 14
              );
            }
          }
        };

        const paint = () => {
          const w = track.clientWidth || 300;
          head.style.left = (frac * w) + 'px';
          const at = timeAt(frac);
          const live = frac > 0.999;
          // Bound the picker to what the camera still holds, and keep it in
          // step with the playhead so the two controls never disagree.
          when.min = asLocalInput(new Date(edgeAt() - spanNow()));
          when.max = asLocalInput(new Date(edgeAt()));
          // Filled even while live: an empty box gives you nothing to adjust
          // from and no hint of the format it wants. Never while it has focus
          // though -- paint() also runs on a 30s tick and on resize, and would
          // overwrite a time you were halfway through typing.
          if (document.activeElement !== when) when.value = asLocalInput(at);
          // While playback runs the 1s clock owns the stamp, so the 30s repaint
          // must not overwrite the running timecode with a static date label.
          // BUT a DRAG is the exception: the label must PREVIEW the moment under
          // the playhead as you move it, otherwise it keeps showing the playing
          // position and a reverse-drag looks like "the time isn't changing"
          // (the small picker box tracked the drag, the big label did not).
          if (!this._dvrPlaying || this._dvrDragging) {
            stamp.textContent = live
              ? cuboaiT('Live')
              : at.toLocaleString(cuboaiDateLocale(), { month: '2-digit', day: '2-digit',
                                        hour: '2-digit', minute: '2-digit', second: '2-digit' });
          }
        };

        const seek = (clientX) => {
          const r = track.getBoundingClientRect();
          frac = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
          paint();
        };

        // Point the picture that is already on screen at an entity. Swapping
        // the child's config is what keeps playback inside THIS card: the
        // alternative -- and what this did before -- was to leave the recording
        // playing on a separate entity you had to add a second card for.
        const showEntity = (entityId, muted) => {
          if (!this.content || !this.content.setConfig) return false;
          const found = { entityId, state: (this._hass.states || {})[entityId] };
          const cfg = cuboaiWebrtcConfig(found, muted);
          this._dvrEntity = entityId;
          // The card's own switch to or from a recording: not a reconnect, so
          // no frozen live picture labelled "Reconnecting…" over it.
          const bridged = this._cuboMedia().video;
          if (bridged && bridged.__cuboBridge && bridged.__cuboBridge.quiet) bridged.__cuboBridge.quiet();
          this.content.setConfig(cfg);
          this.content.hass = this._hass;
          // setConfig alone never re-dials: the player's onconnect() refuses
          // while a ws/pc is active, and with `background: true` (which keeps
          // sound alive minimized) there are no visibility disconnects left to
          // apply the new entity by accident — the picture silently stayed
          // live while the bar said "Playing". Force the same reload cycle the
          // player's own stream-switch button uses (disconnect, then reconnect
          // with the new config). One fixed 150ms delay was NOT enough: over a
          // remote connection (4G / Nabu Casa) the old WebSocket takes longer
          // than that to actually close, onconnect() still saw it and refused,
          // and the picture froze on the last live frame. Poll until the old
          // connection is really gone (up to ~5s), then dial.
          if (this.content.ondisconnect && this.content.onconnect) {
            this.content.ondisconnect();
            let tries = 0;
            const content = this.content;
            clearInterval(this._dvrRedial);
            this._dvrRedial = setInterval(() => {
              tries += 1;
              const busy = content.ws || content.pc;
              if (!busy || tries >= 25) {
                clearInterval(this._dvrRedial);
                this._dvrRedial = null;
                try { content.onconnect(); } catch (e) { /* best-effort */ }
                // The swapped stream arrives into a video element whose
                // autoplay moment was consumed by the live view, and the
                // card's unmute logic deliberately skips play() when the user
                // muted (or on Apple). Nothing else starts the new stream —
                // MSE buffers fill while the element sits PAUSED on its last
                // live frame (verified live: buffers full, paused: true; one
                // play() un-froze it). Kick play() once the new source has
                // data, keeping whatever mute state the user chose.
                setTimeout(() => {
                  const v = content.video;
                  if (!v) return;
                  // The reused video element also keeps the PREVIOUS stream's
                  // mute state — a live view muted by the user stayed muted
                  // through the swap, so recorded playback ran silent. Order
                  // matters and iOS dictates it: an UNMUTED play() outside a
                  // live tap is rejected there and can blank the picture
                  // entirely. So: always START muted (never black), then try
                  // lifting the mute; where the platform refuses, playback
                  // continues muted and the speaker icon (a real tap) brings
                  // the sound — same UX as the live view.
                  const go = () => {
                    v.muted = true;
                    const p = v.play();
                    Promise.resolve(p).then(() => {
                      if (muted) return;      // swap asked for silence — keep it
                      v.muted = false;
                      const q = v.play();
                      if (q && q.catch) q.catch(() => { v.muted = true; v.play().catch(() => {}); });
                    }).catch(() => {});
                  };
                  v.addEventListener('loadeddata', go, { once: true });
                  if (v.readyState >= 2) go();
                }, 300);
              }
            }, 200);
          }
          return true;
        };

        const goLive = () => {
          frac = 1;
          this._dvrPlaying = false;
          this._dvrShownMs = null;   // back to live: badge shows wall-clock again
          clearInterval(this._dvrWait); this._dvrWait = null;
          clearInterval(this._dvrClock); this._dvrClock = null;
          const live = cuboaiFindCameraState(this._hass, (this._config || {}).device_id);
          if (live) showEntity(live.entityId, this.isMuted);
          this._dvrEntity = null;
          liveBtn.style.opacity = '.45';
          paint();
        };
        liveBtn.addEventListener('click', goLive);
        liveBtn.style.opacity = '.45';

        const playFrom = (at) => {
          if (!this._hass) return;
          // An unpinned card still knows which camera it is showing -- it
          // resolved one to put a picture on screen. Taking the id from that
          // entity's attributes is what makes playback work without
          // `device_id:` in the card config; asking the service for device_id
          // "" just raises "No CuboAI camera with device_id ''".
          const pinned = (this._config || {}).device_id;
          const rec = cuboaiFindRecordingState(this._hass, pinned);
          const liveCam = cuboaiFindCameraState(this._hass, pinned);
          const attrsOf = (f) => (f && f.state && f.state.attributes) || {};
          const dev = pinned || attrsOf(rec).device_id || attrsOf(liveCam).device_id || '';
          if (!dev) {
            stamp.textContent = cuboaiT('No CuboAI camera found');
            return;
          }
          this._dvrDev = dev;   // lets the ruler find this camera's learned coverage
          // A RE-SEEK (reverse, ±nudge, picker Go, chunk-continue) enters here
          // while the PREVIOUS request's running clock is still ticking. Kill it
          // now — it is otherwise cleared only inside the new wait's success
          // branch below, so until then it keeps repainting the OLD time over
          // this new "Loading" label. And null the per-seek currentTime baseline
          // (see the clock): the recording stream reuses the same deterministic
          // RTSP URL, so the <video> element is reused and its currentTime does
          // NOT restart from the new target — the clock must re-baseline, or the
          // label reads new-target + all the seconds the previous moment played.
          clearInterval(this._dvrClock); this._dvrClock = null;
          this._dvrBaseCT = null;
          this._dvrOkNoted = false;
          const seekTarget = at.getTime();
          // The service takes an absolute time as well as "10m"-style offsets.
          this._hass.callService('cuboai', 'play_recording', {
            device_id: dev,
            start_time: at.toISOString(),
            duration: PLAY_SECONDS,
          });
          this._dvrPlaying = true;
          liveBtn.style.opacity = '1';
          stamp.textContent = cuboaiT('Loading') + ' ' +
            at.toLocaleTimeString(cuboaiDateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '…';

          // The producer has to connect to the camera and seek before the
          // entity has a stream, so the swap waits for it to become available
          // rather than showing an unavailable picture for several seconds.
          if (!rec) {
            stamp.textContent = cuboaiT('No recording entity — reload the integration');
            return;
          }
          let waited = 0;
          clearInterval(this._dvrWait);
          this._dvrWait = setInterval(() => {
            waited += 500;
            const st = (this._hass.states || {})[rec.entityId];
            // Readiness is `playing_from`, not the entity state. The entity is
            // always available -- it has to be, or its attributes never reach
            // the frontend and this card cannot find it at all -- so its state
            // says nothing about whether the producer has seeked yet.
            //
            // It must MATCH THIS seek's target, not merely be truthy: on a
            // re-seek `playing_from` still holds the PREVIOUS request's time
            // (the backend flips it old-value -> new-value with no null gap), so
            // a truthiness test passed on the stale value and swapped onto the
            // old footage before the new target was live. The service stores the
            // exact epoch we sent, so this compares equal within a slack window.
            const pf = st && st.attributes && st.attributes.playing_from;
            const ready = pf && Math.abs(new Date(pf).getTime() - seekTarget) < 2000;
            if (ready) {
              clearInterval(this._dvrWait);
              this._dvrWait = null;
              // Recorded audio on -- unless a talk is holding the room's sound off.
              showEntity(rec.entityId, !!(this._mic && this._mic.talkMute));
              // Success is NOT noted here: the engine reports "started" even
              // for a moment it then finds empty. The playback clock notes
              // 'ok' only once >5s of footage has really played.
              this._dvrOkNoted = false;
              stamp.textContent = cuboaiT('Playing') + ' ' +
                at.toLocaleTimeString(cuboaiDateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
              // Official-app-style running timecode: the label and the
              // playhead track the FOOTAGE moment (seek time + seconds the
              // video element actually played), instead of freezing at the
              // request time while minutes of footage roll by — which read
              // as "the time bar is wrong".
              const playedFrom = at.getTime();
              // Seconds of footage actually played SINCE THIS seek. The <video>
              // element is reused across seeks (same RTSP URL), so currentTime
              // is an absolute, ever-growing counter, not "seconds since the
              // target". Baseline it on first read and re-baseline if it ever
              // drops (a re-dial that did reset the element) so elapsed always
              // starts at 0 for this moment.
              const elapsedOf = (vid) => {
                if (!vid) return 0;
                if (this._dvrBaseCT == null || vid.currentTime < this._dvrBaseCT) this._dvrBaseCT = vid.currentTime;
                return Math.max(0, vid.currentTime - this._dvrBaseCT);
              };
              clearInterval(this._dvrClock);
              this._dvrClock = setInterval(() => {
                if (!this._dvrPlaying) { clearInterval(this._dvrClock); this._dvrClock = null; return; }
                // Hold the running timecode while the user is scrubbing — paint()
                // is showing the moment under the playhead, and this 1s tick must
                // not fight it back to the playing position.
                if (this._dvrDragging) return;
                // The camera's SD card does not hold every minute (retention
                // and coverage vary). A moment with no data makes the DVR
                // producer exit empty and the player shows a raw error
                // overlay and retries forever. Say what happened instead,
                // and go back to live.
                const modeEl = this.content && this.content.querySelector && this.content.querySelector('.mode');
                if (modeEl && /error/i.test(modeEl.innerText || '')) {
                  clearInterval(this._dvrClock); this._dvrClock = null;
                  // Two very different reasons land here. The service plays at
                  // most 900 s of footage per request — when a chunk ends, the
                  // producer exits and the player errors exactly like an empty
                  // moment does. If real footage played, CONTINUE from where it
                  // stopped (the next chunk keeps the session rolling past the
                  // 15-minute cap); only an error with nothing played means the
                  // SD card holds nothing there.
                  const vv = this.content && this.content.video;
                  const playedS = elapsedOf(vv);
                  if (playedS > 5) {
                    playFrom(new Date(playedFrom + playedS * 1000));
                  } else {
                    stamp.textContent = cuboaiT('Nothing recorded at that moment — try another time');
                    covNote(dev, 'empty', at.getTime());
                    drawRuler();
                    setTimeout(() => { if (this._dvrPlaying) goLive(); }, 2500);
                  }
                  return;
                }
                const v = this.content && this.content.video;
                if (!v || v.readyState < 2) return;
                const elapsed = elapsedOf(v);
                if (!this._dvrOkNoted && elapsed > 5) {
                  this._dvrOkNoted = true;
                  covNote(dev, 'ok', playedFrom);
                  drawRuler();
                }
                const shownMs = playedFrom + elapsed * 1000;
                // Publish the footage moment so the on-video timestamp badge can
                // show it during playback (the badge shows wall-clock only while
                // live). Cleared in goLive().
                this._dvrShownMs = shownMs;
                const f = 1 - (edgeAt() - shownMs) / spanNow();
                if (f >= 0 && f <= 1) {
                  frac = f;
                  head.style.left = (frac * (track.clientWidth || 300)) + 'px';
                }
                stamp.textContent = cuboaiT('Playing') + ' ' + new Date(shownMs)
                  .toLocaleTimeString(cuboaiDateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
              }, 1000);
            } else if (waited >= 30000) {
              clearInterval(this._dvrWait);
              this._dvrWait = null;
              stamp.textContent = cuboaiT('Nothing recorded at that moment');
              covNote(dev, 'empty', at.getTime());
              drawRuler();
            }
          }, 500);
        };

        const commit = () => {
          if (frac > 0.999) return goLive();      // dropped back on "live"
          playFrom(timeAt(frac));
        };

        // Pick a moment instead of aiming at it. At phone width the bar is
        // ~366px across two days, so one pixel is about eight minutes -- fine
        // for "last night", useless for "02:14".
        const picker = document.createElement('div');
        picker.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 12px 0;';
        const when = document.createElement('input');
        when.type = 'datetime-local';
        when.step = '1';
        when.style.cssText = 'flex:1 1 auto;min-width:0;background:#1c1c1e;color:#fff;' +
          'border:1px solid #444;border-radius:6px;padding:6px 8px;font:inherit;font-size:13px;' +
          'color-scheme:dark;';
        const go = document.createElement('button');
        go.textContent = cuboaiT('Go');
        go.style.cssText = 'flex:0 0 auto;background:#03dac6;color:#000;border:none;' +
          'border-radius:6px;padding:6px 14px;font:inherit;font-size:13px;cursor:pointer;';
        picker.appendChild(when);
        picker.appendChild(go);
        bar.appendChild(picker);

        // Local time, no timezone suffix -- what datetime-local speaks.
        const asLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000)
          .toISOString().slice(0, 19);

        const goToPicked = () => {
          if (!when.value) return;
          const at = new Date(when.value);        // parsed as local time
          if (isNaN(at)) return;
          const end = edgeAt(), start = end - spanNow();
          if (at.getTime() >= end) return goLive();
          if (at.getTime() < start) {
            // Say so rather than seek into nothing and time out after 30s.
            stamp.textContent = cuboaiT('Older than the camera still holds');
            return;
          }
          frac = 1 - (end - at.getTime()) / spanNow();
          paint();
          playFrom(at);
        };
        // iOS renders datetime-local as a native wheel with hours and minutes
        // and no seconds, whatever `step` says. These work on every platform
        // and are easier than a wheel when you are hunting for a moment.
        const fine = document.createElement('div');
        fine.style.cssText = 'display:flex;gap:6px;padding:6px 12px 0;';
        const nudge = (secs) => {
          const end = edgeAt(), start = end - spanNow();
          const from = when.value ? new Date(when.value).getTime() : timeAt(frac).getTime();
          const t = Math.min(Math.max(from + secs * 1000, start), end);
          frac = 1 - (end - t) / spanNow();
          paint();
          stamp.textContent = cuboaiT('Loading') + ' ' + new Date(t).toLocaleTimeString(cuboaiDateLocale(),
            { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '…';
          // Tapping -10s four times should be one seek, not four: each call
          // restarts a producer that takes seconds to connect and seek.
          clearTimeout(this._dvrNudge);
          this._dvrNudge = setTimeout(() => playFrom(new Date(t)), 700);
        };
        for (const [label, secs] of [['-1m', -60], ['-10s', -10], ['+10s', 10], ['+1m', 60]]) {
          const b = document.createElement('button');
          b.textContent = label;
          b.style.cssText = 'flex:1 1 0;background:none;border:1px solid #444;color:#ddd;' +
            'border-radius:6px;padding:6px 0;font:inherit;font-size:13px;cursor:pointer;';
          b.addEventListener('click', () => nudge(secs));
          fine.appendChild(b);
        }
        bar.appendChild(fine);

        go.addEventListener('click', goToPicked);
        when.addEventListener('keydown', (e) => { if (e.key === 'Enter') goToPicked(); });

        // Shared on the instance (not a local) so paint() and the 1s playback
        // clock can see it and let the drag preview the seek target.
        this._dvrDragging = false;
        track.addEventListener('pointerdown', (e) => {
          this._dvrDragging = true; track.setPointerCapture(e.pointerId); seek(e.clientX);
        });
        track.addEventListener('pointermove', (e) => { if (this._dvrDragging) seek(e.clientX); });
        const endDrag = (e) => {
          if (!this._dvrDragging) return;
          this._dvrDragging = false;
          try { track.releasePointerCapture(e.pointerId); } catch (_) {}
          commit();
        };
        track.addEventListener('pointerup', endDrag);
        track.addEventListener('pointercancel', endDrag);

        // Keep the ruler honest as time passes and on resize; while the user is
        // dragging, leave the playhead alone.
        this._dvrTick = setInterval(() => { if (!this._dvrDragging) { drawRuler(); paint(); } }, 30000);
        if (window.ResizeObserver) {
          this._dvrResize = new ResizeObserver(() => { drawRuler(); paint(); });
          this._dvrResize.observe(track);
        }
        requestAnimationFrame(() => { drawRuler(); paint(); });

        this.dvrBar = bar;
        this.appendChild(bar);
      }

      if (!this.envOverlay) {
        this.envOverlay = document.createElement('div');
        this.envOverlay.style.cssText = 'position: absolute !important; bottom: 60px !important; left: 16px !important; z-index: 2147483647 !important; color: white !important; text-shadow: 1px 1px 3px black !important; font-weight: bold !important; font-size: 14px !important; pointer-events: none !important; background: rgba(0,0,0,0.3) !important; padding: 4px 10px !important; border-radius: 12px !important; display: flex !important; gap: 10px !important; align-items: center;';
        this.appendChild(this.envOverlay);
      }

      // ── Opt-in timestamp badge (issue #99, show_timestamp: true) ──────────
      // Driven by FRAME PROGRESS, not a wall clock: a plain clock keeps ticking
      // over a frozen frame, which is exactly the failure the badge exists to
      // expose. While video.currentTime advances it shows the current time;
      // when frames stop for >4s it freezes at the last-advance moment and
      // turns red — a stale image now looks stale.
      if (this._config && this._config.show_timestamp === true) {
        if (!this.tsOverlay) {
          this.tsOverlay = document.createElement('div');
          this.tsOverlay.style.cssText = 'position: absolute !important; bottom: 60px !important; right: 16px !important; z-index: 2147483647 !important; color: white !important; text-shadow: 1px 1px 3px black !important; font-weight: bold !important; font-size: 14px !important; pointer-events: none !important; background: rgba(0,0,0,0.3) !important; padding: 4px 10px !important; border-radius: 12px !important; display: none; align-items: center;';
          this.appendChild(this.tsOverlay);
          this._tsLastMediaTime = -1;
          this._tsLastAdvance = 0;
        }
        // (Re)arm separately from element creation: disconnectedCallback clears
        // the interval but the element property survives a re-mount, so a
        // create-only guard would leave the badge permanently frozen.
        if (!this._tsClock) {
        const STALL_MS = 4000;
        const fmt = (d) => d.toLocaleTimeString(cuboaiDateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        this._tsClock = setInterval(() => {
          const o = this.tsOverlay;
          if (!o) return;
          const v = this.content && this.content.video;
          // Honor a live config change (the card editor preview re-runs
          // setConfig on the same element): unchecking the option must stop
          // the badge, not leave the interval painting it forever.
          if (!(this._config && this._config.show_timestamp === true)) { o.style.display = 'none'; return; }
          if (!v) { o.style.display = 'none'; return; }
          // During DVR playback show the FOOTAGE moment (published by the scrub
          // clock), not wall-clock — the badge stays visible when you reverse
          // into a recording instead of vanishing. Plain style: the stall/red
          // logic is a "is the LIVE image frozen" signal and does not apply to
          // recorded playback.
          if (this._dvrPlaying) {
            if (this._dvrShownMs) {
              o.textContent = fmt(new Date(this._dvrShownMs));
              o.style.background = 'rgba(0,0,0,0.3)';
              o.style.display = 'flex';
            } else {
              o.style.display = 'none';   // playback starting, no footage moment yet
            }
            return;
          }
          const now = Date.now();
          // A reconnect swaps in a fresh MediaStream and currentTime restarts
          // near 0 — far BELOW the remembered high-water mark. Without this
          // re-anchor the badge would stay red forever after a recovery.
          if (v.currentTime < this._tsLastMediaTime - 1) this._tsLastMediaTime = v.currentTime;
          if (v.currentTime > this._tsLastMediaTime + 0.05) {
            this._tsLastMediaTime = v.currentTime;
            this._tsLastAdvance = now;
          }
          if (!this._tsLastAdvance) { o.style.display = 'none'; return; }  // nothing played yet
          const stalled = now - this._tsLastAdvance > STALL_MS;
          if (stalled) {
            o.textContent = '⚠ ' + fmt(new Date(this._tsLastAdvance));
            o.style.background = 'rgba(198,40,40,0.75)';
          } else {
            o.textContent = fmt(new Date(now));
            o.style.background = 'rgba(0,0,0,0.3)';
          }
          o.style.display = 'flex';
        }, 1000);
        }
      }


      cuboaiWatchForPlayer(this);
      customElements.whenDefined('webrtc-camera').then(() => {
        if (!this.content) {
          cuboaiPlayerArrived(this);
          this.content = document.createElement('webrtc-camera');
          // The camera this picture shows: an unpinned card's mic talks to it
          // and to nothing else (_cuboMicDeviceId).
          this._liveDeviceId = cuboaiCameraDeviceId(found);
          if (this.content.setConfig) {
            // Rebuilt picture (dashboard navigation, a re-render that dropped
            // the child) while a recording is playing: restore what the scrub
            // bar says is on screen, not live.
            if (this._dvrPlaying && this._dvrEntity) webrtcConfig.entity = this._dvrEntity;
            this.content.setConfig(webrtcConfig);
            this._cuboPosterUrl = webrtcConfig.poster;
          }
          this.content.hass = this._hass;
          this.appendChild(this.content);
          // The player has built its <video> by now: cover and size it at once
          // (cuboaiDressVideo). A player that builds it later is caught by a
          // few quick retries, and by the attach tick after those.
          if (!cuboaiDressVideo(this)) {
            let n = 0;
            const again = () => {
              if (!this.content || cuboaiDressVideo(this) || ++n >= 10) return;
              setTimeout(again, 50);
            };
            setTimeout(again, 50);
          }
          // Note: mobile browsers block UNMUTED autoplay by policy, so a card
          // configured to open with sound still starts muted on mobile until the
          // user taps webrtc-camera's own volume button. We intentionally do NOT
          // intercept taps here — doing so fought the volume button and prevented
          // unmuting ("can't hear"). The initial muted state is passed via the
          // webrtc-camera `muted` config above.
          if (this.bpmOverlay) this.appendChild(this.bpmOverlay);
          if (this.envOverlay) this.appendChild(this.envOverlay);
          // Re-appending moves it, so the scrub bar sits below the picture.
          if (this.dvrBar) this.appendChild(this.dvrBar);
          
          
          // Add Music Player Bar & Song Library
          const defaultSongs = [];

          const loadCustomSongs = () => {
            try {
              let libraryState = null;
              if (this._hass && this._hass.states) {
                for (const key in this._hass.states) {
                  if (key.startsWith('sensor.cuboai_media_library')) {
                    libraryState = this._hass.states[key];
                    break;
                  }
                }
              }
              const libSongs = (libraryState && libraryState.attributes && libraryState.attributes.custom_songs) || [];

              // Restore from this browser's local storage whenever the server
              // library is EMPTY but local storage still has songs — recovers
              // from accidental wipes and covers first-time migration. Only
              // runs when the library sensor is actually present (so a slow
              // startup doesn't false-trigger a restore).
              let stored = localStorage.getItem(`cuboai_custom_songs_${deviceId}`);
              if (stored && libraryState && libSongs.length === 0) {
                const parsed = JSON.parse(stored);
                if (parsed && parsed.length > 0) {
                  localStorage.setItem(`cuboai_custom_songs_migrated_${deviceId}`, 'true');
                  setTimeout(() => saveCustomSongs(parsed), 500);
                  return Array.isArray(parsed) ? parsed.filter(s => s) : [];
                }
              }

              if (libSongs.length > 0) {
                return JSON.parse(JSON.stringify(libSongs));
              }
            } catch(e) {}
            return JSON.parse(JSON.stringify(defaultSongs));
          };

          const saveCustomSongs = (songs) => {
            localStorage.setItem(`cuboai_custom_songs_${deviceId}`, JSON.stringify(songs));
            if (this._hass) {
              this._hass.callService('cuboai', 'save_custom_songs', { songs: songs });
            }
          };

          const loadPlaylists = () => {
            try {
              let libraryState = null;
              if (this._hass && this._hass.states) {
                for (const key in this._hass.states) {
                  if (key.startsWith('sensor.cuboai_media_library')) {
                    libraryState = this._hass.states[key];
                    break;
                  }
                }
              }
              const libPlaylists = (libraryState && libraryState.attributes && libraryState.attributes.playlists) || [];

              // Restore from local storage only when the server library is empty
              let stored = localStorage.getItem(`cuboai_playlists_${deviceId}`);
              if (stored && libraryState && libPlaylists.length === 0) {
                const parsed = JSON.parse(stored);
                if (parsed && parsed.length > 0) {
                  localStorage.setItem(`cuboai_playlists_migrated_${deviceId}`, 'true');
                  setTimeout(() => savePlaylists(parsed), 500);
                  return Array.isArray(parsed) ? parsed : [];
                }
              }

              return JSON.parse(JSON.stringify(libPlaylists));
            } catch (e) {
              return [];
            }
          };

          const savePlaylists = (playlists) => {
            localStorage.setItem(`cuboai_playlists_${deviceId}`, JSON.stringify(playlists));
            if (this._hass) {
              this._hass.callService('cuboai', 'save_playlists', { playlists: playlists });
            }
          };

          // Shared per-camera card settings (shuffle, ...) stored server-side in the
          // media library so they sync across all devices/browsers.
          const findLibraryState = () => {
            if (!this._hass || !this._hass.states) return null;
            for (const key in this._hass.states) {
              if (key.startsWith('sensor.cuboai_media_library')) return this._hass.states[key];
            }
            return null;
          };
          const loadSharedSettings = () => {
            try {
              const lib = findLibraryState();
              if (lib && lib.attributes && lib.attributes.settings) {
                return lib.attributes.settings[deviceId] || {};
              }
            } catch (e) {}
            return {};
          };
          const saveSharedSettings = (patch) => {
            try {
              this._settingsWriteTs = Date.now();
              const lib = findLibraryState();
              const all = (lib && lib.attributes && lib.attributes.settings)
                ? JSON.parse(JSON.stringify(lib.attributes.settings)) : {};
              all[deviceId] = Object.assign({}, all[deviceId] || {}, patch);
              if (this._hass) this._hass.callService('cuboai', 'save_settings', { settings: all });
            } catch (e) {}
          };

          if (this._playlistPage === undefined) {
             this._playlistPage = 1;
             this._songPage = 1;
             this._deviceId = deviceId;
             const sharedSettings = loadSharedSettings();
             // Server-side value wins; localStorage is only the pre-sync fallback
             this._shuffleMode = sharedSettings.shuffle !== undefined
               ? !!sharedSettings.shuffle
               : localStorage.getItem(`cuboai_shuffle_${deviceId}`) === 'true';
             this._repeatMode = localStorage.getItem(`cuboai_repeat_${deviceId}`) || 'off';
             
             // Only clear inPlaylist if it's the first render to prevent checking jumping
             const cs = loadCustomSongs();
             let changed = false;
             cs.forEach(s => { if (s.inPlaylist) { s.inPlaylist = false; changed = true; } });
             if (changed) saveCustomSongs(cs);
          }
          this.musicBar = document.createElement('div');
          this.musicBar.style.cssText = 'display: flex; flex-direction: column; margin-top: 8px; padding: 12px; border-top: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12)); background: var(--card-background-color, #fff); border-radius: 0 0 12px 12px; font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif); color: var(--primary-text-color, #212121);';
          // show_music:false hides the whole lullaby/music area (issue #100).
          // The element is still BUILT (the build below is one long straight-line
          // block; hiding beats restructuring it) — it just never displays.
          if (this._config && this._config.show_music === false) this.musicBar.style.display = 'none';

          this.musicBar.innerHTML = `
            <style>
              .cubo-row { display: flex; align-items: center; margin-bottom: 8px; gap: 8px; }
              .cubo-input { flex-grow: 1; padding: 8px 12px; border-radius: 6px; border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.2)); background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); font-size: 14px; outline: none; transition: border-color 0.2s; }
              .cubo-input:focus { border-color: var(--primary-color, #03a9f4); }
              .cubo-btn { padding: 8px 16px; border-radius: 6px; border: none; background: var(--primary-color, #03a9f4); color: white; font-weight: bold; cursor: pointer; font-size: 14px; transition: opacity 0.2s; }
              .cubo-btn:hover { opacity: 0.9; }
              .cubo-btn-red { background: var(--error-color, #f44336); }
              .cubo-btn-sec { background: var(--secondary-background-color, #e0e0e0); color: var(--primary-text-color, #212121); }
              
              .library-header { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; padding-top: 8px; border-top: 1px dashed var(--divider-color, rgba(0, 0, 0, 0.1)); }
              .library-title { font-size: 14px; font-weight: bold; color: var(--secondary-text-color, #727272); }
              
              .filter-bar { display: flex; gap: 8px; margin-top: 8px; margin-bottom: 8px; }
              .cubo-select { padding: 6px; border-radius: 6px; border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.2)); background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); font-size: 12px; outline: none; }
              
              .song-list { max-height: 150px; overflow-y: auto; margin-top: 8px; display: flex; flex-direction: column; gap: 4px; padding-right: 4px; }
              .song-item { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; border-radius: 6px; background: var(--secondary-background-color, #f5f5f5); border: 1px solid var(--divider-color, rgba(0,0,0,0.05)); font-size: 13px; }
              .song-info { display: flex; align-items: center; gap: 8px; flex-grow: 1; min-width: 0; }
              .song-badge { font-size: 10px; padding: 2px 6px; border-radius: 4px; background: var(--primary-color, #03a9f4); color: white; text-transform: uppercase; font-weight: bold; }
              .song-badge.spotify { background: #1ed760; }
              .song-badge.youtube { background: #ff0000; }
              .song-badge.lullabies { background: #9c27b0; }
              .song-badge.custom { background: #607d8b; }
              .song-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
              
              .song-actions { display: flex; gap: 6px; align-items: center; }
              .icon-btn { border: none; background: none; color: var(--primary-text-color, #212121); cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 4px; border-radius: 4px; transition: background 0.2s; }
              .icon-btn:hover { background: rgba(0,0,0,0.08); }
              .icon-btn.delete { color: var(--error-color, #f44336); }
              
              .add-form { display: none; flex-direction: column; gap: 8px; margin-top: 10px; padding: 10px; border-radius: 8px; background: var(--secondary-background-color, #fafafa); border: 1px solid var(--divider-color, rgba(0,0,0,0.08)); }
            </style>

            <div id="nowPlaying" class="cubo-row" style="display: none; background: rgba(3, 169, 244, 0.1); padding: 8px 12px; border-radius: 6px; border: 1px solid rgba(3, 169, 244, 0.2); margin-bottom: 12px; align-items: center;">
              <ha-icon icon="mdi:volume-high" style="color: var(--primary-color, #03a9f4); margin-right: 8px;"></ha-icon>
              <div style="display: flex; flex-direction: column; min-width: 0; gap: 2px; flex: 1;">
                <span id="nowPlayingText" style="font-weight: bold; font-size: 13px; color: var(--primary-color, #03a9f4);">${cuboaiT('Now Playing: {title}', { title: '...' })}</span>
                <span id="nowPlayingFrom" dir="auto" style="display: none; font-size: 11px; color: var(--secondary-text-color, #727272);"></span>
                <div id="nowSeek" dir="ltr" style="display: none; align-items: center; gap: 4px; width: 100%; margin-top: 2px;">
                  <ha-icon-button id="seekBackBtn" label="-15 s" title="-15 s" style="--mdc-icon-button-size: 32px; --mdc-icon-size: 20px;"><ha-icon icon="mdi:rewind-15"></ha-icon></ha-icon-button>
                  <span id="nowPos" style="font-size: 11px; font-variant-numeric: tabular-nums; color: var(--secondary-text-color, #727272); min-width: 32px; text-align: right;">0:00</span>
                  <input id="seekBar" type="range" min="0" max="1" step="1" value="0" aria-label="${cuboaiT('Song position')}" style="flex: 1; min-width: 60px; margin: 0; accent-color: var(--primary-color, #03a9f4); cursor: pointer;">
                  <span id="nowLeft" style="font-size: 11px; font-variant-numeric: tabular-nums; color: var(--secondary-text-color, #727272); min-width: 36px;">-0:00</span>
                  <ha-icon-button id="seekFwdBtn" label="+15 s" title="+15 s" style="--mdc-icon-button-size: 32px; --mdc-icon-size: 20px;"><ha-icon icon="mdi:fast-forward-15"></ha-icon></ha-icon-button>
                </div>
                <div id="nowVol" dir="ltr" style="display: none; align-items: center; gap: 4px; width: 100%; margin-top: 2px;">
                  <ha-icon id="nowVolIcon" icon="mdi:volume-medium" style="--mdc-icon-size: 20px; width: 32px; display: flex; justify-content: center; color: var(--secondary-text-color, #727272);"></ha-icon>
                  <span id="nowVolKind" style="font-size: 11px; color: var(--secondary-text-color, #727272); min-width: 32px; text-align: right;"></span>
                  <input id="volBar" type="range" min="0" max="100" step="1" value="100" aria-label="${cuboaiT('Volume')}" style="flex: 1; min-width: 60px; margin: 0; accent-color: var(--primary-color, #03a9f4); cursor: pointer;">
                  <span id="nowVolPct" style="font-size: 11px; font-variant-numeric: tabular-nums; color: var(--secondary-text-color, #727272); min-width: 36px;">100%</span>
                  <span style="width: 32px;"></span>
                </div>
              </div>
            </div>

            <div class="cubo-row">
              <ha-icon icon="mdi:music" style="color: var(--secondary-text-color);"></ha-icon>
              <input type="text" id="musicUrl" class="cubo-input" placeholder="${cuboaiT('Paste YouTube or Spotify link...')}">
              <button id="playMusicBtn" class="cubo-btn">${cuboaiT('Play')}</button>
              <button id="stopMusicBtn" class="cubo-btn cubo-btn-red">${cuboaiT('Stop')}</button>
            </div>

            <div class="library-header" style="justify-content: space-between; flex-wrap: wrap; gap: 6px;">
              <div class="library-title">${cuboaiT('Saved Playlists')}</div>
              <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; max-width: 100%;">
                <select id="playlistUserFilter" class="cubo-select" style="padding: 2px; font-size: 11px; min-height: unset; height: auto;">
                  <option value="all" ${this._playlistUserFilter === 'me' ? '' : 'selected'}>${cuboaiT('All Users')}</option>
                  <option value="me" ${this._playlistUserFilter === 'me' ? 'selected' : ''}>${cuboaiT('My Playlists')}</option>
                </select>
                <button id="toggleShuffleBtn" class="cubo-btn cubo-btn-sec" style="padding: 2px 6px; font-size: 11px; display: flex; align-items: center; gap: 4px;">
                  <ha-icon icon="mdi:shuffle" style="--mdc-icon-size: 14px;"></ha-icon> <span>${cuboaiT('Shuffle: OFF')}</span>
                </button>
                <button id="toggleRepeatBtn" class="cubo-btn cubo-btn-sec" style="padding: 2px 6px; font-size: 11px; display: flex; align-items: center; gap: 4px;">
                  <ha-icon icon="mdi:repeat" style="--mdc-icon-size: 14px;"></ha-icon> <span>${cuboaiT('Repeat: OFF')}</span>
                </button>
                <button id="toggleCacheBtn" class="cubo-btn cubo-btn-sec" style="padding: 2px 6px; font-size: 11px; display: none; align-items: center; gap: 4px;" title="${cuboaiT('Save YouTube/Spotify songs to local cache')}">
                  <ha-icon icon="mdi:download" style="--mdc-icon-size: 14px;"></ha-icon> <span>${cuboaiT('Cache: OFF')}</span>
                </button>
                <button id="clearCacheBtn" class="cubo-btn cubo-btn-sec" style="padding: 2px 6px; font-size: 11px; display: none; align-items: center; gap: 4px;" title="${cuboaiT('Delete all locally cached songs')}">
                  <ha-icon icon="mdi:delete-sweep" style="--mdc-icon-size: 14px;"></ha-icon>
                </button>
                <select id="playTimeSelect" class="cubo-select" style="padding: 2px; font-size: 11px; min-height: unset; height: auto; max-width: 130px;" title="${cuboaiT('Speaker Play Time')}">
                  <option value="0">${cuboaiT('Play Time: Infinite')}</option>
                  <option value="10">${cuboaiT('{n} mins', { n: 10 })}</option>
                  <option value="20">${cuboaiT('{n} mins', { n: 20 })}</option>
                  <option value="30">${cuboaiT('{n} mins', { n: 30 })}</option>
                  <option value="60">${cuboaiT('1 hour')}</option>
                  <option value="90">${cuboaiT('1.5 hours')}</option>
                  <option value="120">${cuboaiT('2 hours')}</option>
                </select>
              </div>
            </div>
            
            <div id="playlistsContainer" style="display: flex; flex-direction: column; gap: 4px; margin-top: 8px;"></div>
            
            <div class="library-header" style="margin-top: 16px;">
              <div class="library-title">${cuboaiT('Song Library')}</div>
              <div style="display: flex; gap: 6px;">
                <button id="toggleAddFormBtn" class="cubo-btn cubo-btn-sec" style="padding: 4px 8px; font-size: 12px;">${cuboaiT('+ Add Song')}</button>
              </div>
            </div>



            <div id="addForm" class="add-form">
              <div id="addFormTitle" style="font-weight: bold; font-size: 12px; margin-bottom: 4px;">${cuboaiT('Add New Song to Library')}</div>
              <div id="addFormError" style="color: var(--error-color, #f44336); font-size: 11px; margin-bottom: 4px; display: none;"></div>
              <input type="text" id="newSongName" class="cubo-input" placeholder="${cuboaiT('Song Name')}" style="margin-bottom: 4px;">
              <input type="text" id="newSongUrl" class="cubo-input" placeholder="${cuboaiT('YouTube or Spotify Link')}" style="margin-bottom: 4px;">
              <div id="listOptions" style="display: none; flex-direction: column; gap: 4px; margin-bottom: 4px; font-size: 12px;">
                <div style="font-weight: 500;">${cuboaiT('This link is a playlist. Add:')}</div>
                <select id="listMode" class="cubo-select">
                  <option value="whole">${cuboaiT('The playlist as one item (plays all its songs)')}</option>
                  <option value="songs">${cuboaiT('Its songs, each one on its own')}</option>
                </select>
                <select id="listTarget" class="cubo-select"></select>
              </div>
              <div class="cubo-row" style="margin-bottom: 0;">
                <select id="newSongCat" class="cubo-select" style="flex-grow: 1;">
                  <option value="youtube">YouTube</option>
                  <option value="spotify">Spotify</option>
                </select>
                <button id="saveSongBtn" class="cubo-btn" style="padding: 6px 12px; font-size: 12px;">${cuboaiT('Save')}</button>
              </div>
            </div>

            <div class="filter-bar" style="display: flex; gap: 8px; flex-wrap: wrap;">
              <input type="text" id="searchBar" class="cubo-input" placeholder="${cuboaiT('Search song name...')}" style="padding: 4px 8px; font-size: 12px; flex-grow: 1; min-width: 0;">
              <select id="categoryFilter" class="cubo-select" style="max-width: 100px;">
                <option value="all">${cuboaiT('All Categories')}</option>
                <option value="youtube">YouTube</option>
                <option value="spotify">Spotify</option>
                <option value="lullabies">${cuboaiT('Lullabies')}</option>
                <option value="collections">${cuboaiT('Song collections')}</option>
                <option value="user_added">${cuboaiT('User Added')}</option>
              </select>
              <select id="userFilter" class="cubo-select" style="max-width: 100px;">
                <option value="all">${cuboaiT('All Users')}</option>
              </select>
              <select id="sortFilter" class="cubo-select" style="max-width: 100px;">
                <option value="newest">${cuboaiT('Newest First')}</option>
                <option value="oldest">${cuboaiT('Oldest First')}</option>
                <option value="name_asc">${cuboaiT('Name (A-Z)')}</option>
                <option value="name_desc">${cuboaiT('Name (Z-A)')}</option>
              </select>
            </div>

            <div id="songListContainer" class="song-list"></div>

            <div id="quickAddModal" style="display: none; position: absolute; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); z-index: 1000; align-items: center; justify-content: center; backdrop-filter: blur(2px); border-radius: 0 0 12px 12px;">
              <div style="background: var(--card-background-color, #fff); padding: 16px; border-radius: 8px; width: 85%; max-width: 300px; box-shadow: 0 4px 12px rgba(0,0,0,0.3); display: flex; flex-direction: column;">
                <div style="font-weight: bold; margin-bottom: 12px; color: var(--primary-text-color, #212121);">${cuboaiT('Add to Playlist')}</div>
                <div id="quickAddPlaylistList" style="max-height: 150px; overflow-y: auto; margin-bottom: 12px; border: 1px solid var(--divider-color, rgba(0,0,0,0.1)); border-radius: 4px; display: flex; flex-direction: column;">
                </div>
                <div style="display: flex; gap: 8px; margin-bottom: 12px;">
                  <input type="text" id="quickAddNewName" class="cubo-input" placeholder="${cuboaiT('New Playlist...')}" style="flex-grow: 1; padding: 6px 8px; font-size: 12px;">
                  <button id="quickAddNewBtn" class="cubo-btn" style="padding: 6px 12px; font-size: 12px;">${cuboaiT('Create')}</button>
                </div>
                <div style="text-align: right;">
                  <button id="quickAddCancelBtn" class="cubo-btn cubo-btn-sec" style="padding: 6px 12px; font-size: 12px;">${cuboaiT('Cancel')}</button>
                </div>
              </div>
            </div>
          `;

          this.appendChild(this.musicBar);
          
          const playBtn = this.musicBar.querySelector('#playMusicBtn');
          const stopBtn = this.musicBar.querySelector('#stopMusicBtn');
          const inputUrl = this.musicBar.querySelector('#musicUrl');
          const searchBar = this.musicBar.querySelector('#searchBar');
          const categoryFilter = this.musicBar.querySelector('#categoryFilter');
          const userFilter = this.musicBar.querySelector('#userFilter');
          const songListContainer = this.musicBar.querySelector('#songListContainer');
          
          const toggleAddFormBtn = this.musicBar.querySelector('#toggleAddFormBtn');
          const addForm = this.musicBar.querySelector('#addForm');
          const saveSongBtn = this.musicBar.querySelector('#saveSongBtn');
          
          const playlistsContainer = this.musicBar.querySelector('#playlistsContainer');
          const savePlaylistBtn = this.musicBar.querySelector('#savePlaylistBtn');
          const savePlaylistForm = this.musicBar.querySelector('#savePlaylistForm');
          const newPlaylistName = this.musicBar.querySelector('#newPlaylistName');
          const existingPlaylistSelect = this.musicBar.querySelector('#existingPlaylistSelect');
          const confirmSavePlaylistBtn = this.musicBar.querySelector('#confirmSavePlaylistBtn');
          const cancelSavePlaylistBtn = this.musicBar.querySelector('#cancelSavePlaylistBtn');
          const toggleShuffleBtn = this.musicBar.querySelector('#toggleShuffleBtn');
          const toggleRepeatBtn = this.musicBar.querySelector('#toggleRepeatBtn');
          const toggleCacheBtn = this.musicBar.querySelector('#toggleCacheBtn');
          const clearCacheBtn = this.musicBar.querySelector('#clearCacheBtn');
          const playTimeSelect = this.musicBar.querySelector('#playTimeSelect');

          // The global "Cache YouTube/Spotify Songs" switch entity (entity_id
          // differs between old installs and new ones: cache_youtube_songs vs
          // cache_youtube_spotify_songs — match the common prefix).
          const findCacheSwitch = () => {
            if (!this._hass) return null;
            return Object.keys(this._hass.states).find(
              id => id.startsWith('switch.') && id.includes('cache_youtube')
            ) || null;
          };
          
          const newSongName = this.musicBar.querySelector('#newSongName');
          const newSongUrl = this.musicBar.querySelector('#newSongUrl');
          const newSongCat = this.musicBar.querySelector('#newSongCat');
          const addFormError = this.musicBar.querySelector('#addFormError');

          // Render list of songs based on search and filters
          const renderSongs = () => {
            this._renderSongsFn = renderSongs;
            try {
              const pItemsPerPage = 5;
              const sItemsPerPage = 10;
              
              const query = searchBar.value.toLowerCase();
              const filter = categoryFilter.value;
              const customSongs = loadCustomSongs().filter(s => s);
              const playlists = loadPlaylists();
              
              let filteredPlaylists = playlists;
              const selectedUserFilter = userFilter ? userFilter.value : 'all';
              
              filteredPlaylists = filteredPlaylists.filter(p => {
                const matchesSearch = p.name.toLowerCase().includes(query);
                const matchesUser = selectedUserFilter === 'all' || (p.addedBy || 'System') === selectedUserFilter;
                return matchesSearch && matchesUser;
              });
              
              const totalPlaylistPages = Math.ceil(filteredPlaylists.length / pItemsPerPage) || 1;
              if (this._playlistPage > totalPlaylistPages) this._playlistPage = totalPlaylistPages;
              
              const pStart = (this._playlistPage - 1) * pItemsPerPage;
              const paginatedPlaylists = filteredPlaylists.slice(pStart, pStart + pItemsPerPage);

              let plHtml = filteredPlaylists.length === 0 
                ? `<div style="font-size: 12px; color: var(--secondary-text-color); font-style: italic; padding: 4px;">${cuboaiT('No saved playlists yet.')}</div>`
                : paginatedPlaylists.map(pl => `
                  <div class="song-item" style="flex-direction: column; align-items: stretch; padding: 0; background: var(--card-background-color, #fff);">
                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px;">
                      <div class="song-info">
                        <div class="song-name" style="font-weight: bold;">${cuboaiEsc(pl.name)}</div>
                        <div style="font-size: 11px; color: var(--secondary-text-color);">${pl.songs.length === 1 ? cuboaiT('1 song') : cuboaiT('{n} songs', { n: pl.songs.length })}</div>
                        <div style="font-size: 10px; color: var(--secondary-text-color, #727272); font-style: italic; margin-top: 2px;">${cuboaiT('Added by:')} ${cuboaiEsc(pl.addedBy || 'System')}</div>
                      </div>
                      <div class="song-actions">
                        <button class="icon-btn play-playlist-btn" data-id="${cuboaiEsc(pl.id)}" title="${cuboaiT('Play playlist')}">
                          <ha-icon icon="mdi:play" style="--mdc-icon-size: 20px; color: #4caf50;"></ha-icon>
                        </button>
                        <button class="icon-btn edit-playlist-btn" data-id="${cuboaiEsc(pl.id)}" title="${cuboaiT('Edit playlist')}">
                          <ha-icon icon="mdi:pencil" style="--mdc-icon-size: 20px; color: var(--secondary-text-color, #727272);"></ha-icon>
                        </button>
                        <button class="icon-btn delete-playlist-btn" data-id="${cuboaiEsc(pl.id)}" title="${cuboaiT('Delete playlist')}">
                          <ha-icon icon="mdi:delete" style="--mdc-icon-size: 20px; color: var(--error-color, #f44336);"></ha-icon>
                        </button>
                      </div>
                    </div>
                    <div id="playlist-edit-${cuboaiEsc(pl.id)}" style="display: ${this._expandedPlaylist === pl.id ? 'flex' : 'none'}; flex-direction: column; gap: 4px; padding: 0 10px 10px 10px; border-top: 1px dashed var(--divider-color, rgba(0,0,0,0.05));">
                      ${pl.songs.map((sUrl, idx) => {
                        const sObj = customSongs.find(cs => cs.url === sUrl);
                        const sName = sObj ? sObj.name : cuboaiT('Unknown Song');
                        return `
                          <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px; font-size: 12px; border-bottom: 1px solid var(--divider-color, rgba(0,0,0,0.03));">
                            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${cuboaiEsc(sName)}</span>
                            <button class="icon-btn remove-from-playlist-btn" data-plid="${cuboaiEsc(pl.id)}" data-idx="${idx}" style="padding: 2px;">
                              <ha-icon icon="mdi:close" style="--mdc-icon-size: 16px; color: var(--error-color, #f44336);"></ha-icon>
                            </button>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  </div>
                `).join('');
                
              if (toggleShuffleBtn) {
                toggleShuffleBtn.innerHTML = `<ha-icon icon="mdi:shuffle" style="--mdc-icon-size: 14px; color: ${this._shuffleMode ? '#4caf50' : 'inherit'};"></ha-icon> <span>${this._shuffleMode ? cuboaiT('Shuffle: ON') : cuboaiT('Shuffle: OFF')}</span>`;
              }
              if (toggleRepeatBtn) {
                let rColor = this._repeatMode === 'off' ? 'inherit' : '#4caf50';
                let rIcon = this._repeatMode === 'one' ? 'mdi:repeat-once' : 'mdi:repeat';
                toggleRepeatBtn.innerHTML = `<ha-icon icon="${rIcon}" style="--mdc-icon-size: 14px; color: ${rColor};"></ha-icon> <span>${cuboaiRepeatText(this._repeatMode)}</span>`;
              }
              if (toggleCacheBtn) {
                const cacheEnt = findCacheSwitch();
                const cacheOn = cacheEnt && this._hass.states[cacheEnt].state === 'on';
                toggleCacheBtn.style.display = cacheEnt ? 'flex' : 'none';
                toggleCacheBtn.innerHTML = `<ha-icon icon="mdi:download" style="--mdc-icon-size: 14px; color: ${cacheOn ? '#4caf50' : 'inherit'};"></ha-icon> <span>${cacheOn ? cuboaiT('Cache: ON') : cuboaiT('Cache: OFF')}</span>`;
                if (clearCacheBtn) clearCacheBtn.style.display = cacheEnt ? 'flex' : 'none';
              }
              
              if (existingPlaylistSelect) {
                const currentVal = existingPlaylistSelect.value;
                existingPlaylistSelect.innerHTML = '<option value="">-- Create New Playlist --</option>' + playlists.map(p => `<option value="${cuboaiEsc(p.id)}">${cuboaiEsc(p.name)}</option>`).join('');
                if (playlists.some(p => p.id === currentVal)) existingPlaylistSelect.value = currentVal;
              }

              if (playlists.length > pItemsPerPage) {
                plHtml += `
                  <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px; font-size: 12px;">
                    <button class="cubo-btn cubo-btn-sec playlist-prev-btn" style="padding: 2px 6px; ${this._playlistPage === 1 ? 'opacity: 0.5; pointer-events: none;' : ''}">${cuboaiT('Prev')}</button>
                    <span>${cuboaiT('Page {page} of {pages}', { page: this._playlistPage, pages: totalPlaylistPages })}</span>
                    <button class="cubo-btn cubo-btn-sec playlist-next-btn" style="padding: 2px 6px; ${this._playlistPage === totalPlaylistPages ? 'opacity: 0.5; pointer-events: none;' : ''}">${cuboaiT('Next')}</button>
                  </div>
                `;
              }
              playlistsContainer.innerHTML = plHtml;
            
            // Populate User Filter select dropdown dynamically
            const prevSelectedUser = userFilter.value;
            const songUsers = customSongs.map(s => s.addedBy || 'System');
            const playlistUsers = playlists.map(p => p.addedBy || 'System');
            const users = [...new Set([...songUsers, ...playlistUsers])];
            userFilter.innerHTML = `<option value="all">${cuboaiT('All Users')}</option>` + users.map(u => `<option value="${cuboaiEsc(u)}">${cuboaiEsc(u)}</option>`).join('');
            if (users.includes(prevSelectedUser)) {
              userFilter.value = prevSelectedUser;
            } else {
              userFilter.value = 'all';
            }

            // Get dynamic sources from the lullaby media player
            const lullabyState = this._hass && this._lullabyEntityId ? this._hass.states[this._lullabyEntityId] : null;
            const sources = (lullabyState && lullabyState.attributes && lullabyState.attributes.source_list) || [];
            const lullabySongs = sources.map(sourceName => ({
              name: sourceName,
              url: sourceName,
              category: "Lullabies",
              custom: false,
              isLullaby: true
            }));

            // Fallback to default if offline/not loaded
            const actualLullabies = lullabySongs.length > 0 ? lullabySongs : [
              { name: cuboaiT('Camera Lullaby'), url: "CuboAI_Lullaby", category: "Lullabies", custom: false, isLullaby: true }
            ];

            // Filter custom songs based on search
            const filteredCustom = customSongs.map((song, index) => ({...song, _originalIndex: index})).filter(song => {
              const matchesSearch = song.name.toLowerCase().includes(query) || song.url.toLowerCase().includes(query);
              let matchesCategory = true;
              if (filter === "youtube") matchesCategory = song.category.toLowerCase() === "youtube";
              else if (filter === "spotify") matchesCategory = song.category.toLowerCase() === "spotify";
              else if (filter === "lullabies") matchesCategory = false; // Lullabies are handled separately below
              else if (filter === "collections") matchesCategory = false; // so are the built-in collections
              else if (filter === "user_added") matchesCategory = song.custom === true;
              
              const selectedUserFilter = userFilter.value;
              const matchesUser = selectedUserFilter === 'all' || (song.addedBy || 'System') === selectedUserFilter;
              
              return matchesSearch && matchesCategory && matchesUser;
            });
            
            const sortFilter = this.musicBar.querySelector('#sortFilter');
            const sortVal = sortFilter ? sortFilter.value : 'newest';
            if (sortVal === 'name_asc') {
              filteredCustom.sort((a, b) => a.name.localeCompare(b.name));
            } else if (sortVal === 'name_desc') {
              filteredCustom.sort((a, b) => b.name.localeCompare(a.name));
            } else if (sortVal === 'oldest') {
              filteredCustom.sort((a, b) => a._originalIndex - b._originalIndex);
            } else {
              // newest
              filteredCustom.sort((a, b) => b._originalIndex - a._originalIndex);
            }

            this._filteredSongs = filteredCustom;

            // Generate HTML for Expandable Lullabies
            let lullabiesHtml = '';
            if (filter === "all" || filter === "lullabies") {
              const matchesLullabySearch = "camera lullabies".includes(query) || cuboaiT('Camera Lullabies').toLowerCase().includes(query) || "lullabies".includes(query) || actualLullabies.some(s => s.name.toLowerCase().includes(query));
              if (matchesLullabySearch) {
                lullabiesHtml = `
                  <div class="song-item" style="flex-direction: column; align-items: stretch; gap: 0; padding: 0;">
                    <div id="toggleLullabiesBtn" class="song-info" style="cursor: pointer; padding: 10px; display: flex; align-items: center; justify-content: space-between; user-select: none;">
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <span class="song-badge lullabies">${cuboaiT('Lullabies')}</span>
                        <div class="song-name" style="font-weight: bold;">${cuboaiT('Camera Lullabies')}</div>
                      </div>
                      <ha-icon id="lullabyChevron" icon="${this._lullabiesExpanded ? 'mdi:chevron-up' : 'mdi:chevron-down'}" style="color: var(--secondary-text-color);"></ha-icon>
                    </div>
                    <div id="lullabiesSublist" style="display: ${this._lullabiesExpanded ? 'flex' : 'none'}; flex-direction: column; gap: 4px; padding: 0 10px 10px 10px; border-top: 1px dashed var(--divider-color, rgba(0,0,0,0.05));">
                      ${actualLullabies.map((song) => `
                        <div class="song-item" style="background: var(--card-background-color, #fff); margin-top: 4px; padding: 6px 10px; border: 1px solid var(--divider-color, rgba(0,0,0,0.03));">
                          <div class="song-info">
                            <div class="song-name" style="font-size: 13px;">${cuboaiEsc(song.name)}</div>
                          </div>
                          <div class="song-actions">
                            ${this._expandedPlaylist ? `
                              <button class="cubo-btn add-to-active-btn" data-url="${cuboaiEsc(song.url)}" style="padding: 2px 8px; font-size: 11px; background: var(--success-color, #28a745);">${cuboaiT('Add')}</button>
                            ` : `
                              <button class="icon-btn quick-add-btn" data-url="${cuboaiEsc(song.url)}" title="${cuboaiT('Add to Playlist')}">
                                <ha-icon icon="mdi:playlist-plus" style="--mdc-icon-size: 20px; color: var(--secondary-text-color, #727272);"></ha-icon>
                              </button>
                            `}
                            <button class="icon-btn play-song-btn" data-url="${cuboaiEsc(song.url)}" data-lullaby="true" title="${cuboaiT('Play song')}">
                              <ha-icon icon="mdi:play" style="--mdc-icon-size: 20px; color: var(--primary-color, #03a9f4);"></ha-icon>
                            </button>
                          </div>
                        </div>
                      `).join('')}
                    </div>
                  </div>
                `;
              }
            }

            // Built-in song collections (by style and language).
            let collectionsHtml = '';
            const colCfg = cuboaiCollectionConfig(this._config);
            if ((filter === "all" || filter === "collections") && colCfg.show && CUBOAI_SONG_COLLECTIONS.length) {
              const ui = cuboaiUiLang(this._hass);
              const style = colCfg.styles.includes(this._collectionStyle) ? this._collectionStyle : colCfg.defaultStyle;
              const lang = (this._collectionLang === 'all' || colCfg.langs.includes(this._collectionLang)) && colCfg.langs.length > 1
                ? this._collectionLang : colCfg.defaultLang;
              const songs = cuboaiVisibleSongs(CUBOAI_SONG_COLLECTIONS, colCfg, style, lang, query);
              const anyMatch = !query || colCfg.styles.some(st => cuboaiVisibleSongs(CUBOAI_SONG_COLLECTIONS, colCfg, st, 'all', query).length);
              const styleDefs = CUBOAI_SONG_STYLES.filter(s => colCfg.styles.includes(s.key));
              const langDefs = CUBOAI_SONG_LANGS.filter(l => l.key === 'all' || colCfg.langs.includes(l.key));
              const expanded = this._collectionsExpanded || (!!query && anyMatch);
              const title = { he: 'אוסף שירים', en: 'Song collections', ru: 'Подборки песен', de: 'Liedersammlungen' }[ui];
              const empty = { he: 'אין שירים כאן', en: 'No songs here', ru: 'Здесь нет песен', de: 'Hier sind keine Lieder' }[ui];
              const playAll = { he: 'נגן הכל', en: 'Play all', ru: 'Играть все', de: 'Alle abspielen' }[ui];
              this._collectionVisibleUrls = songs.map(s => cuboaiYoutubeUrl(s.id));
              this._collectionShown = { style, lang };
              const mins = (s) => s >= 3600 ? cuboaiT('{h}h', { h: Math.round(s / 360) / 10 }) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
              const chip = (cls, key, active, icon, label) => `
                <button class="cubo-btn ${active ? '' : 'cubo-btn-sec'} ${cls}" data-key="${key}" style="padding: 3px 8px; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;">
                  ${icon ? `<ha-icon icon="${icon}" style="--mdc-icon-size: 14px;"></ha-icon>` : ''}${cuboaiEsc(label)}
                </button>`;
              if (anyMatch) {
                collectionsHtml = `
                  <div class="song-item" style="flex-direction: column; align-items: stretch; gap: 0; padding: 0;">
                    <div id="toggleCollectionsBtn" class="song-info" style="cursor: pointer; padding: 10px; display: flex; align-items: center; justify-content: space-between; user-select: none;">
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <span class="song-badge lullabies">${cuboaiEsc(title)}</span>
                        <div class="song-name" style="font-weight: bold;">${cuboaiEsc(CUBOAI_SONG_STYLES.find(s => s.key === style).label[ui])}</div>
                      </div>
                      <ha-icon id="collectionsChevron" icon="${expanded ? 'mdi:chevron-up' : 'mdi:chevron-down'}" style="color: var(--secondary-text-color);"></ha-icon>
                    </div>
                    <div id="collectionsSublist" style="display: ${expanded ? 'flex' : 'none'}; flex-direction: column; gap: 6px; padding: 0 10px 10px 10px; border-top: 1px dashed var(--divider-color, rgba(0,0,0,0.05));">
                      <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px;">
                        ${styleDefs.length > 1 ? styleDefs.map(s => chip('collection-style-btn', s.key, s.key === style, s.icon, s.label[ui])).join('') : ''}
                      </div>
                      ${colCfg.langs.length > 1 ? `
                      <div style="display: flex; flex-wrap: wrap; gap: 4px;">
                        ${langDefs.map(l => chip('collection-lang-btn', l.key, l.key === lang, '', l.label[ui])).join('')}
                      </div>` : ''}
                      ${songs.length === 0 ? `<div style="padding: 8px; font-size: 12px; font-style: italic; color: var(--secondary-text-color);">${cuboaiEsc(empty)}</div>` : `
                      <button id="collectionPlayAllBtn" class="cubo-btn" style="align-self: flex-start; padding: 4px 12px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px; background: var(--success-color, #4caf50);">
                        <ha-icon icon="mdi:play" style="--mdc-icon-size: 16px;"></ha-icon>${cuboaiEsc(playAll)} (${songs.length})
                      </button>`}
                      ${songs.map((song) => {
                        const url = cuboaiYoutubeUrl(song.id);
                        return `
                        <div class="song-item" style="background: var(--card-background-color, #fff); padding: 6px 10px; border: 1px solid var(--divider-color, rgba(0,0,0,0.03));">
                          <div class="song-info" style="min-width: 0;">
                            <div class="song-name" title="${cuboaiEsc(song.title || song.name)}" style="font-size: 13px;" dir="auto">${cuboaiEsc(song.name)}</div>
                            <div style="font-size: 10px; color: var(--secondary-text-color, #727272);">${mins(song.seconds || 0)}</div>
                          </div>
                          <div class="song-actions">
                            ${this._expandedPlaylist ? `
                              <button class="cubo-btn add-to-active-btn" data-url="${url}" style="padding: 2px 8px; font-size: 11px; background: var(--success-color, #28a745);">${cuboaiT('Add')}</button>
                            ` : `
                              <button class="icon-btn quick-add-btn" data-url="${url}" title="${cuboaiT('Add to Playlist')}">
                                <ha-icon icon="mdi:playlist-plus" style="--mdc-icon-size: 20px; color: var(--secondary-text-color, #727272);"></ha-icon>
                              </button>
                            `}
                            <button class="icon-btn play-song-btn" data-url="${url}" title="${cuboaiT('Play song')}">
                              <ha-icon icon="mdi:play" style="--mdc-icon-size: 20px; color: var(--primary-color, #03a9f4);"></ha-icon>
                            </button>
                          </div>
                        </div>`;
                      }).join('')}
                    </div>
                  </div>
                `;
              }
            }

            // Render Custom/Added list of songs
            const totalSongPages = Math.ceil(filteredCustom.length / sItemsPerPage) || 1;
            if (this._songPage > totalSongPages) this._songPage = totalSongPages;
            const sStart = (this._songPage - 1) * sItemsPerPage;
            const paginatedCustom = filteredCustom.slice(sStart, sStart + sItemsPerPage);

            let customSongsHtml = paginatedCustom.map((song) => {
              const originalIdx = customSongs.findIndex(s => s.name === song.name && s.url === song.url);
              return `
                <div class="song-item">
                  <div class="song-info" style="align-items: center; gap: 8px;">
                    
                    <span class="song-badge ${cuboaiEsc(song.category.toLowerCase())}">${cuboaiEsc(song.category === 'Lullabies' ? cuboaiT('Lullabies') : song.category)}</span>
                    <div style="display: flex; flex-direction: column; min-width: 0;">
                      <div class="song-name" title="${cuboaiEsc(song.name)}" style="font-weight: 500;">${cuboaiEsc(song.name)}</div>
                      <div class="song-url" title="${cuboaiEsc(song.url)}" style="font-size: 11px; color: var(--secondary-text-color, #727272); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 250px;">${cuboaiEsc(song.url)}</div>
                      <div class="song-added-by" style="font-size: 10px; color: var(--secondary-text-color, #727272); font-style: italic;">${cuboaiT('Added by:')} ${cuboaiEsc(song.addedBy || 'System')}</div>
                    </div>
                  </div>
                  <div class="song-actions">
                    ${this._expandedPlaylist ? `
                      <button class="cubo-btn add-to-active-btn" data-url="${cuboaiEsc(song.url)}" style="padding: 2px 8px; font-size: 11px; margin-right: 4px; background: var(--success-color, #28a745);">${cuboaiT('Add')}</button>
                    ` : `
                      <button class="icon-btn quick-add-btn" data-url="${cuboaiEsc(song.url)}" title="${cuboaiT('Add to Playlist')}">
                        <ha-icon icon="mdi:playlist-plus" style="--mdc-icon-size: 20px; color: var(--secondary-text-color, #727272);"></ha-icon>
                      </button>
                    `}
                    <button class="icon-btn play-song-btn" data-url="${cuboaiEsc(song.url)}" data-lullaby="false" title="${cuboaiT('Play song')}">
                      <ha-icon icon="mdi:play" style="--mdc-icon-size: 20px; color: var(--primary-color, #03a9f4);"></ha-icon>
                    </button>
                    <button class="icon-btn edit-song-btn" data-index="${song._originalIndex}" title="${cuboaiT('Edit song')}">
                      <ha-icon icon="mdi:pencil" style="--mdc-icon-size: 20px; color: var(--secondary-text-color, #727272);"></ha-icon>
                    </button>
                    <button class="icon-btn delete-song-btn" data-index="${song._originalIndex}" title="${cuboaiT('Delete song')}">
                      <ha-icon icon="mdi:delete" style="--mdc-icon-size: 20px; color: var(--error-color, #f44336);"></ha-icon>
                    </button>
                  </div>
                </div>
              `;
            }).join('');

            if (filteredCustom.length > sItemsPerPage) {
              customSongsHtml += `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 4px; font-size: 12px;">
                  <button class="cubo-btn cubo-btn-sec song-prev-btn" style="padding: 2px 8px; ${this._songPage === 1 ? 'opacity: 0.5; pointer-events: none;' : ''}">${cuboaiT('Prev')}</button>
                  <span>${cuboaiT('Page {page} of {pages}', { page: this._songPage, pages: totalSongPages })}</span>
                  <button class="cubo-btn cubo-btn-sec song-next-btn" style="padding: 2px 8px; ${this._songPage === totalSongPages ? 'opacity: 0.5; pointer-events: none;' : ''}">${cuboaiT('Next')}</button>
                </div>
              `;
            }

            songListContainer.innerHTML = lullabiesHtml + collectionsHtml + customSongsHtml;

            // Bind song-collection accordion, style and language chips
            const toggleCollectionsBtn = songListContainer.querySelector('#toggleCollectionsBtn');
            if (toggleCollectionsBtn) {
              toggleCollectionsBtn.addEventListener('click', () => {
                this._collectionsExpanded = !this._collectionsExpanded;
                renderSongs();
              });
            }
            songListContainer.querySelectorAll('.collection-style-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                this._collectionStyle = btn.getAttribute('data-key');
                this._collectionsExpanded = true;
                renderSongs();
              });
            });
            songListContainer.querySelectorAll('.collection-lang-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                this._collectionLang = btn.getAttribute('data-key');
                this._collectionsExpanded = true;
                renderSongs();
              });
            });
            const collectionPlayAllBtn = songListContainer.querySelector('#collectionPlayAllBtn');
            if (collectionPlayAllBtn) {
              collectionPlayAllBtn.addEventListener('click', async () => {
                if (!this._hass || !this._speakerEntityId) return;
                const calls = cuboaiPlayAllCalls(this._speakerEntityId, this._collectionVisibleUrls || [], this._shuffleMode);
                const shown = this._collectionShown || {};
                saveSharedSettings({ now_source: { kind: 'collection', style: shown.style, lang: shown.lang, urls: calls.map(c => c.media_content_id), ts: Date.now() } });
                // one at a time, so the 'replace' lands before the songs queued behind it
                for (const c of calls) {
                  try { await this._hass.callService('media_player', 'play_media', c); } catch (e) { break; }
                }
              });
            }

            // Bind Lullabies accordion click
            const toggleLullabiesBtn = songListContainer.querySelector('#toggleLullabiesBtn');
            if (toggleLullabiesBtn) {
              toggleLullabiesBtn.addEventListener('click', () => {
                this._lullabiesExpanded = !this._lullabiesExpanded;
                renderSongs();
              });
            }

            // Bind Quick Add and Add to Active
            songListContainer.querySelectorAll('.add-to-active-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                const url = btn.getAttribute('data-url');
                let playlists = loadPlaylists();
                const pl = playlists.find(p => p.id === this._expandedPlaylist);
                if (pl) {
                  pl.songs.push(url);
                  savePlaylists(playlists);
                }
              });
            });

            songListContainer.querySelectorAll('.quick-add-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                const url = btn.getAttribute('data-url');
                this._quickAddUrl = url;
                
                const playlists = loadPlaylists();
                const listContainer = this.musicBar.querySelector('#quickAddPlaylistList');
                if (listContainer) {
                  listContainer.innerHTML = playlists.length === 0 
                    ? `<div style="padding: 8px; font-size: 11px; font-style: italic; color: #999; text-align: center;">${cuboaiT('No playlists created yet.')}</div>`
                    : playlists.map(p => `<div class="quick-add-pl-option" data-id="${cuboaiEsc(p.id)}" style="padding: 8px 12px; font-size: 13px; cursor: pointer; border-bottom: 1px solid var(--divider-color, rgba(0,0,0,0.05));">${cuboaiEsc(p.name)}</div>`).join('');
                    
                  // Bind clicks to options
                  listContainer.querySelectorAll('.quick-add-pl-option').forEach(opt => {
                    opt.addEventListener('click', () => {
                      const plId = opt.getAttribute('data-id');
                      let pls = loadPlaylists();
                      const pl = pls.find(p => p.id === plId);
                      if (pl) {
                        pl.songs.push(this._quickAddUrl);
                        savePlaylists(pls);
                      }
                      this.musicBar.querySelector('#quickAddModal').style.display = 'none';
                    });
                  });
                }
                
                this.musicBar.querySelector('#quickAddModal').style.display = 'flex';
                this.musicBar.querySelector('#quickAddNewName').value = '';
              });
            });

            const quickAddModal = this.musicBar.querySelector('#quickAddModal');
            if (quickAddModal && !quickAddModal.dataset.bound) {
              quickAddModal.dataset.bound = "true";
              
              this.musicBar.querySelector('#quickAddCancelBtn').addEventListener('click', () => {
                quickAddModal.style.display = 'none';
              });
              
              this.musicBar.querySelector('#quickAddNewBtn').addEventListener('click', () => {
                const name = this.musicBar.querySelector('#quickAddNewName').value.trim();
                if (name && this._quickAddUrl) {
                  let pls = loadPlaylists();
                  pls.push({ id: Date.now().toString(), name: name, songs: [this._quickAddUrl], addedBy: this._hass && this._hass.user ? this._hass.user.name : "System" });
                  savePlaylists(pls);
                  quickAddModal.style.display = 'none';
                }
              });
            }

            // Bind play button listeners
            songListContainer.querySelectorAll('.play-song-btn').forEach(btn => {
              btn.addEventListener('click', (e) => {
                const url = btn.getAttribute('data-url');
                saveSharedSettings({ now_source: null });
                const type = btn.getAttribute('data-type');
                const name = btn.getAttribute('data-name');
                
                if (this._hass) {
                    if (type === 'lullaby') {
                        if (this._lullabyEntityId) {
                            this._hass.callService('media_player', 'select_source', {
                                entity_id: this._lullabyEntityId,
                                source: name
                            });
                        }
                    } else {
                        this._hass.callService('media_player', 'play_media', {
                          entity_id: this._speakerEntityId,
                          media_content_id: url,
                          media_content_type: 'music',
                          enqueue: 'replace'
                        });
                    }
                }
              });
            });



            // Bind edit button listeners
            songListContainer.querySelectorAll('.edit-song-btn').forEach(btn => {
              btn.addEventListener('click', (e) => {
                const idx = parseInt(btn.getAttribute('data-index'));
                const customSongs = loadCustomSongs();
                const song = customSongs[idx];
                if (song) {
                  this._editingIndex = idx;
                  addForm.style.display = 'flex';
                  toggleAddFormBtn.textContent = cuboaiT('Close');
                  
                  newSongName.value = song.name;
                  newSongUrl.value = song.url;
                  
                  const reverseCatMap = {
                    "YouTube": "youtube",
                    "Spotify": "spotify",
                    "Lullabies": "lullabies"
                  };
                  newSongCat.value = reverseCatMap[song.category] || "youtube";
                  
                  const addFormTitle = this.musicBar.querySelector('#addFormTitle');
                  if (addFormTitle) addFormTitle.textContent = cuboaiT('Edit Song in Library');
                  saveSongBtn.textContent = cuboaiT('Save Changes');
                }
              });
            });

            // Bind delete button listeners
            songListContainer.querySelectorAll('.delete-song-btn').forEach(btn => {
              btn.addEventListener('click', (e) => {
                const idx = parseInt(btn.getAttribute('data-index'));
                let customSongs = loadCustomSongs();
                if (idx >= 0 && idx < customSongs.length) {
                  customSongs.splice(idx, 1);
                  saveCustomSongs(customSongs);
                }
              });
            });

            // Bind playlist action buttons
            playlistsContainer.querySelectorAll('.play-playlist-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                const playlists = loadPlaylists();
                const pl = playlists.find(p => p.id === id);
                if (pl && pl.songs.length > 0) {
                  let songs = [...pl.songs];
                  if (this._shuffleMode) {
                    songs = songs.sort(() => Math.random() - 0.5);
                  }
                  saveSharedSettings({ now_source: { kind: 'playlist', name: pl.name, urls: songs, ts: Date.now() } });
                  
                  if (this._hass) {
                    songs.forEach((url, index) => {
                      this._hass.callService('media_player', 'play_media', {
                        entity_id: this._speakerEntityId,
                        media_content_id: url,
                        media_content_type: 'music',
                        enqueue: index === 0 ? 'replace' : 'add'
                      });
                    });
                  }
                }
              });
            });

            playlistsContainer.querySelectorAll('.delete-playlist-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                let playlists = loadPlaylists();
                playlists = playlists.filter(p => p.id !== id);
                savePlaylists(playlists);
              });
            });

            playlistsContainer.querySelectorAll('.edit-playlist-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                this._expandedPlaylist = this._expandedPlaylist === id ? null : id;
                renderSongs();
              });
            });

            playlistsContainer.querySelectorAll('.remove-from-playlist-btn').forEach(btn => {
              btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-plid');
                const idx = parseInt(btn.getAttribute('data-idx'));
                let playlists = loadPlaylists();
                const pl = playlists.find(p => p.id === id);
                if (pl) {
                  pl.songs.splice(idx, 1);
                  savePlaylists(playlists);
                }
              });
            });

            const pPrevBtn = playlistsContainer.querySelector('.playlist-prev-btn');
            if (pPrevBtn) pPrevBtn.addEventListener('click', () => { this._playlistPage = Math.max(1, this._playlistPage - 1); renderSongs(); });
            
            const pNextBtn = playlistsContainer.querySelector('.playlist-next-btn');
            if (pNextBtn) pNextBtn.addEventListener('click', () => { this._playlistPage++; renderSongs(); });

            const sPrevBtn = songListContainer.querySelector('.song-prev-btn');
            if (sPrevBtn) sPrevBtn.addEventListener('click', () => { this._songPage = Math.max(1, this._songPage - 1); renderSongs(); });
            
            const sNextBtn = songListContainer.querySelector('.song-next-btn');
            if (sNextBtn) sNextBtn.addEventListener('click', () => { this._songPage++; renderSongs(); });
            } catch (renderErr) {
              console.error(renderErr);
              songListContainer.innerHTML = `<div style="color: red; padding: 10px;">${cuboaiT('Error rendering songs: {error}', { error: cuboaiEsc(renderErr.message) })}</div>`;
            }
          };

          playBtn.addEventListener('click', () => {
             const url = inputUrl.value;
             if (url && this._hass) {
                this._hass.callService('media_player', 'play_media', {
                    entity_id: this._speakerEntityId,
                    media_content_id: url,
                    media_content_type: 'music'
                });
                inputUrl.value = '';
             }
          });
          
          // -15 / +15 s inside the playing song: the speaker moves within its open talk
          // session (no reconnect, no gap).
          const seekBy = (delta) => {
            const st = this._hass && this._hass.states[this._speakerEntityId];
            const target = st ? cuboaiSeekTarget(st.attributes, Date.now(), delta) : null;
            if (target == null) return;
            this._hass.callService('media_player', 'media_seek', { entity_id: this._speakerEntityId, seek_position: target });
          };
          const seekBackBtn = this.musicBar.querySelector('#seekBackBtn');
          const seekFwdBtn = this.musicBar.querySelector('#seekFwdBtn');
          if (seekBackBtn) seekBackBtn.addEventListener('click', () => seekBy(-15));
          if (seekFwdBtn) seekFwdBtn.addEventListener('click', () => seekBy(15));
          const seekBar = this.musicBar.querySelector('#seekBar');
          if (seekBar) {
            // While the finger is down the bar is the user's: the 1 s tick must not pull it back.
            seekBar.addEventListener('input', () => {
              this._seekDragging = true;
              const dur = Number(seekBar.max) || 0;
              const v = Number(seekBar.value) || 0;
              const posEl = this.musicBar.querySelector('#nowPos');
              const leftEl = this.musicBar.querySelector('#nowLeft');
              if (posEl) posEl.textContent = cuboaiFmtTime(v);
              if (leftEl) leftEl.textContent = '-' + cuboaiFmtTime(Math.max(0, dur - v));
            });
            seekBar.addEventListener('change', () => {
              this._seekDragging = false;
              const dur = Number(seekBar.max) || 0;
              const target = Math.min(Math.max(0, dur - 1), Math.max(0, Number(seekBar.value) || 0));
              if (this._hass && dur > 0) {
                this._hass.callService('media_player', 'media_seek', { entity_id: this._speakerEntityId, seek_position: target });
              }
            });
          }

          // One volume slider for both ways music plays: it moves whichever entity is playing
          // now (cuboaiVolumeTarget). Sent on release only: for a streamed song each change
          // re-encodes it from where it is.
          const volBar = this.musicBar.querySelector('#volBar');
          if (volBar) {
            volBar.addEventListener('input', () => {
              this._volDragging = true;
              const pctEl = this.musicBar.querySelector('#nowVolPct');
              if (pctEl) pctEl.textContent = `${Number(volBar.value) || 0}%`;
            });
            volBar.addEventListener('change', () => {
              this._volDragging = false;
              const hs = this._hass && this._hass.states;
              const target = hs ? cuboaiVolumeTarget(this._speakerEntityId, hs[this._speakerEntityId], this._lullabyEntityId, hs[this._lullabyEntityId]) : null;
              if (!target) return;
              const level = Math.min(100, Math.max(0, Number(volBar.value) || 0)) / 100;
              this._hass.callService('media_player', 'volume_set', { entity_id: target.entity_id, volume_level: level });
            });
          }

          stopBtn.addEventListener('click', () => {
             if (this._hass) {
                 this._hass.callService('media_player', 'media_stop', {
                     entity_id: this._speakerEntityId
                 });
                 if (this._lullabyEntityId) {
                     this._hass.callService('media_player', 'media_stop', {
                         entity_id: this._lullabyEntityId
                     });
                 }
             }
          });

          toggleAddFormBtn.addEventListener('click', () => {
            const isVisible = addForm.style.display === 'flex';
            addForm.style.display = isVisible ? 'none' : 'flex';
            toggleAddFormBtn.textContent = isVisible ? cuboaiT('+ Add Song') : cuboaiT('Close');
            if (isVisible) {
              this._editingIndex = null;
              newSongName.value = '';
              newSongUrl.value = '';
              const lo = this.musicBar.querySelector('#listOptions');
              if (lo) lo.style.display = 'none';
              const addFormTitle = this.musicBar.querySelector('#addFormTitle');
              if (addFormTitle) addFormTitle.textContent = cuboaiT('Add Song to Library');
              saveSongBtn.textContent = cuboaiT('Add Song');
            }
            if (addFormError) addFormError.style.display = 'none';
          });

          // Removed playAllBtn listener

          // A playlist link: show how to add it (one item / its songs) and where (library only,
          // a saved playlist, or a new one named after the list), and pick its category.
          const listOptions = this.musicBar.querySelector('#listOptions');
          const listMode = this.musicBar.querySelector('#listMode');
          const listTarget = this.musicBar.querySelector('#listTarget');
          const showListOptions = () => {
            const ref = (this._editingIndex === undefined || this._editingIndex === null)
              ? cuboaiPlaylistRef(newSongUrl.value) : null;
            listOptions.style.display = ref ? 'flex' : 'none';
            if (!ref) return;
            newSongCat.value = ref.source;
            const keep = listTarget.value;
            listTarget.innerHTML = `<option value="">${cuboaiT('Library only')}</option><option value="__new__">${cuboaiT('Library + a new saved playlist')}</option>`
              + loadPlaylists().map(p => `<option value="${cuboaiEsc(p.id)}"></option>`).join('');
            // Names go in as text, never as HTML (they come from users and from YouTube/Spotify).
            const pls = loadPlaylists();
            Array.from(listTarget.options).slice(2).forEach((o, i) => { o.textContent = cuboaiT('Library + playlist "{name}"', { name: pls[i].name }); });
            if (Array.from(listTarget.options).some(o => o.value === keep)) listTarget.value = keep;
          };
          newSongUrl.addEventListener('input', showListOptions);

          const addPlaylistLink = async (ref, name) => {
            const who = this._hass && this._hass.user ? this._hass.user.name : "System";
            let list = { source: ref.source, url: ref.url, name: '', tracks: [] };
            if (listMode.value === 'songs' || !name) {
              saveSongBtn.disabled = true;
              const was = saveSongBtn.textContent;
              saveSongBtn.textContent = cuboaiT('Reading…');
              try {
                const res = await this._hass.callWS({
                  type: 'call_service', domain: 'cuboai', service: 'get_playlist',
                  service_data: { url: ref.url }, return_response: true,
                });
                list = Object.assign({}, res.response, { source: ref.source });
              } catch (e) {
                if (addFormError) {
                  addFormError.textContent = cuboaiT('Could not read the playlist: {error}', { error: (e && e.message) || e });
                  addFormError.style.display = 'block';
                }
                return;
              } finally {
                saveSongBtn.disabled = false;
                saveSongBtn.textContent = was;
              }
            }
            const out = cuboaiAddPlaylist(listMode.value, list, name, loadCustomSongs(), loadPlaylists(), listTarget.value, who);
            saveCustomSongs(out.songs);
            if (out.inPlaylist) savePlaylists(out.playlists);
            newSongName.value = '';
            newSongUrl.value = '';
            listOptions.style.display = 'none';
            addForm.style.display = 'none';
            toggleAddFormBtn.textContent = cuboaiT('+ Add Song');
            renderSongs();
          };

          saveSongBtn.addEventListener('click', () => {
            const name = newSongName.value.trim();
            const url = newSongUrl.value.trim();
            const cat = newSongCat.value;

            const listRef = (this._editingIndex === undefined || this._editingIndex === null) ? cuboaiPlaylistRef(url) : null;
            if (listRef && this._hass) {
              if (addFormError) addFormError.style.display = 'none';
              addPlaylistLink(listRef, name);
              return;
            }

            if (!name || !url) return;

            if (cat === "youtube" && !url.includes("youtube.com") && !url.includes("youtu.be")) {
              if (addFormError) {
                addFormError.textContent = cuboaiT('Please enter a valid YouTube URL (e.g. containing youtube.com or youtu.be).');
                addFormError.style.display = 'block';
              }
              return;
            }
            
            if (cat === "spotify" && !url.includes("spotify.com")) {
              if (addFormError) {
                addFormError.textContent = cuboaiT('Please enter a valid Spotify URL (e.g. containing spotify.com).');
                addFormError.style.display = 'block';
              }
              return;
            }

            if (addFormError) addFormError.style.display = 'none';

            const categoryMap = {
              youtube: "YouTube",
              spotify: "Spotify",
              lullabies: "Lullabies"
            };

            let customSongs = loadCustomSongs();

            if (this._editingIndex !== undefined && this._editingIndex !== null) {
              if (customSongs[this._editingIndex]) {
                customSongs[this._editingIndex].name = name;
                customSongs[this._editingIndex].url = url;
                customSongs[this._editingIndex].category = categoryMap[cat] || "YouTube";
              }
              this._editingIndex = null;
            } else {
              customSongs.push({
                name: name,
                url: url,
                category: categoryMap[cat] || "YouTube",
                custom: true,
                inPlaylist: false,
                addedBy: this._hass && this._hass.user ? this._hass.user.name : "System"
              });
            }
            
            saveCustomSongs(customSongs);

            newSongName.value = '';
            newSongUrl.value = '';
            addForm.style.display = 'none';
            toggleAddFormBtn.textContent = cuboaiT('+ Add Song');
            
            const addFormTitle = this.musicBar.querySelector('#addFormTitle');
            if (addFormTitle) addFormTitle.textContent = cuboaiT('Add New Song to Library');
            saveSongBtn.textContent = cuboaiT('Save');

            renderSongs();
          });
          // Removed savePlaylistBtn, cancelSavePlaylistBtn, confirmSavePlaylistBtn listeners
          
          if (toggleShuffleBtn) {
            toggleShuffleBtn.addEventListener('click', () => {
              this._shuffleMode = !this._shuffleMode;
              localStorage.setItem(`cuboai_shuffle_${deviceId}`, this._shuffleMode);
              saveSharedSettings({ shuffle: this._shuffleMode });
              renderSongs();
            });
          }

          if (toggleCacheBtn) {
            toggleCacheBtn.addEventListener('click', () => {
              const cacheEnt = findCacheSwitch();
              if (cacheEnt && this._hass) {
                const cacheOn = this._hass.states[cacheEnt].state === 'on';
                this._hass.callService('switch', cacheOn ? 'turn_off' : 'turn_on', { entity_id: cacheEnt });
                // Give HA a moment to process, then refresh the label
                setTimeout(() => { try { renderSongs(); } catch (e) {} }, 600);
              }
            });
          }

          if (clearCacheBtn) {
            clearCacheBtn.addEventListener('click', () => {
              if (this._hass && window.confirm(cuboaiT('Delete all locally cached YouTube/Spotify songs?'))) {
                this._hass.callService('cuboai', 'clear_youtube_cache', {});
              }
            });
          }
          
          if (toggleRepeatBtn) {
            toggleRepeatBtn.addEventListener('click', () => {
              let newMode = 'off';
              if (this._repeatMode === 'off') newMode = 'all';
              else if (this._repeatMode === 'all') newMode = 'one';
              else newMode = 'off';

              // Optimistic update so the chip flips instantly; the entity
              // round-trip (repeat_set → state → updateMusicStatus) confirms.
              // The entity is the live cross-device authority for repeat and
              // now survives restarts (RestoreEntity on the speaker), so
              // localStorage is only the pre-connect fallback.
              this._repeatMode = newMode;
              localStorage.setItem(`cuboai_repeat_${deviceId}`, newMode);
              try { renderSongs(); } catch (e) {}

              if (this._hass && this._speakerEntityId) {
                this._hass.callService('media_player', 'repeat_set', {
                  entity_id: this._speakerEntityId,
                  repeat: newMode
                });
              }
            });
          }
          
          if (playTimeSelect) {
            playTimeSelect.addEventListener('change', (e) => {
              if (this._hass && this._speakerEntityId) {
                // Entity ids derive from the entity NAME ("{baby} Speaker Play Time"),
                // so build it from the speaker's object id — the old hardcoded
                // "number.cuboai_speaker_timer_<device>" guess never existed.
                const base = this._speakerEntityId.split('.')[1].replace(/_speaker$/, '');
                const minutes = parseInt(e.target.value);
                // Play Time governs card playback (streams AND lullabies played
                // from the card — HA sends the lullaby stop). The separate
                // Lullaby Timer entity stays camera-native for plays from the
                // entity controls / CuboAI app.
                this._hass.callService('number', 'set_value', {
                  entity_id: `number.${base}_speaker_play_time`,
                  value: minutes
                });
              }
            });
          }
          

          const onFilterChange = () => {
            this._songPage = 1;
            renderSongs();
          };
          const sortFilter = this.musicBar.querySelector('#sortFilter');
          searchBar.addEventListener('input', onFilterChange);
          categoryFilter.addEventListener('change', onFilterChange);
          sortFilter.addEventListener('change', onFilterChange);
          userFilter.addEventListener('change', (e) => {
            this._userFilter = e.target.value;
            onFilterChange();
          });
          
          const playlistUserFilter = this.musicBar.querySelector('#playlistUserFilter');
          if (playlistUserFilter) {
            playlistUserFilter.addEventListener('change', (e) => {
              this._playlistUserFilter = e.target.value;
              this._playlistPage = 1;
              renderSongs();
            });
          }

          // Initial Render
          renderSongs();
        }
        
        // Use an interval to ensure the button stays attached even if the child re-renders
        if (!this.attachInterval) {
          this.attachInterval = setInterval(() => {
            cuboaiGuardPipButton(this);
            cuboaiParkFloating(this);
            cuboaiStopReplaced(this, Date.now());
            cuboaiRevivePlayer(this, Date.now());
            cuboaiResumePaused(this, Date.now());
            // Penetrate Shadow DOM if it exists
            const root = this.content.shadowRoot || this.content;
            const player = root.querySelector('.player') || root.querySelector('.card') || root;
            const video = root.querySelector('video');
            const audio = root.querySelector('audio');
            const volumeIcon = root.querySelector('.volume');
            cuboaiDressVideo(this);

            // Speaker button visibility. webrtc-camera creates it display:none
            // and only reveals it after audio is detected on each (re)connect —
            // that's the "button blinks out / missing for a second" on MSE, so
            // on desktop/Android we pin it ALWAYS visible. Apple WebKit (iOS —
            // every iOS browser) keeps STOCK webrtc-camera behaviour (as in
            // v2.3.x): the icon appears once audio is detected and the user
            // taps it to unmute — forcing it visible there covered the native
            // player controls, and hiding it removed the unmute button.
            if (!this._cuboVolumeStyleDone && root.querySelector('.controls')
                && !(navigator.vendor && navigator.vendor.includes('Apple'))) {
              this._cuboVolumeStyleDone = true;
              const st = document.createElement('style');
              st.textContent = '.controls .volume { display: block !important; }';
              (root.querySelector('.card') || this.content).appendChild(st);
            }
            // video-rtc force-mutes on ANY play() rejection (its autoplay
            // fallback) — including harmless AbortErrors from MSE source
            // reloads. That's the "starts unmuted, flips to mute after a few
            // seconds" bug. If the video got muted and neither we nor the
            // user asked for it, undo it. Retries are capped: when the
            // browser GENUINELY blocks sound, unmuting pauses playback, so
            // after 3 failed attempts we accept muted and wait for the first
            // user interaction instead of fighting a losing battle.
            if (video && video.muted && !this.isMuted && !this._userMutedThisSession
                && !this._soundNeedsGesture
                && !(navigator.vendor && navigator.vendor.includes('Apple'))) {
              if (!video.paused && (this._reUnmuteAttempts || 0) < 3) {
                this._reUnmuteAttempts = (this._reUnmuteAttempts || 0) + 1;
                video.muted = false;
                // Chrome punishes a gesture-less unmute by PAUSING the video
                // ("Unmuting failed and the element was paused instead").
                // Detect that right away, revert to muted playback so the
                // stream doesn't freeze, and stop attempting until a gesture.
                setTimeout(() => {
                  if (video.paused) {
                    this._soundNeedsGesture = true;
                    this.isMuted = true;
                    video.muted = true;
                    video.play().catch(() => {});
                    if (this._armGestureUnmute) this._armGestureUnmute();
                  }
                }, 80);
              } else {
                this.isMuted = true; // browser insists — wait for a gesture
                if (this._armGestureUnmute) this._armGestureUnmute();
              }
            } else if (video && !video.muted) {
              this._reUnmuteAttempts = 0;
            }
            // Keep the icon truthful (mute state can change before the
            // player's own volumechange listener is wired up).
            if (video && volumeIcon) {
              const wantIcon = video.muted ? 'mdi:volume-mute' : 'mdi:volume-high';
              if (volumeIcon.icon !== wantIcon) volumeIcon.icon = wantIcon;
            }

            if (!this.micButton.isConnected || (player && !player.contains(this.micButton))) {
              if (player) player.appendChild(this.micButton);
              else root.appendChild(this.micButton);
            }
            
            if (this.bpmOverlay && (!this.bpmOverlay.isConnected || (player && !player.contains(this.bpmOverlay)))) {
              if (player) player.appendChild(this.bpmOverlay);
              else root.appendChild(this.bpmOverlay);
            }
            
            if (this.envOverlay && (!this.envOverlay.isConnected || (player && !player.contains(this.envOverlay)))) {
              if (player) player.appendChild(this.envOverlay);
              else root.appendChild(this.envOverlay);
            }

            if (this.tsOverlay && (!this.tsOverlay.isConnected || (player && !player.contains(this.tsOverlay)))) {
              if (player) player.appendChild(this.tsOverlay);
              else root.appendChild(this.tsOverlay);
            }
            
            if ((video || audio) && volumeIcon) {
              // Ensure the media matches our memory when it first loads
              if (video && !video.dataset.cuboInit) {
                video.dataset.cuboInit = "true";

                // Keep sound and picture going on MSE, the path a phone takes
                // away from home (mobile data through the tunnel): the card
                // owns the playback speed and stops video-rtc's 5 s trim from
                // deleting the frames being played. See cuboaiSteerMsePlayback.
                cuboaiSteerMsePlayback(video);
                // Keep the last picture over the black gap while the player
                // changes stream (Wi-Fi <-> mobile data), and hand it over to a
                // card Home Assistant rebuilt for the same camera.
                cuboaiBridgeGap(video, this._liveDeviceId);

                // Show the full camera frame instead of cropping/zooming in.
                // The inner <video> otherwise crops the (near-square) CuboAI
                // frame to the card's aspect ratio and looks "zoomed in".
                video.style.setProperty('object-fit', 'contain', 'important');

                // Apply the desired audio state to this (possibly re-created)
                // video. When the setting wants sound we TRY unmuted playback
                // first — browsers allow unmuted autoplay on frequently-visited
                // sites — and only fall back to muted + unmute-on-first-
                // interaction when the browser blocks it. An explicit mute by
                // the user always wins (_userMutedThisSession).
                // Apple WebKit (iOS) is excluded: the video plays with NATIVE
                // player controls there, mute/unmute belongs to the native
                // speaker button, and scripted mute changes fight the user.
                const isAppleAudio = navigator.vendor && navigator.vendor.includes('Apple');
                const armGestureUnmute = () => {
                  if (this._autoUnmuteArmed) return;
                  this._autoUnmuteArmed = true;
                  const doAutoUnmute = (e) => {
                    // Not while a talk holds the sound off; stays armed for
                    // the first tap after it.
                    if (this._mic && this._mic.talkMute) return;
                    window.removeEventListener('pointerdown', doAutoUnmute, true);
                    this._autoUnmuteArmed = false;
                    if (this._userMutedThisSession) return;
                    // Let a click on the player's own volume button be handled
                    // by it alone — no double-toggle.
                    const path = (e && e.composedPath) ? e.composedPath() : [];
                    if (path.some(el => el && el.classList && el.classList.contains('volume'))) return;
                    const r = this.content?.shadowRoot || this.content;
                    const vv = r?.querySelector('video');
                    const aa = r?.querySelector('audio');
                    this.isMuted = false;
                    this._reUnmuteAttempts = 0; // gesture given — watchdog may guard again
                    this._soundNeedsGesture = false;
                    if (vv) {
                      vv.muted = false;
                      // Chrome may have PAUSED the video when a gesture-less
                      // unmute was attempted — resume it now that we have one.
                      if (vv.paused) vv.play().catch(() => {});
                    }
                    if (aa) aa.muted = false;
                  };
                  window.addEventListener('pointerdown', doAutoUnmute, true);
                };
                // Expose to the watchdog interval (it gives up re-unmuting
                // after repeated browser blocks and needs to arm this).
                this._armGestureUnmute = armGestureUnmute;

                // Only attempt an immediate unmute if the user has ALREADY
                // interacted with the page (userActivation). A gesture-less
                // unmute makes Chrome pause the video and log "Unmuting failed
                // and the element was paused" — so when there's been no
                // interaction yet we simply stay muted and unmute on the first
                // tap (armGestureUnmute), which is silent and clean.
                const hasInteracted = !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
                if (!isAppleAudio && this._wantUnmuted && !this._userMutedThisSession && !this._soundNeedsGesture
                    && !(this._mic && this._mic.talkMute)) {
                  if (hasInteracted) {
                    video.muted = false;
                    this.isMuted = false;
                    const p = video.play();
                    if (p && p.catch) {
                      p.catch((err) => {
                        // Only a real autoplay-policy block means "the browser
                        // refuses sound". MSE reloads reject pending play()
                        // calls with AbortError ("interrupted by a new load
                        // request") — muting on those would silence the card a
                        // few seconds after it correctly started unmuted.
                        if (err && err.name !== 'NotAllowedError') return;
                        this._soundNeedsGesture = true;
                        this.isMuted = true;
                        video.muted = true;
                        video.play().catch(() => {});
                        armGestureUnmute();
                      });
                    }
                  } else {
                    // No interaction yet — stay muted (clean autoplay) and wait
                    // for the first gesture to bring the sound up.
                    video.muted = true;
                    this.isMuted = true;
                    this._soundNeedsGesture = true;
                    armGestureUnmute();
                  }
                } else if (!isAppleAudio) {
                  video.muted = this.isMuted;
                }
                this._reUnmuteAttempts = 0;

                // Apple devices (iOS/Safari) use strict native media players and break if patched.
                // We reliably detect Apple engines by checking the vendor string.
                const isAppleWebKit = navigator.vendor && navigator.vendor.includes('Apple');

                // Android Chrome hardware-decodes the WebRTC/MSE video, and hardware
                // frames can't be read back into a <canvas> — so the canvas-overlay PiP
                // technique below produces a black/empty picture and requestPictureInPicture
                // rejects ("open video minimized not working", issue #87). On Android we
                // therefore skip the canvas patch and let the browser's NATIVE PiP run on
                // the real video element (it works; it just lacks the drawn BPM/temp overlays).
                const isAndroid = /android/i.test(navigator.userAgent || '');

                // Fullscreen Patch: redirect video fullscreen to the player container
                if (!isAppleWebKit) {
                    const originalFs = video.requestFullscreen || video.webkitRequestFullscreen;
                    if (originalFs) {
                       video.requestFullscreen = function(options) {
                          if (player && player.requestFullscreen) return player.requestFullscreen(options);
                          if (player && player.webkitRequestFullscreen) return player.webkitRequestFullscreen(options);
                          return originalFs.call(video, options);
                       };
                       if (video.webkitRequestFullscreen) video.webkitRequestFullscreen = video.requestFullscreen;
                    }
                }


                // PiP Patch: Canvas stream overlay technique (desktop Chrome only —
                // Apple uses native PiP, and Android can't read HW-decoded frames into
                // a canvas so it also uses native PiP; see isAndroid note above, #87).
                if (!isAppleWebKit && !isAndroid) {
                    const originalPip = video.requestPictureInPicture;
                    if (originalPip) {
                       video.crossOrigin = "anonymous";
                   const self = this;
                   
                   const setupPip = () => {
                       if (video._pipVideo) return;
                       
                       const cvs = document.createElement('canvas');
                       cvs.width = video.videoWidth || 1920;
                       cvs.height = video.videoHeight || 1080;
                       const ctx = cvs.getContext('2d');
                       
                       const pipVideo = document.createElement('video');
                       pipVideo.muted = true;
                       pipVideo.autoplay = true;
                       
                       const stream = cvs.captureStream(30);
                       pipVideo.srcObject = stream;
                       pipVideo.style.position = 'absolute';
                       pipVideo.style.width = '1px';
                       pipVideo.style.height = '1px';
                       pipVideo.style.opacity = '0.01';
                       pipVideo.style.pointerEvents = 'none';
                       self.appendChild(pipVideo);
                       
                       pipVideo.addEventListener('volumechange', () => {
                           if (audio) {
                               audio.muted = pipVideo.muted;
                               self.isMuted = audio.muted;
                               if (volumeIcon) {
                                   volumeIcon.icon = self.isMuted ? 'mdi:volume-mute' : 'mdi:volume-high';
                               }
                           }
                       });
                       
                       video._pipVideo = pipVideo;
                       video._pipCanvas = cvs;
                       video._pipCtx = ctx;
                       
                       // Keep the canvas stream alive in the background at 1fps
                       // This ensures pipVideo successfully loads its metadata
                       // so requestPictureInPicture doesn't reject synchronously.
                       setInterval(() => {
                           if (!video._pipActive && video.videoWidth > 0) {
                               if (cvs.width !== video.videoWidth || cvs.height !== video.videoHeight) {
                                   cvs.width = video.videoWidth;
                                   cvs.height = video.videoHeight;
                               }
                               ctx.drawImage(video, 0, 0, cvs.width, cvs.height);
                           }
                       }, 1000);
                       
                       pipVideo.addEventListener('leavepictureinpicture', () => {
                          video._pipActive = false;
                       });
                       
                       pipVideo.play().catch(e => console.error("PiP background play failed", e));
                   };
                   
                   setupPip();
                   video.addEventListener('playing', setupPip);
                   if (audio) audio.addEventListener('playing', setupPip);
                   
                   video.requestPictureInPicture = function() {
                      if (!video._pipVideo) {
                          setupPip();
                      }
                      
                      // Ensure audio track is attached dynamically
                      if (audio && audio.srcObject && video._pipVideo.srcObject) {
                          const audioTracks = audio.srcObject.getAudioTracks();
                          const existingTracks = video._pipVideo.srcObject.getAudioTracks();
                          if (audioTracks.length > 0 && existingTracks.length === 0) {
                              video._pipVideo.srcObject.addTrack(audioTracks[0]);
                          }
                      }
                      
                      video._pipActive = true;
                      
                      const drawFrame = () => {
                          if (!video._pipActive) return;
                          const cvs = video._pipCanvas;
                          const ctx = video._pipCtx;
                          if (video.videoWidth > 0 && video.videoHeight > 0) {
                              if (cvs.width !== video.videoWidth || cvs.height !== video.videoHeight) {
                                  cvs.width = video.videoWidth;
                                  cvs.height = video.videoHeight;
                              }
                              ctx.drawImage(video, 0, 0, cvs.width, cvs.height);
                              
                              // Draw Overlays
                              const drawIcon = (pathData, color, x, y, size) => {
                                  ctx.save();
                                  ctx.translate(x, y);
                                  const scale = size / 24;
                                  ctx.scale(scale, scale);
                                  ctx.fillStyle = color;
                                  ctx.fill(new Path2D(pathData));
                                  ctx.restore();
                              };

                              const drawPill = (text, iconPath, iconColor, x, y, size) => {
                                  ctx.font = `bold ${size}px Arial`;
                                  const textWidth = ctx.measureText(text).width;
                                  const padding = size * 0.5;
                                  const iconSize = size * 1.2;
                                  const gap = size * 0.3;
                                  const width = padding + iconSize + gap + textWidth + padding;
                                  const height = size * 1.8;
                                  const radius = height / 2;
                                  
                                  // Draw background
                                  ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
                                  ctx.beginPath();
                                  ctx.roundRect(x, y - height/2, width, height, radius);
                                  ctx.fill();
                                  
                                  // Draw icon
                                  drawIcon(iconPath, iconColor, x + padding, y - iconSize/2, iconSize);
                                  
                                  // Draw text
                                  ctx.fillStyle = "white";
                                  ctx.textAlign = "left";
                                  ctx.textBaseline = "middle";
                                  ctx.fillText(text, x + padding + iconSize + gap, y);
                                  
                                  return width;
                              };
                              
                              const pathHeartPulse = "M7.5,4A5.5,5.5 0 0,0 2,9.5C2,10 2.09,10.5 2.22,11H6.3L7.57,7.63C7.87,6.83 9.05,6.75 9.43,7.63L11.5,13L12.09,11.58C12.22,11.25 12.57,11 13,11H21.78C21.91,10.5 22,10 22,9.5A5.5,5.5 0 0,0 16.5,4C14.64,4 13,4.93 12,6.34C11,4.93 9.36,4 7.5,4V4M3,12.5A1,1 0 0,0 2,13.5A1,1 0 0,0 3,14.5H5.44L11,20C12,20.9 12,20.9 13,20L18.56,14.5H21A1,1 0 0,0 22,13.5A1,1 0 0,0 21,12.5H13.4L12.47,14.8C12.07,15.81 10.92,15.67 10.55,14.83L8.5,9.5L7.54,11.83C7.39,12.21 7.05,12.5 6.6,12.5H3Z";
                              const pathThermometer = "M15 13V5A3 3 0 0 0 9 5V13A5 5 0 1 0 15 13M12 4A1 1 0 0 1 13 5V8H11V5A1 1 0 0 1 12 4Z";
                              const pathWaterPercent = "M12,3.25C12,3.25 6,10 6,14C6,17.32 8.69,20 12,20A6,6 0 0,0 18,14C18,10 12,3.25 12,3.25M14.47,9.97L15.53,11.03L9.53,17.03L8.47,15.97M9.75,10A1.25,1.25 0 0,1 11,11.25A1.25,1.25 0 0,1 9.75,12.5A1.25,1.25 0 0,1 8.5,11.25A1.25,1.25 0 0,1 9.75,10M14.25,14.5A1.25,1.25 0 0,1 15.5,15.75A1.25,1.25 0 0,1 14.25,17A1.25,1.25 0 0,1 13,15.75A1.25,1.25 0 0,1 14.25,14.5Z";
                              
                              const bpm = self._currentBpmText;
                              if (bpm) {
                                  const textWidth = ctx.measureText(bpm).width;
                                  const size = 48;
                                  const totalWidth = size * 0.5 + size * 1.2 + size * 0.3 + textWidth + size * 0.5;
                                  drawPill(bpm, pathHeartPulse, "#f44336", cvs.width / 2 - totalWidth / 2, 80, size);
                              }
                              
                              const temp = self._currentTempText;
                              const humi = self._currentHumiText;
                              if (temp || humi) {
                                  let currentX = 40;
                                  const ey = cvs.height - 60;
                                  const gap = 20;
                                  
                                  if (temp) {
                                      currentX += drawPill(temp, pathThermometer, "#ff9800", currentX, ey, 48) + gap;
                                  }
                                  if (humi) {
                                      drawPill(humi, pathWaterPercent, "#03a9f4", currentX, ey, 48);
                                  }
                              }
                          }
                          
                          requestAnimationFrame(drawFrame);
                      };
                      
                      drawFrame();
                      
                      // Synchronously request PiP to preserve user gesture
                      return video._pipVideo.requestPictureInPicture().catch(e => {
                          video._pipActive = false;
                          console.error("Custom PiP failed, falling back to standard PiP:", e);
                          return originalPip.call(video);
                      });
                   };
                }

              }
            } // ADDED MISSING BRACKET FOR if (video && !video.dataset.cuboInit)
            
            if (audio && !audio.dataset.cuboInit) {
              audio.dataset.cuboInit = "true";
              }
              if (!volumeIcon.dataset.cuboInit) {
                volumeIcon.dataset.cuboInit = "true";
                volumeIcon.icon = this.isMuted ? 'mdi:volume-mute' : 'mdi:volume-high';
              }
              
              if (!volumeIcon.dataset.cuboHooked) {
                volumeIcon.dataset.cuboHooked = "true";
                volumeIcon.addEventListener('click', () => {
                  // A speaker tap during a talk that muted the room is the
                  // user's own choice: the end of the talk leaves it alone.
                  if (this._mic && this._mic.talkMute) this._mic.talkMute.touched = true;
                  setTimeout(() => {
                    this.isMuted = video ? video.muted : (audio ? audio.muted : false);
                    // The user's explicit choice wins: once they mute, stop
                    // auto-unmuting for the rest of this page view (and resume
                    // if they unmute again themselves).
                    this._userMutedThisSession = this.isMuted;
                    if (audio) audio.muted = this.isMuted;
                    localStorage.setItem(`cuboai_muted_${deviceId}`, this.isMuted ? 'true' : 'false');
                    // Sync mute across devices (respected only in 'remember' mode)
                    if ((this._config?.default_mute_state || 'remember') === 'remember') {
                      this._setSharedSetting(deviceId, { muted: this.isMuted });
                    }
                  }, 100);
                });
              }
            }
          }, 500);
        }
      });
    } else {
      // If content already exists, just update hass
      if (this.content.setConfig && this._hass) {
        this.content.hass = this._hass;
      }
      // Built once, so a re-render that detached the bar would lose it
      // permanently; put it back instead. "Detached" means no longer this
      // card's child, not "off the page": a whole card that is off the page for
      // a moment (it is taken in by a new card, cuboaiFloatingHost) still has
      // its bar in place, and appending it again moved it below the music.
      if (this.dvrBar && this.dvrBar.parentNode !== this) this.appendChild(this.dvrBar);
    }

      let tempState = null;
      let humiState = null;
      let bpmState = null;
      let babyName = null;
      
      if (this._speakerEntityId) {
          const nameParts = this._speakerEntityId.replace('media_player.', '').replace('_speaker', '').split('_');
          babyName = nameParts[nameParts.length - 1]; // e.g. "nursery"
      }

      for (const entity_id in hass.states) {
          if (entity_id.startsWith('sensor.cuboai_') && !entity_id.includes('alert')) {
              if (babyName && !entity_id.includes(babyName)) continue;
              if (entity_id.includes('temperature') && !entity_id.includes('thermometer')) tempState = hass.states[entity_id];
              else if (entity_id.includes('humidity')) humiState = hass.states[entity_id];
              else if (entity_id.includes('mat_bpm')) bpmState = hass.states[entity_id];
          }
      }

      // A sensor that is missing/unknown/unavailable renders NOTHING, not "??":
      // the mat and thermometer are sold separately, so on many cameras these
      // entities simply do not exist and a permanent "?? BPM" floating on the
      // video is noise (issue #100). The config flags are a hard off switch on
      // top of that auto-hide (show_mat_overlay / show_env_overlay, default on).
      const _live = (sens) => sens && sens.state !== 'unknown' && sens.state !== 'unavailable';

      if (this.bpmOverlay) {
        const wanted = !this._config || this._config.show_mat_overlay !== false;
        if (wanted && _live(bpmState)) {
          const parsed = parseFloat(bpmState.state);
          const bpmText = !isNaN(parsed) ? Math.round(parsed) : bpmState.state;
          this.bpmOverlay.innerHTML = `<ha-icon icon="mdi:heart-pulse" style="margin-right: 4px; color: #ff4a4a; --mdc-icon-size: 18px;"></ha-icon>${bpmText} BPM`;
          this.bpmOverlay.style.display = 'flex';
          this._currentBpmText = bpmText + " BPM";
        } else {
          this.bpmOverlay.style.display = 'none';
          this._currentBpmText = "";
        }
      }

      if (this.envOverlay) {
        const wanted = !this._config || this._config.show_env_overlay !== false;
        let envHtml = '';
        this._currentTempText = "";
        this._currentHumiText = "";
        if (wanted && _live(tempState)) {
            const parsed = parseFloat(tempState.state);
            const tempText = !isNaN(parsed) ? Math.round(parsed) : tempState.state;
            let tempUnit = "°C";
            if (tempState.attributes.unit_of_measurement) {
                tempUnit = tempState.attributes.unit_of_measurement.replace(/[^A-Za-z0-9°CF]/g, '');
            }
            envHtml += `<span style="display:flex;align-items:center;"><ha-icon icon="mdi:thermometer" style="margin-right: 2px; color: #ff9800; --mdc-icon-size: 18px;"></ha-icon>${tempText}${tempUnit}</span>`;
            this._currentTempText = tempText + tempUnit;
        }
        if (wanted && _live(humiState)) {
            const parsed = parseFloat(humiState.state);
            const humiText = !isNaN(parsed) ? Math.round(parsed) : humiState.state;
            const humiUnit = (humiState.attributes.unit_of_measurement) || "%";
            envHtml += `<span style="display:flex;align-items:center;"><ha-icon icon="mdi:water-percent" style="margin-right: 2px; color: #03a9f4; --mdc-icon-size: 18px;"></ha-icon>${humiText}${humiUnit}</span>`;
            this._currentHumiText = humiText + humiUnit;
        }
        if (envHtml) {
          this.envOverlay.innerHTML = envHtml;
          this.envOverlay.style.display = 'flex';
        } else {
          this.envOverlay.style.display = 'none';
        }
      }

      if (!this._initialized) {
        this._initialized = true;
        this.updateMusicStatus(hass, this._speakerEntityId, this._lullabyEntityId);
      }

      // Check if media library updated to automatically refresh the song list
      let currentLibraryStateObj = null;
      for (const key in hass.states) {
        if (key.startsWith('sensor.cuboai_media_library')) {
          currentLibraryStateObj = hass.states[key];
          break;
        }
      }
      const newLibraryStateStr = currentLibraryStateObj ? JSON.stringify(currentLibraryStateObj.attributes) : null;
      if (this._lastLibraryStateStr !== newLibraryStateStr) {
        this._lastLibraryStateStr = newLibraryStateStr;
        // Adopt shuffle changes made on other devices (skipped for a few
        // seconds after a local toggle so our own optimistic state wins)
        try {
          if (currentLibraryStateObj && this._deviceId &&
              (!this._settingsWriteTs || Date.now() - this._settingsWriteTs > 3000)) {
            const shared = (currentLibraryStateObj.attributes.settings || {})[this._deviceId] || {};
            if (shared.shuffle !== undefined) {
              this._shuffleMode = !!shared.shuffle;
              // Keep the pre-sync fallback fresh so a cold page load (before
              // the library sensor arrives) starts from the synced value.
              try { localStorage.setItem(`cuboai_shuffle_${this._deviceId}`, this._shuffleMode); } catch (e) {}
            }
            // Adopt a mute change from another device (only in 'remember' mode).
            if (shared.muted !== undefined && (this._config?.default_mute_state || 'remember') === 'remember') {
              const wantMuted = !!shared.muted;
              const talkMute = this._mic && this._mic.talkMute;
              if (talkMute) {
                // Muted for a talk (talk_mutes_speaker): the other device's
                // choice is what the end of the talk brings back.
                talkMute.wasMuted = wantMuted;
                talkMute.wasIsMuted = wantMuted;
              } else if (wantMuted !== this.isMuted) {
                this.isMuted = wantMuted;
                const root = this.content?.shadowRoot || this.content;
                if (root) {
                  const v = root.querySelector('video');
                  const a = root.querySelector('audio');
                  const vi = root.querySelector('.volume');
                  if (v) v.muted = wantMuted;
                  if (a) a.muted = wantMuted;
                  if (vi) vi.icon = wantMuted ? 'mdi:volume-mute' : 'mdi:volume-high';
                }
              }
            }
          }
        } catch (e) {}
        if (this.musicBar && typeof this._renderSongsFn === 'function') {
           this._renderSongsFn();
        }
      }

      if (this.musicBar && this._speakerEntityId) {
        this.updateMusicStatus(hass, this._speakerEntityId, this._lullabyEntityId);
      }
    } catch (err) {
      console.error(err);
      this.innerHTML = `<div style="background: #fee; border: 1px solid #fcc; color: #c00; padding: 15px; border-radius: 8px;"><h3>${cuboaiT('CuboAI Card Error')}</h3><p>${err.message}</p><pre style="overflow: auto; max-height: 150px;">${err.stack}</pre></div>`;
    }
  }

  setConfig(config) {
    cuboaiRegisterCard(this);
    try {
      if (!config) {
        throw new Error(cuboaiT('Invalid configuration (config is undefined)'));
      }
      if (this._proxy) {                                   // hosting another card: it gets the change
        this._config = config;
        this._proxy.setConfig(config);
        return;
      }
      this._config = config;
      if (this._userFilter === undefined) {
        this._userFilter = config.default_song_filter || 'all';
      }
      if (this._playlistUserFilter === undefined) {
        this._playlistUserFilter = config.default_playlist_filter || 'all';
      }
      if (this.config && this.config.device_id !== config.device_id) {
         // Config changed via editor, update child
         if (this.content && config.device_id) {
           const found = cuboaiFindCameraState(this._hass, config.device_id);
           if (found) {
             const webrtcConfig = cuboaiWebrtcConfig(found, this.isMuted);
             customElements.whenDefined('webrtc-camera').then(() => {
               // Not while a recording is playing: this fires on any config
               // touch and would drop the user back to live mid-scrub.
               if (!this._dvrPlaying) {
                 this.content.setConfig(webrtcConfig);
                 this._liveDeviceId = cuboaiCameraDeviceId(found);   // what is remembered follows the picture
               }
             });
           }
         } else if (this.content && !config.device_id) {
             // Fallback to auto-detect. The old scan looked for
             // `media_player.cuboai_speaker_<id>`, but media_player.py names the
             // entity "<baby> Speaker" so the id is `media_player.<baby>_speaker`
             // — deviceId was therefore always null and this branch was dead
             // code (#89). Use the same attribute scan the render path uses.
             let deviceId = null;
             if (this._hass && this._hass.states) {
               for (const entity_id in this._hass.states) {
                 if (entity_id.startsWith('media_player.') && entity_id.endsWith('_speaker')) {
                   const attrs = this._hass.states[entity_id].attributes || {};
                   if (attrs.device_id) {
                     deviceId = attrs.device_id;
                     break;
                   }
                 }
               }
             }
             // A null deviceId is fine — the matcher falls back to the sole
             // CuboAI camera when there is exactly one.
             const found = cuboaiFindCameraState(this._hass, deviceId);
             if (found) {
               const webrtcConfig = cuboaiWebrtcConfig(found, this.isMuted);
               customElements.whenDefined('webrtc-camera').then(() => {
                 // Not while a recording is playing: this fires on any config
                 // touch and would drop the user back to live mid-scrub.
                 if (!this._dvrPlaying) {
                   this.content.setConfig(webrtcConfig);
                   this._liveDeviceId = cuboaiCameraDeviceId(found);   // the mic follows the picture
                 }
               });
             }
         }
      }
      this.config = config;
    } catch (err) {
      console.error("CuboAI Card setConfig Error:", err);
      this._error = err;
    }
  }

  updateMusicStatus(hass, speakerEntityId, lullabyEntityId) {
    if (!this.musicBar) return;
    if (this._config && this._config.show_music === false) return;  // hidden section (issue #100)
    const speakerState = hass.states[speakerEntityId];
    const lullabyState = lullabyEntityId ? hass.states[lullabyEntityId] : null;
    
    if (speakerState && speakerState.attributes) {
      const haRepeat = speakerState.attributes.repeat;
      if (haRepeat !== undefined && this._repeatMode !== haRepeat) {
        this._repeatMode = haRepeat;
        const toggleRepeatBtn = this.musicBar ? this.musicBar.querySelector('#toggleRepeatBtn') : null;
        if (toggleRepeatBtn) {
          let rColor = this._repeatMode === 'off' ? 'inherit' : '#4caf50';
          let rIcon = this._repeatMode === 'one' ? 'mdi:repeat-once' : 'mdi:repeat';
          toggleRepeatBtn.innerHTML = `<ha-icon icon="${rIcon}" style="--mdc-icon-size: 14px; color: ${rColor};"></ha-icon> <span>${cuboaiRepeatText(this._repeatMode)}</span>`;
        }
      }
    }
    
    if (speakerEntityId) {
      // Derive from the speaker's object id — entity ids come from entity names
      const base = speakerEntityId.split('.')[1].replace(/_speaker$/, '');
      const timerState = hass.states[`number.${base}_speaker_play_time`];
      if (timerState && this.musicBar) {
        const playTimeSelect = this.musicBar.querySelector('#playTimeSelect');
        if (playTimeSelect && playTimeSelect.value !== timerState.state) {
          playTimeSelect.value = timerState.state;
        }
      }
    }
    if (!speakerState) return;

    let activeState = speakerState.state;
    let activeAttributes = speakerState.attributes || {};
    let isLullabyPlaying = false;

    if (lullabyState && lullabyState.state === 'playing') {
      activeState = 'playing';
      activeAttributes = lullabyState.attributes || {};
      isLullabyPlaying = true;
    }
    
    const nowPlayingDiv = this.musicBar.querySelector('#nowPlaying');
    const nowPlayingText = this.musicBar.querySelector('#nowPlayingText');
    
    if (nowPlayingDiv && nowPlayingText) {
      if (activeState === 'playing') {
        let title = cuboaiT('Unknown Song');
        if (isLullabyPlaying) {
          title = lullabyState.attributes.source || cuboaiT('Lullaby');
        } else {
          const activeUrl = activeAttributes.media_content_id || activeAttributes.media_title;
          if (activeUrl) {
            let customSongs = [];
            try {
              let libraryState = null;
              if (hass.states) {
                for (const key in hass.states) {
                  if (key.startsWith('sensor.cuboai_media_library')) {
                    libraryState = hass.states[key];
                    break;
                  }
                }
              }
              if (libraryState && libraryState.attributes && libraryState.attributes.custom_songs) {
                customSongs = libraryState.attributes.custom_songs;
              }
              if (customSongs.length === 0) {
                // device_id comes from the speaker's attributes — parsing the
                // entity_id ("...".split('_')[2]) just returns "speaker".
                const deviceId = (speakerState.attributes || {}).device_id;
                if (deviceId) {
                  customSongs = JSON.parse(localStorage.getItem(`cuboai_custom_songs_${deviceId}`)) || [];
                }
              }
            } catch(e) {}
            const song = customSongs.find(s => {
              if (s.url === activeUrl) return true;
              
              const getVid = (u) => {
                try {
                  const m = u.match(/(?:v=|\/)([0-9A-Za-z_-]{11})(?:&|\?|$)/);
                  return m ? m[1] : u;
                } catch(e) { return u; }
              };
              
              const vidS = getVid(s.url);
              const vidA = getVid(activeUrl);
              
              if (vidS.length === 11 && vidS === vidA) return true;
              
              return activeUrl.includes(s.url) || s.url.includes(activeUrl);
            });
            const collectionName = song ? null : cuboaiCollectionSongName(activeUrl);
            if (song) title = song.name;
            else if (collectionName) title = collectionName;
            else if (activeAttributes.media_title && activeAttributes.media_title !== activeAttributes.media_content_id) title = activeAttributes.media_title;
            else title = activeUrl;
          } else {
            title = activeAttributes.media_title || cuboaiT('Unknown Song');
          }
        }
        const artist = isLullabyPlaying ? cuboaiT('CuboAI Lullaby') : (activeAttributes.media_artist || '');
        nowPlayingDiv.style.display = 'flex';
        nowPlayingText.textContent = cuboaiT('Now Playing: {title}', { title: `${title}${artist ? ` - ${artist}` : ''}` });
        const nowPlayingFrom = this.musicBar.querySelector('#nowPlayingFrom');
        if (nowPlayingFrom) {
          let fromText = '';
          try {
            if (!isLullabyPlaying) {
              const devId = (speakerState.attributes || {}).device_id;
              const lib = Object.keys(hass.states || {}).filter(k => k.startsWith('sensor.cuboai_media_library')).map(k => hass.states[k])[0];
              const src = lib && lib.attributes && lib.attributes.settings && devId ? (lib.attributes.settings[devId] || {}).now_source : null;
              const custom = (lib && lib.attributes && lib.attributes.custom_songs) || [];
              const nameOf = (u) => cuboaiCollectionSongName(u) || ((custom.find(s => s.url === u) || {}).name) || null;
              const ui = cuboaiUiLang(hass);
              fromText = cuboaiNowSourceText(cuboaiNowSourceInfo(src, activeAttributes.media_content_id || activeAttributes.media_title, ui, nameOf), ui);
            }
          } catch (e) { fromText = ''; }
          nowPlayingFrom.textContent = fromText;
          nowPlayingFrom.style.display = fromText ? 'block' : 'none';
        }
        this._updateSeekControls(isLullabyPlaying ? null : speakerState);
        this._updateVolumeControl(true);
      } else {
        nowPlayingDiv.style.display = 'none';
        this._updateSeekControls(null);
        this._updateVolumeControl(false);
        
        // Reset playlist button if not playing anymore
        if (this._playlistActive && !this._isAdvancing) {
          this._playlistActive = false;
          this._currentPlaylist = [];
          this._queueIndex = -1;
          const playAllBtn = this.musicBar.querySelector('#playAllBtn');
          if (playAllBtn) {
            playAllBtn.textContent = cuboaiT('Play');
            playAllBtn.style.background = '#4caf50';
          }
        }
      }
    }

    const previousState = this._lastSpeakerState;
    this._lastSpeakerState = activeState;

    if (this._playlistActive && previousState === 'playing' && activeState !== 'playing' && !this._isAdvancing) {
      this._isAdvancing = true;
      setTimeout(() => {
        const checkSpeaker = this._hass.states[speakerEntityId];
        const checkLullaby = lullabyEntityId ? this._hass.states[lullabyEntityId] : null;
        const stillPlaying = (checkSpeaker && checkSpeaker.state === 'playing') || (checkLullaby && checkLullaby.state === 'playing');
        
        if (!stillPlaying) {
          this.playNextQueueSong(speakerEntityId, lullabyEntityId);
        }
        this._isAdvancing = false;
      }, 2000);
    }
  }

  // The song bar under Now Playing, like any player: time played, a bar to drag, time left,
  // and -15/+15 s. Shown only while the speaker streams a song whose length it knows. A 1 s tick
  // keeps it moving between state updates.
  _updateSeekControls(speakerState) {
    const box = this.musicBar && this.musicBar.querySelector('#nowSeek');
    const posEl = this.musicBar && this.musicBar.querySelector('#nowPos');
    if (!box || !posEl) return;
    const paint = () => {
      const st = this._hass && this._hass.states[this._speakerEntityId];
      const attrs = st && st.state === 'playing' ? st.attributes : null;
      const pos = attrs ? cuboaiSpeakerPosition(attrs, Date.now()) : null;
      if (pos == null) {
        box.style.display = 'none';
        if (this._seekTick) { clearInterval(this._seekTick); this._seekTick = null; }
        return false;
      }
      box.style.display = 'flex';
      if (this._seekDragging) return true;               // the user is holding the bar
      const dur = Number(attrs.media_duration);
      posEl.textContent = cuboaiFmtTime(pos);
      const leftEl = this.musicBar.querySelector('#nowLeft');
      if (leftEl) leftEl.textContent = '-' + cuboaiFmtTime(Math.max(0, dur - pos));
      const bar = this.musicBar.querySelector('#seekBar');
      if (bar) {
        bar.max = String(Math.max(1, Math.floor(dur)));
        bar.value = String(Math.floor(pos));
      }
      return true;
    };
    const shown = speakerState ? paint() : (box.style.display = 'none', false);
    if (shown && !this._seekTick) this._seekTick = setInterval(paint, 1000);
    if (!shown && this._seekTick) { clearInterval(this._seekTick); this._seekTick = null; }
  }

  // The volume row under Now Playing: shows the level of whichever entity is playing (the
  // camera's lullaby, or the streamed song) and says which one it is.
  _updateVolumeControl(show) {
    const box = this.musicBar && this.musicBar.querySelector('#nowVol');
    if (!box) return;
    const hs = this._hass && this._hass.states;
    const target = show && hs ? cuboaiVolumeTarget(this._speakerEntityId, hs[this._speakerEntityId], this._lullabyEntityId, hs[this._lullabyEntityId]) : null;
    if (!target) { box.style.display = 'none'; return; }
    box.style.display = 'flex';
    const lullaby = target.kind === 'lullaby';
    const kindEl = this.musicBar.querySelector('#nowVolKind');
    const label = lullaby ? cuboaiT('Lullaby') : cuboaiT('Song');
    if (kindEl && kindEl.textContent !== label) kindEl.textContent = label;
    box.title = lullaby ? cuboaiT('Lullaby volume (the camera\'s own level)') : cuboaiT('Song volume (streamed to the speaker)');
    if (this._volDragging) return;                       // the user is holding the slider
    if (target.percent == null) return;
    const bar = this.musicBar.querySelector('#volBar');
    const pctEl = this.musicBar.querySelector('#nowVolPct');
    const iconEl = this.musicBar.querySelector('#nowVolIcon');
    if (bar && bar.value !== String(target.percent)) bar.value = String(target.percent);
    if (pctEl) pctEl.textContent = `${target.percent}%`;
    const icon = target.percent === 0 ? 'mdi:volume-off' : target.percent < 35 ? 'mdi:volume-low' : target.percent < 70 ? 'mdi:volume-medium' : 'mdi:volume-high';
    if (iconEl && iconEl.icon !== icon) iconEl.icon = icon;
  }

  getCardSize() {
    return 3;
  }
}

defineCuboaiElement('cuboai-camera-card', CuboAICameraCard);

window.customCards = window.customCards || [];
if (!window.customCards.some(c => c.type === 'cuboai-camera-card')) {
  window.customCards.push({
    type: 'cuboai-camera-card',
    name: 'CuboAI Camera',
    get description() { return cuboaiT('Zero-config CuboAI Live View with Two-Way Audio'); },
    preview: true
  });
}



// ─────────────────────────────────────────────────────────────────────────────
// CuboAI timeline card — a swimlane chart, one row per thing being watched.
//
// Home Assistant's history-graph gives each entity its own strip and its own
// axis, which is unreadable for "what happened last night": you cannot see that
// the noise spike and the baby leaving the crib were the same moment. This puts
// every row on ONE shared axis with hour gridlines, the way the CuboAI app's
// own sleep chart does — except the app's is behind its paid tier, and this is
// drawn from readings Home Assistant already records for free.
//
// It lives in this file rather than its own because the integration registers
// exactly one dashboard resource. A second file would need new plumbing and
// would silently 404 on every install that has not had it added.
// ─────────────────────────────────────────────────────────────────────────────

// States used to be the English text a person reads ("in crib"); they are plain
// keys now ("in_crib"), so that Home Assistant can translate them. A row written
// for the old text still has to match, and so does what the recorder stored
// before the update -- a night is drawn from both on the day of the switch.
const CUBOAI_OLD_STATES = {
  'in crib': 'in_crib',
  'not in crib': 'not_in_crib',
  'out of crib (caregiver?)': 'out_of_crib',
  'flagged active': 'flagged_active',
  'not flagged': 'not_flagged',
  'sleep/privacy mode': 'sleep_privacy',
  'No subscription': 'no_subscription',
  'On': 'on', 'Off': 'off', 'Auto': 'auto',
  'High': 'high', 'Medium': 'medium', 'Low': 'low',
};

function cuboaiStateKey(state) {
  const s = String(state);
  if (/^strong \(.+\)$/.test(s)) return 'strong';
  return Object.prototype.hasOwnProperty.call(CUBOAI_OLD_STATES, s) ? CUBOAI_OLD_STATES[s] : s;
}

// Equal, or the old and the new form of one state. Two OLD forms are only ever
// compared as they are: a row for "strong (3)" must not pick up "strong (2)".
function cuboaiSameState(want, value) {
  const w = String(want);
  const v = String(value);
  return w === v || cuboaiStateKey(w) === v || w === cuboaiStateKey(v);
}

class CuboAITimelineCard extends HTMLElement {
  setConfig(config) {
    if (!config || !Array.isArray(config.rows) || !config.rows.length) {
      throw new Error(cuboaiT("cuboai-timeline-card: 'rows' is required"));
    }
    // A row that names no entity is unreadable for an events row -- there is
    // no history reply to come back empty, so it would draw a silent blank
    // lane forever. Only events rows are checked: history rows have shipped
    // without validation and a throw here would break existing dashboards.
    for (const row of config.rows) {
      if (this._eventsAttr(row) && !(row && row.entity)) {
        throw new Error(cuboaiT("cuboai-timeline-card: an 'events' row needs an 'entity'"));
      }
    }
    this._config = config;
    this._hours = Number(config.hours) || 14;
    this._rows = config.rows;
  }

  // Which attribute, if any, holds this row's point events.
  //
  //   events: alerts     the attribute name
  //   events: true       shorthand for the only list either alert sensor
  //                      publishes
  //
  // Anything else is a history row, unchanged.
  _eventsAttr(row) {
    const a = row && row.events;
    if (a === true) return "alerts";
    return typeof a === "string" && a ? a : null;
  }

  getCardSize() {
    return 2 + this._rows.length;
  }

  set hass(hass) {
    this._hass = hass;
    cuboaiSetLanguage(hass);
    // Hours of history is a websocket round trip against the recorder.
    // Refetching on every state tick would hammer it and make the card blink.
    const now = Date.now();
    if (this._fetchedAt && now - this._fetchedAt < 60000) {
      // Point events are already in memory -- they arrive as an attribute on a
      // state, not from the recorder -- but nothing on screen changes outside
      // _render, so throttling the FETCH must not also throttle the REPAINT or
      // an alert sits invisible for up to a minute after it fires. Repaint on
      // a cheap signature of the lists, not on every tick.
      const sig = this._eventSignature();
      if (sig !== this._eventSig) {
        this._eventSig = sig;
        this._repaint();
      }
      return;
    }
    this._fetchedAt = now;
    this._eventSig = this._eventSignature();
    this._load();
  }

  // Enough of the event lists to notice a new, removed or replaced alert
  // without walking them on every state tick.
  _eventSignature() {
    let sig = "";
    for (const row of this._rows || []) {
      if (!this._eventsAttr(row)) continue;
      const list = this._eventList(row);
      const newest = list.length ? list[0] : null;
      sig += `${row.entity}=${list.length}@${(newest && (newest.id || newest.ts || newest.time)) || ""};`;
    }
    return sig;
  }

  // Draw the last window again with the current states. No recorder traffic:
  // the history half of the picture is whatever the last fetch returned.
  _repaint() {
    const r = this._lastRender;
    if (!r) return;
    this._render(r.history, r.start, r.end, r.error, r.dataEnd);
  }

  disconnectedCallback() {
    this._fetchedAt = 0;
  }

  // The window this card covers.
  //
  // `hours` alone means "the last N hours ending now", which is why a Night
  // card and a Day card built that way showed almost the same stretch of time:
  // both ended at this moment and merely differed in length. A tab that says
  // 19:00-07:00 has to plot 19:00-07:00.
  //
  //   from/to  a clock window, e.g. 19:00 -> 07:00. `to` at or before `from`
  //            spans midnight. Always the most recently STARTED window, so
  //            Night keeps showing last night all through the following day.
  //   days     a multi-day span ending now, for the Summary.
  //   hours    the original behaviour, kept for anything already using it.
  _window() {
    const now = new Date();
    if (this._config.days) {
      const start = new Date(now.getTime() - Number(this._config.days) * 86400000);
      return { start, axisEnd: now, fetchEnd: now };
    }
    const { from, to } = this._config;
    if (from && to) {
      const parse = (v) => String(v).split(":").map(Number);
      const [fh, fm] = parse(from);
      const [th, tm] = parse(to);
      const start = new Date(now); start.setHours(fh, fm || 0, 0, 0);
      const end = new Date(now); end.setHours(th, tm || 0, 0, 0);
      if (end <= start) start.setDate(start.getDate() - 1);   // spans midnight
      if (start > now) {                                      // not begun today
        start.setDate(start.getDate() - 1);
        end.setDate(end.getDate() - 1);
      }
      // The axis keeps the window's full width even when it has not finished,
      // so an afternoon glance at Daytime shows how much of the day is left
      // rather than silently rescaling to a shorter chart.
      return { start, axisEnd: end, fetchEnd: end > now ? now : end };
    }
    const start = new Date(now.getTime() - this._hours * 3600 * 1000);
    return { start, axisEnd: now, fetchEnd: now };
  }

  async _load() {
    const { start, axisEnd, fetchEnd } = this._window();
    const end = fetchEnd;
    // Events rows are deliberately absent from this list. Their data is a
    // state ATTRIBUTE, which the recorder drops above 16 KiB and which
    // history_during_period is asked not to return anyway (no_attributes
    // below), so querying them would cost a round trip and return nothing.
    const ids = [...new Set(this._rows.filter((r) => !this._eventsAttr(r)).map((r) => r.entity))];
    if (!ids.length) {
      this._render({}, start, axisEnd, null, end);
      return;
    }
    try {
      const history = await this._hass.callWS({
        type: "history/history_during_period",
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        entity_ids: ids,
        minimal_response: true,
        no_attributes: true,
      });
      this._render(history, start, axisEnd, null, end);
    } catch (err) {
      this._render(null, start, axisEnd, (err && err.message) || cuboaiT('History unavailable'), end);
    }
  }

  // Turn one row's history into the spans where its test passes.
  //
  // Recorder points carry the moment a state BEGAN, so a span runs from a
  // matching point to the NEXT point of any kind. Running it to the next
  // *matching* point instead would swallow every gap between them and draw one
  // continuous block across a night the baby spent half out of the crib.
  _spans(row, points, start, end) {
    const spans = [];
    const at = (p) => (p.lu !== undefined ? p.lu * 1000 : Date.parse(p.last_changed));
    const value = (p) => (p.s !== undefined ? p.s : p.state);
    const matches = (v) => {
      if (v === undefined || v === null) return false;
      // A gap in the data is not a negative reading, and must not be drawn as
      // one — that is the difference between "not in the crib" and "no idea".
      if (v === "unavailable" || v === "unknown") return false;
      if (row.above !== undefined) return Number(v) >= Number(row.above);
      const want = Array.isArray(row.match) ? row.match : [row.match];
      return want.some((w) => cuboaiSameState(w, v));
    };

    let open = null;
    for (const p of points) {
      const raw = at(p);
      // Points outside the window are discarded, not clamped. Clamping one
      // that begins AFTER the end closed its span at the end instead -- a
      // negative width, which surfaced as a lane reporting -35% coverage.
      // Home Assistant bounds its own reply, but the card must not depend on
      // that to produce a sane number.
      if (raw >= end.getTime()) break;
      const t = Math.max(raw, start.getTime());
      if (matches(value(p))) {
        if (open === null) open = t;
      } else if (open !== null) {
        spans.push({ from: open, to: t });
        open = null;
      }
    }
    if (open !== null) spans.push({ from: open, to: end.getTime() });
    return spans.filter((sp) => sp.to > sp.from);
  }

  // ── Point events ────────────────────────────────────────────────────────
  //
  // Alerts are not states. They have a moment, not a duration, and they never
  // reach the recorder as history -- they arrive as a LIST on an attribute of
  // sensor.cuboai_..._last_alert_..., newest first. So they cannot go through
  // _spans (which filters out every zero-width interval at its last line) and
  // they cannot come from _load. They are read straight off hass.states and
  // drawn as ticks.

  // This row's raw list, defended against every way it can be missing.
  //
  // The attribute is normally present and list-valued, but before the first
  // refresh -- and after a refresh whose alert fetch threw, which resets the
  // list to empty rather than keeping the last one -- it is []. That is
  // "nothing to draw", never an error.
  _eventList(row) {
    const attr = this._eventsAttr(row);
    if (!attr) return [];
    const st = this._hass && this._hass.states && this._hass.states[row.entity];
    if (!st || st.state === "unavailable" || st.state === "unknown") return [];
    const list = st.attributes && st.attributes[attr];
    return Array.isArray(list) ? list : [];
  }

  // When one alert happened, in epoch milliseconds, or NaN if it cannot be
  // known.
  //
  // `ts` is unix SECONDS and is preferred because it needs no zone reasoning
  // at all. The string forms do: Date.parse("2024-01-01") is specified as UTC
  // midnight while Date.parse("2024-01-01T00:00") is LOCAL, so a bare date
  // silently lands hours off on a card that is local-time throughout. A
  // date-only string is therefore read as local midnight, matching the rest of
  // this card rather than the spec's split personality.
  _eventTime(a) {
    if (!a || typeof a !== "object") return NaN;
    if (a.ts !== undefined && a.ts !== null && a.ts !== "") {
      const n = Number(a.ts);
      // `ts` has no default upstream: the key exists holding null whenever the
      // API omits it. Plotted, that is a mark at the epoch or left: NaN%.
      if (!Number.isFinite(n) || n <= 0) return NaN;
      return n * 1000;
    }
    const s = a.time || a.created;
    if (typeof s !== "string" || !s) return NaN;
    const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + "T00:00:00" : s);
    return Number.isFinite(t) ? t : NaN;
  }

  // One row's list into the marks inside the window. Pure -- no DOM, no hass.
  //
  // `match_type` narrows the lane to one alert type (or a list of them) so a
  // Cry lane and a Cough lane can be separate rows over the same entity. With
  // none, every type that arrives is drawn: the types are free-form strings
  // from the API and nothing in the pipeline enumerates them, so a hardcoded
  // list would silently hide any type this camera has not shown yet.
  _events(row, list, start, end) {
    if (!Array.isArray(list)) return [];
    const raw = row.match_type;
    const want =
      raw === undefined || raw === null ? null : (Array.isArray(raw) ? raw : [raw]).map(String);
    const from = start.getTime();
    const to = end.getTime();
    const marks = [];
    const seen = new Set();
    for (const a of list) {
      const t = this._eventTime(a);
      if (!Number.isFinite(t)) continue;
      if (t < from || t >= to) continue;
      const type = String((a && a.type) || "unknown");
      if (want && !want.includes(type)) continue;
      // The same alert is re-published on every poll and both alert sensors
      // are built from one list, so a lane can be handed the same event twice.
      // Two marks at one moment stack invisibly and count double in the legend.
      const key = a && a.id !== undefined && a.id !== null ? "id:" + a.id : `${type}@${t}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // `image` is null whenever download_images is off, and the session
      // history sensor's `image_url` is null rather than "" for the same case
      // -- so this is a truthiness test, never a comparison against "".
      marks.push({ t, type, image: (a && (a.image || a.image_url)) || null, id: a && a.id });
    }
    // The list arrives newest first; the axis runs the other way.
    marks.sort((x, y) => x.t - y.t);
    return marks;
  }

  // CUBO_ALERT_TEMPERATURE -> Temperature. The prefix is the same on every
  // type and spends a third of a phone's line width saying nothing.
  _eventLabel(type) {
    const t = String(type || "unknown")
      .replace(/^CUBO_ALERT_/, "")
      .replace(/_/g, " ")
      .toLowerCase()
      .trim();
    if (!t) return cuboaiT('Alert');
    // The types are free-form: one without a translation shows its own English name.
    return cuboaiT(t.charAt(0).toUpperCase() + t.slice(1));
  }

  _shell() {
    if (this._card) return this._body;
    this._card = document.createElement("ha-card");
    const style = document.createElement("style");
    style.textContent = `
      .tl-wrap { padding: 4px 12px 14px; }
      .tl-row { display: flex; align-items: center; gap: 10px; height: 30px; }
      .tl-ico { flex: 0 0 26px; width: 26px; height: 26px; border-radius: 50%;
                display: flex; align-items: center; justify-content: center;
                --mdc-icon-size: 16px; color: #fff; }
      .tl-track { position: relative; flex: 1 1 auto; height: 22px;
                  border-radius: 4px; background: rgba(127,127,127,.10);
                  overflow: hidden; min-width: 0; }
      .tl-seg { position: absolute; top: 3px; bottom: 3px; border-radius: 3px;
                min-width: 2px; }
      /* A point event has no duration to scale, so its mark is a fixed width
         in PIXELS -- a percentage would be a hairline on a phone and a slab
         on a tablet. 9px stays tappable at any window length. */
      .tl-mark { position: absolute; top: 1px; bottom: 1px; width: 9px;
                 margin-left: -4px; border-radius: 3px; cursor: pointer;
                 box-shadow: 0 0 0 1px rgba(0,0,0,.35); }
      /* The track is overflow:hidden, so a thumbnail cannot live in it. The
         detail line is below the legend and full width -- phone-safe. */
      .tl-shot { display: block; margin-top: 6px; max-width: 100%;
                 width: 180px; border-radius: 6px; }
      /* Gridlines are drawn inside every track at the same offsets. That
         alignment down the column is the entire point of the card. */
      .tl-grid { position: absolute; top: 0; bottom: 0; width: 1px;
                 background: rgba(127,127,127,.25); }
      .tl-axis { display: flex; align-items: center; gap: 10px; margin-top: 2px; }
      .tl-axis .tl-ico { visibility: hidden; }
      .tl-ticks { position: relative; flex: 1 1 auto; height: 16px; min-width: 0; }
      .tl-tick { position: absolute; top: 0; font-size: 11px;
                 color: var(--secondary-text-color); transform: translateX(-50%);
                 white-space: nowrap; }
      .tl-note { font-size: 12px; color: var(--secondary-text-color);
                 padding: 6px 0 0 36px; }
      .tl-seg { cursor: pointer; }
      .tl-ico { cursor: pointer; }
      /* Tooltips need a mouse. On a phone the labels and the timespans were
         unreachable, so both are shown outright. */
      /* Which window this is. Two tabs drawing genuinely different periods
         still read as the same chart when nothing on either says what it
         covers -- especially when several lanes are empty in both. */
      .tl-when { font-size: 12px; color: var(--secondary-text-color);
                 padding: 0 0 6px 36px; }
      .tl-legend { display: flex; flex-wrap: wrap; gap: 4px 12px;
                   padding: 8px 0 0 36px; }
      .tl-pc { color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
      .tl-key { display: flex; align-items: center; gap: 5px; font-size: 12px;
                color: var(--secondary-text-color); }
      .tl-dot { width: 9px; height: 9px; border-radius: 2px; flex: 0 0 auto; }
      .tl-detail { min-height: 18px; padding: 8px 0 0 36px; font-size: 13px;
                   color: var(--primary-text-color); }
      .tl-detail.empty { color: var(--secondary-text-color); font-size: 12px; }
    `;
    this._body = document.createElement("div");
    this._body.className = "tl-wrap";
    this._card.appendChild(style);
    this._card.appendChild(this._body);
    this.appendChild(this._card);
    return this._body;
  }

  _render(history, start, end, error, dataEnd) {
    const body = this._shell();
    this._card.header = this._config.title || undefined;
    body.textContent = "";
    // Kept so a new alert can be repainted onto the same window without going
    // back to the recorder for history that has not changed.
    this._lastRender = { history, start, end, error, dataEnd };

    const anyEvents = this._rows.some((r) => this._eventsAttr(r));
    if (error) {
      const p = document.createElement("div");
      p.className = "tl-note";
      p.textContent = error;
      body.appendChild(p);
      // A recorder hiccup says nothing about the alert lanes -- they never
      // asked it anything -- so they still draw. With no events row the card
      // behaves exactly as it did: the error and nothing else.
      if (!anyEvents) return;
    }
    // Events rows read hass.states, not the recorder, so they are unaffected;
    // history rows have nothing and must say so rather than show a number.
    const historyFailed = Boolean(error);

    const span = end.getTime() - start.getTime();
    const pct = (t) => ((t - start.getTime()) / span) * 100;

    const stamp = (d) =>
      d.toLocaleString(cuboaiDateLocale(), { weekday: "short", hour: "2-digit", minute: "2-digit" });
    const when = document.createElement("div");
    when.className = "tl-when";
    when.textContent = `${stamp(start)} – ${stamp(end)} · ${cuboaiT('{h}h', { h: Math.round(span / 3600e3) })}`;
    body.appendChild(when);

    // Marks, at whatever spacing keeps them from colliding. A week at six
    // hours is twenty-eight labels in the width of a phone, all overlapping,
    // so past two days it switches to one per day and labels the weekday.
    const daily = span > 48 * 3600e3;
    const step = daily ? 24 : span > 20 * 3600e3 ? 6 : span > 10 * 3600e3 ? 3 : 1;
    const marks = [];
    const first = new Date(start);
    first.setMinutes(0, 0, 0);
    for (let t = first.getTime(); t <= end.getTime(); t += 3600e3) {
      if (t < start.getTime()) continue;
      if (new Date(t).getHours() % step) continue;
      marks.push(t);
    }

    let drew = 0;
    const covered = new Map();
    const counted = new Map();
    for (const row of this._rows) {
      let rowCover = 0;
      const line = document.createElement("div");
      line.className = "tl-row";

      const ico = document.createElement("div");
      ico.className = "tl-ico";
      ico.style.background = row.color || "#5e5ce6";
      const icon = document.createElement("ha-icon");
      icon.setAttribute("icon", row.icon || "mdi:circle-small");
      ico.appendChild(icon);
      ico.title = row.label || row.entity;
      ico.addEventListener("click", () => {
        this.dispatchEvent(new CustomEvent("hass-more-info", {
          detail: { entityId: row.entity }, bubbles: true, composed: true,
        }));
      });
      line.appendChild(ico);

      const track = document.createElement("div");
      track.className = "tl-track";
      for (const t of marks) {
        const g = document.createElement("div");
        g.className = "tl-grid";
        g.style.left = pct(t) + "%";
        track.appendChild(g);
      }

      if (this._eventsAttr(row)) {
        const marks = this._events(row, this._eventList(row), start, end);
        for (const m of marks) {
          const mk = document.createElement("div");
          mk.className = "tl-mark";
          mk.style.left = pct(m.t) + "%";
          mk.style.background = row.color || "#ff453a";
          const at = new Date(m.t).toLocaleTimeString(cuboaiDateLocale(), { hour: "2-digit", minute: "2-digit" });
          const text =
            `${row.label || row.entity} · ${this._eventLabel(m.type)} · ${at}` +
            (m.image ? ` · ${cuboaiT('photo')}` : "");
          mk.title = text;
          mk.addEventListener("click", (ev) => {
            ev.stopPropagation();
            this._detail.textContent = text;
            this._detail.classList.remove("empty");
            if (m.image) {
              const img = document.createElement("img");
              img.className = "tl-shot";
              img.src = m.image;
              img.alt = "";
              // Photos are pruned to max_saved_photos while alerts_count can
              // be larger, so an older alert holds the path of a jpg that has
              // been deleted -- and /local 404s outright on an install with no
              // www folder. Either way, no broken-image icon.
              img.addEventListener("error", () => img.remove());
              this._detail.appendChild(img);
            }
          });
          track.appendChild(mk);
          drew++;
        }
        counted.set(row, marks.length);
        line.appendChild(track);
        body.appendChild(line);
        continue;
      }

      const points = (history && history[row.entity]) || [];
      for (const s of this._spans(row, points, start, dataEnd || end)) {
        const seg = document.createElement("div");
        seg.className = "tl-seg";
        seg.style.left = pct(s.from) + "%";
        // A one-minute event across fourteen hours is 0.1% wide and invisible,
        // so every span gets a floor it can actually be seen and tapped at.
        seg.style.width = Math.max(pct(s.to) - pct(s.from), 0.6) + "%";
        seg.style.background = row.color || "#5e5ce6";
        const fmt = (d) => d.toLocaleTimeString(cuboaiDateLocale(), { hour: "2-digit", minute: "2-digit" });
        const mins = Math.round((s.to - s.from) / 60000);
        const dur = mins >= 60
          ? cuboaiT('{h}h {m}m', { h: Math.floor(mins / 60), m: mins % 60 })
          : cuboaiT('{m}m', { m: mins });
        const text = `${row.label || row.entity} · ${fmt(new Date(s.from))}–${fmt(new Date(s.to))} · ${dur}`;
        seg.title = text;
        seg.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this._detail.textContent = text;
          this._detail.classList.remove("empty");
        });
        track.appendChild(seg);
        rowCover += s.to - s.from;
        drew++;
      }
      covered.set(row, rowCover);
      line.appendChild(track);
      body.appendChild(line);
    }

    const axis = document.createElement("div");
    axis.className = "tl-axis";
    const spacer = document.createElement("div");
    spacer.className = "tl-ico";
    axis.appendChild(spacer);
    const ticks = document.createElement("div");
    ticks.className = "tl-ticks";
    for (const t of marks) {
      const lab = document.createElement("div");
      lab.className = "tl-tick";
      lab.style.left = pct(t) + "%";
      lab.textContent = daily
        ? new Date(t).toLocaleDateString(cuboaiDateLocale(), { weekday: "short" })
        : String(new Date(t).getHours()).padStart(2, "0");
      ticks.appendChild(lab);
    }
    axis.appendChild(ticks);
    body.appendChild(axis);

    const dataSpan = (dataEnd ? dataEnd.getTime() : end.getTime()) - start.getTime();
    const legend = document.createElement("div");
    legend.className = "tl-legend";
    for (const row of this._rows) {
      const key = document.createElement("div");
      key.className = "tl-key";
      const dot = document.createElement("span");
      dot.className = "tl-dot";
      dot.style.background = row.color || "#5e5ce6";
      key.appendChild(dot);
      const t = document.createElement("span");
      t.textContent = row.label || row.entity;
      key.appendChild(t);
      // The share of the window each lane covers. This is what actually
      // distinguishes one period from another at a glance -- noise at 52%
      // versus 84% is the difference between two nights, and a wall of
      // identical-looking stipple hides it completely.
      const pc = document.createElement("span");
      pc.className = "tl-pc";
      if (this._eventsAttr(row)) {
        // A share of the window is meaningless for events that have no
        // duration -- it is 0% however many fired. The count says "recent"
        // because it is not the night's total: the integration keeps only its
        // last `alerts_count` alerts (5 by default) from the last `hours_back`
        // hours (12), so the start of a 14-hour window cannot be covered.
        const n = counted.get(row) || 0;
        // An entity id that does not exist returns [] exactly like a quiet
        // night does. Silence about a typo is the worst of both.
        if (this._hass && this._hass.states && !this._hass.states[row.entity]) {
          pc.textContent = cuboaiT('sensor not found');
          pc.title = cuboaiT('No entity named {entity}', { entity: row.entity });
        } else {
          pc.textContent = n === 1 ? cuboaiT('1 recent alert') : cuboaiT('{n} recent alerts', { n });
        }
        pc.title = cuboaiT('Only the most recent alerts the integration keeps are available.');
      } else if (historyFailed) {
        // The recorder did not answer, so this lane has no data -- and 0% is a
        // claim about the night, not an admission of not knowing. `_spans`
        // already refuses that conflation for `unavailable` readings; the
        // legend must not undo it one line later.
        pc.textContent = "—";
        pc.title = cuboaiT('No history returned for this window.');
      } else {
        pc.textContent = `${Math.round((100 * (covered.get(row) || 0)) / (dataSpan || span))}%`;
      }
      key.appendChild(pc);
      legend.appendChild(key);
    }
    body.appendChild(legend);

    this._detail = document.createElement("div");
    this._detail.className = "tl-detail empty";
    this._detail.textContent = anyEvents
      ? cuboaiT('Tap a bar or a marker for detail, or an icon for the sensor.')
      : cuboaiT('Tap a bar for its times, or an icon for the sensor.');
    body.appendChild(this._detail);

    // An empty chart and a broken one look identical otherwise.
    if (!drew) {
      const p = document.createElement("div");
      p.className = "tl-note";
      p.textContent = cuboaiT('Nothing recorded in this window.');
      body.appendChild(p);
    }
  }
}

defineCuboaiElement('cuboai-timeline-card', CuboAITimelineCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "cuboai-timeline-card")) {
  window.customCards.push({
    type: "cuboai-timeline-card",
    name: "CuboAI Timeline",
    get description() { return cuboaiT('One row per sensor, all on a single shared time axis.'); },
  });
}
