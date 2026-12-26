import json
import logging
import os
import shutil
import threading

from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)


def _default_data() -> dict:
    return {"custom_songs": [], "playlists": [], "settings": {}}


class CuboMediaLibrary:
    def __init__(self, hass: HomeAssistant):
        self.hass = hass
        self._path = hass.config.path(".storage", "cuboai_media.json")
        self._data = _default_data()
        # Saves run in executor threads and share one temporary file.
        self._save_lock = threading.Lock()

    def _load(self):
        if not os.path.exists(self._path):
            return
        try:
            with open(self._path, encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                raise ValueError(f"expected a JSON object, found {type(data).__name__}")
        except ValueError as e:
            # Cut-off or wrong-shaped file: start from the empty library, but keep
            # what is on disk, because the next save replaces the file.
            _LOGGER.error("Failed to load CuboAI media library: %s", e)
            self._keep_unreadable_file()
            return
        except Exception as e:
            _LOGGER.error("Failed to load CuboAI media library: %s", e)
            return
        for key, default in _default_data().items():
            data.setdefault(key, default)
        self._data = data

    def _keep_unreadable_file(self):
        backup = self._path + ".corrupt"
        try:
            shutil.copy2(self._path, backup)
            _LOGGER.warning("The unreadable CuboAI media library was kept as %s", backup)
        except OSError as e:
            _LOGGER.error("Could not keep a copy of the unreadable CuboAI media library: %s", e)

    def _save(self):
        # Write a temporary file and move it over the real one, so a crash, a power
        # loss or a full disk during the write leaves the previous library in place.
        tmp = self._path + ".tmp"
        with self._save_lock:
            try:
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(self._data, f, indent=2)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, self._path)
            except Exception as e:
                _LOGGER.error("Failed to save CuboAI media library: %s", e)
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    def update_custom_songs(self, songs):
        old = self._data.get("custom_songs", []) or []
        _LOGGER.info(f"Updating custom songs. Old: {len(old)} New: {len(songs)}")
        # Safety guard: never let a stale client wipe the whole library.
        # Deleting the last song (1 -> 0) is allowed; replacing many songs
        # with an empty list is almost certainly a stale browser/cache bug
        # (this is how the library was wiped on 2026-07-10).
        if not songs and len(old) > 1:
            _LOGGER.warning(
                "Refusing to replace %d custom songs with an empty list (possible stale client state). Ignoring save.",
                len(old),
            )
            return
        self._data["custom_songs"] = songs
        self._save()
        self.hass.loop.call_soon_threadsafe(self._update_sensor)

    def update_playlists(self, playlists):
        old = self._data.get("playlists", []) or []
        if not playlists and len(old) > 1:
            _LOGGER.warning(
                "Refusing to replace %d playlists with an empty list (possible stale client state). Ignoring save.",
                len(old),
            )
            return
        self._data["playlists"] = playlists
        self._save()
        self.hass.loop.call_soon_threadsafe(self._update_sensor)

    def update_settings(self, settings):
        """Per-camera card settings (shuffle/repeat, ...) shared across devices."""
        self._data["settings"] = settings
        self._save()
        self.hass.loop.call_soon_threadsafe(self._update_sensor)

    def get_data(self):
        return self._data

    def _update_sensor(self):
        import time

        from homeassistant.helpers.dispatcher import async_dispatcher_send

        self.hass.data["cuboai_media_library_update_time"] = time.time()
        async_dispatcher_send(self.hass, "cuboai_media_library_updated")

    def init_sensor(self):
        self._update_sensor()


async def async_setup_services(hass: HomeAssistant):
    if "cuboai_media_library_instance" in hass.data:
        return

    library = CuboMediaLibrary(hass)

    # Run the blocking I/O _load in an executor and wait for it so the
    # library is populated before the sensor first reads it.
    await hass.async_add_executor_job(library._load)

    hass.data["cuboai_media_library_instance"] = library
    library.init_sensor()

    async def handle_save_custom_songs(call):
        songs = call.data.get("songs", [])
        await hass.async_add_executor_job(library.update_custom_songs, songs)

    async def handle_save_playlists(call):
        playlists = call.data.get("playlists", [])
        await hass.async_add_executor_job(library.update_playlists, playlists)

    async def handle_save_settings(call):
        settings = call.data.get("settings", {})
        await hass.async_add_executor_job(library.update_settings, settings)

    hass.services.async_register("cuboai", "save_custom_songs", handle_save_custom_songs)
    hass.services.async_register("cuboai", "save_playlists", handle_save_playlists)
    hass.services.async_register("cuboai", "save_settings", handle_save_settings)
