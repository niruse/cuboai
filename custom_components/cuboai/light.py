import logging

from homeassistant.components.light import ATTR_BRIGHTNESS, ColorMode, LightEntity
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .entity import CuboTranslatedEntity

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass, entry, async_add_entities):
    coordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]

    cameras = entry.data.get("cameras", [])
    if not cameras and "device_id" in entry.data:
        cameras = [{"device_id": entry.data["device_id"], "baby_name": entry.data["baby_name"]}]

    lights = []
    for camera in cameras:
        if "uid" in camera:  # Only add local features if credentials exist
            lights.append(CuboNightLight(coordinator, camera, entry.options))

    if lights:
        async_add_entities(lights)


def _set_night_light(uid, account, password, camera_ip, on: bool, brightness: int = None):
    """Synchronous function to set night light.

    Returns (switched, brightness_set): whether the camera took the on/off
    command and the brightness command, so the entity can show the new state
    straight away instead of waiting for the next refresh (#147).
    """
    switched = brightness_set = False
    try:
        from .tutk.cuboai_messages import CuboAIClient
        from .tutk.cuboai_session import get_session

        with get_session(
            uid,
            account,
            password,
            camera_ip=camera_ip if camera_ip else None,
            defer_stream_start=False,
            defer_video_start_late=False,
            auto_discover_lib=False,
        ) as sess:
            client = CuboAIClient(sess)
            # On/off first, brightness second and on its own: some cameras
            # (a Cubo Plus on firmware 2.0.2282, #145) never answer the
            # brightness command, and its failure used to stop the light
            # from being switched at all.
            if on is not None:
                client.set_night_light(on)
                switched = True
            if brightness is not None:
                try:
                    client.set_brightness(brightness)
                    brightness_set = True
                except Exception as e:  # noqa: BLE001 -- the light is already switched
                    _LOGGER.warning("Night light brightness not set (the camera did not answer): %s", e)
    except Exception as e:
        _LOGGER.error(f"Failed to set night light: {e}")
    return switched, brightness_set


class CuboNightLight(CuboTranslatedEntity, CoordinatorEntity, LightEntity):
    def __init__(self, coordinator, camera, options):
        super().__init__(coordinator)
        self._device_id = camera["device_id"]
        self._baby_name = camera["baby_name"]
        self._uid = camera["uid"]
        self._account = camera["account"]
        self._password = camera["password"]
        self._camera_ip = options.get(f"camera_ip_{self._device_id}", "") or camera.get("camera_ip")

        self._attr_translation_key = "night_light"
        self._object_id_name = f"{self._baby_name} Night Light"
        self._attr_unique_id = f"cuboai_night_light_{self._device_id}"
        self._attr_icon = "mdi:lightbulb-night"
        self._attr_supported_color_modes = {ColorMode.BRIGHTNESS}
        self._attr_color_mode = ColorMode.BRIGHTNESS

    @property
    def is_on(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("night_light_on", False)

    @property
    def brightness(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        bright_pct = cam.get("local", {}).get("brightness")
        if bright_pct is not None:
            return int(bright_pct * 255.0 / 100.0)
        return None

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }

    def _show(self, on, brightness_pct=None):
        """Show what the camera just accepted, without waiting for the next
        refresh: that refresh is debounced and then has to read the camera,
        which took 12-22 s on a Cubo Plus (#147). The refresh still runs and
        has the final word."""
        cam = self.coordinator.data.setdefault("cameras", {}).setdefault(self._device_id, {})
        local = cam.setdefault("local", {})
        local["night_light_on"] = on
        if brightness_pct is not None:
            local["brightness"] = brightness_pct
        self.async_write_ha_state()

    async def async_turn_on(self, **kwargs):
        brightness_ha = kwargs.get(ATTR_BRIGHTNESS)
        brightness_pct = int(brightness_ha / 255.0 * 100) if brightness_ha is not None else None
        switched, brightness_set = await self.hass.async_add_executor_job(
            _set_night_light, self._uid, self._account, self._password, self._camera_ip, True, brightness_pct
        )
        if switched:
            self._show(True, brightness_pct if brightness_set else None)
        await self.coordinator.async_request_refresh()

    async def async_turn_off(self, **kwargs):
        switched, _ = await self.hass.async_add_executor_job(
            _set_night_light, self._uid, self._account, self._password, self._camera_ip, False, None
        )
        if switched:
            self._show(False)
        await self.coordinator.async_request_refresh()
