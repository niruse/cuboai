import logging

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import EntityCategory
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import (
    DOMAIN,
    OPT_PROTECT_USERNAME,
    PROTECT_USERNAME_DEFAULT,
    effective_ports,
    live_stream_name,
    nvr_stream_name,
)
from .entity import CuboTranslatedEntity

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass, entry, async_add_entities):
    coordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]

    cameras = entry.data.get("cameras", [])
    if not cameras and "device_id" in entry.data:
        cameras = [{"device_id": entry.data["device_id"], "baby_name": entry.data["baby_name"]}]

    sensors = []
    for camera in cameras:
        device_id = camera["device_id"]
        baby_name = camera["baby_name"]

        sensors.extend(
            [
                CuboBabyInfoSensor(coordinator, device_id, baby_name),
                CuboLastAlertSensor(coordinator, device_id, baby_name),
                CuboSessionHistorySensor(coordinator, device_id, baby_name),
                CuboCameraStateSensor(coordinator, device_id, baby_name),
                CuboWebRTCStreamSensor(coordinator, device_id, baby_name),
            ]
        )
        if "uid" in camera:
            sensors.extend(
                [
                    CuboTemperatureSensor(coordinator, device_id, baby_name),
                    CuboHumiditySensor(coordinator, device_id, baby_name),
                    CuboAIFirmwareSensor(coordinator, device_id, baby_name),
                    CuboCryDetectSensor(coordinator, device_id, baby_name),
                    CuboCoughDetectSensor(coordinator, device_id, baby_name),
                    CuboSleepSafetySensor(coordinator, device_id, baby_name),
                    CuboWifiSensor(coordinator, device_id, baby_name),
                    CuboWifiSSIDSensor(coordinator, device_id, baby_name),
                    CuboStandTypeSensor(coordinator, device_id, baby_name),
                    CuboMatBPMSensor(coordinator, device_id, baby_name),
                    CuboMatStateSensor(coordinator, device_id, baby_name),
                    CuboMatBatterySensor(coordinator, device_id, baby_name),
                    CuboThermometerSensor(coordinator, device_id, baby_name),
                    CuboThermometerBatterySensor(coordinator, device_id, baby_name),
                    CuboConnectionModeSensor(coordinator, device_id, baby_name),
                    CuboConnectedUsersSensor(coordinator, device_id, baby_name),
                    CuboIPAddressSensor(coordinator, device_id, baby_name),
                    CuboMACAddressSensor(coordinator, device_id, baby_name),
                    CuboWiFiRSSISensor(coordinator, device_id, baby_name),
                    CuboWiFiNoiseSensor(coordinator, device_id, baby_name),
                    CuboWiFiChannelSensor(coordinator, device_id, baby_name),
                    CuboTempAlertHighSensor(coordinator, device_id, baby_name),
                    CuboTempAlertLowSensor(coordinator, device_id, baby_name),
                    CuboHumiAlertHighSensor(coordinator, device_id, baby_name),
                    CuboHumiAlertLowSensor(coordinator, device_id, baby_name),
                    CuboFeverAlertHighSensor(coordinator, device_id, baby_name),
                    CuboFeverAlertLowSensor(coordinator, device_id, baby_name),
                    CuboCrySensitivitySensor(coordinator, device_id, baby_name),
                ]
            )

        sensors.append(CuboLastUpdateSensor(coordinator, device_id, baby_name))

        # The camera's own DVR history. Opt-in, because pulling it costs a
        # slower poll (see coordinator.history_sensors_enabled).
        if coordinator.history_sensors_enabled:
            sensors.extend(
                CuboHistorySensor(coordinator, device_id, baby_name, field, label, unit, labelled)
                for field, label, unit, labelled in HISTORY_SENSORS
            )

    sensors.append(CuboSubscriptionSensor(coordinator, entry.entry_id))

    # Ensure global media library sensor is only created once even with multiple cameras
    if "cuboai_media_library_added" not in hass.data:
        hass.data["cuboai_media_library_added"] = True
        sensors.append(CuboMediaLibrarySensor(hass))

    # We do not need update_before_add=True because Coordinator already fetched data during async_setup_entry
    async_add_entities(sensors)


class CuboBabyInfoSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "baby_info"
        self._object_id_name = f"CuboAI Baby Info {baby_name}"
        self._attr_unique_id = f"cuboai_baby_info_{device_id}"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        profile = cam.get("profile", {})
        return profile.get("baby", self._baby_name)

    @property
    def extra_state_attributes(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        profile = cam.get("profile", {})
        return {
            "baby": profile.get("baby"),
            "birth": profile.get("birth"),
            "gender": profile.get("gender"),
            "device_id": profile.get("device_id"),
        }

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboMediaLibrarySensor(CuboTranslatedEntity, SensorEntity):
    def __init__(self, hass):
        self.hass = hass
        # No name of its own: it is the device's main entity and carries its name.
        self._attr_name = None
        self._attr_translation_key = "media_library"
        self._attr_unique_id = "cuboai_media_library_global"
        self._attr_icon = "mdi:music-box-multiple"
        self._attr_native_value = "active"

    @property
    def device_info(self):
        # Same virtual device as the Cache YouTube Songs switch so the global
        # (non-camera) entities are discoverable in the UI.
        return {
            "identifiers": {(DOMAIN, "cuboai_media_library")},
            "name": "CuboAI Media Library",
            "manufacturer": "CuboAI",
            "model": "Media Library",
        }

    async def async_added_to_hass(self):
        """Run when entity about to be added to hass."""
        self.hass.data["cuboai_media_library_entity_id"] = self.entity_id
        from homeassistant.helpers.dispatcher import async_dispatcher_connect

        self.async_on_remove(
            async_dispatcher_connect(self.hass, "cuboai_media_library_updated", self.async_write_ha_state)
        )

    @property
    def extra_state_attributes(self):
        if "cuboai_media_library_instance" in self.hass.data:
            library = self.hass.data["cuboai_media_library_instance"]
            data = library.get_data()
            return {
                "custom_songs": data.get("custom_songs", []),
                "playlists": data.get("playlists", []),
                "settings": data.get("settings", {}),
                "last_update": self.hass.data.get("cuboai_media_library_update_time", 0),
            }
        return {"custom_songs": [], "playlists": [], "settings": {}}


class CuboLastAlertSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "last_alert"
        self._object_id_name = f"CuboAI Last Alert {baby_name}"
        self._attr_unique_id = f"cuboai_last_alert_{device_id}"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("latest_alert", "No alerts")

    @property
    def extra_state_attributes(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        alerts = cam.get("alerts", [])
        return {"alerts": alerts}

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboSessionHistorySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "session_history"
        self._object_id_name = f"CuboAI Session History {baby_name}"
        self._attr_unique_id = f"cuboai_session_history_{device_id}"
        self._attr_icon = "mdi:history"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        alerts = cam.get("alerts", [])
        return len(alerts) if alerts is not None else 0

    @property
    def extra_state_attributes(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        alerts = cam.get("alerts", [])
        history = []
        if alerts:
            for a in alerts:
                history.append(
                    {"type": a.get("type", "unknown"), "time": a.get("created", ""), "image_url": a.get("image", "")}
                )
        return {"alerts": history}

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboCameraStateSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "camera_state"
        self._object_id_name = f"CuboAI Camera State {baby_name}"
        self._attr_unique_id = f"cuboai_camera_state_{device_id}"
        self._attr_device_class = SensorDeviceClass.ENUM
        self._attr_options = ["online", "offline", "unknown"]

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        raw = str(cam.get("camera_state", {}).get("state", "unknown")).lower()
        if raw in ("disconnect", "disconnected", "offline"):
            return "offline"
        return raw if raw == "online" else "unknown"

    @property
    def extra_state_attributes(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        state = cam.get("camera_state", {})
        return {"timestamp": state.get("ts"), "current_state": state.get("state")}

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboSubscriptionSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, entry_id):
        super().__init__(coordinator)
        self._entry_id = entry_id
        self._attr_translation_key = "subscription"
        self._object_id_name = "CuboAI Subscription"
        self._attr_unique_id = f"cuboai_subscription_{entry_id}"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        sub = self.coordinator.data.get("subscription")
        if sub:
            return sub.get("status", "unknown")
        return "no_subscription"

    @property
    def extra_state_attributes(self):
        sub = self.coordinator.data.get("subscription")
        if not sub:
            return {}
        return {
            "status": sub.get("status"),
            "kind": sub.get("kind"),
            "service_id": sub.get("service_id"),
            "device_id": sub.get("device_id"),
            "platform": sub.get("platform"),
            "service_start_date": sub.get("service_start_date"),
            "service_end_date": sub.get("service_end_date"),
            "auto_renewal": sub.get("auto_renewal"),
            "order_id": sub.get("order_id"),
        }


class CuboLastUpdateSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "last_update"
        self._object_id_name = f"CuboAI Last Update {baby_name}"
        self._attr_unique_id = f"cuboai_last_update_{device_id}"
        self._attr_device_class = SensorDeviceClass.TIMESTAMP
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        import datetime

        val = self.coordinator.data.get("last_updated")
        if val:
            return datetime.datetime.fromisoformat(val)
        return None

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboTemperatureSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "temperature"
        self._object_id_name = f"CuboAI Temperature {baby_name}"
        self._attr_unique_id = f"cuboai_temperature_{device_id}"
        self._attr_device_class = SensorDeviceClass.TEMPERATURE
        self._attr_native_unit_of_measurement = "°C"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("temperature")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboHumiditySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "humidity"
        self._object_id_name = f"CuboAI Humidity {baby_name}"
        self._attr_unique_id = f"cuboai_humidity_{device_id}"
        self._attr_device_class = SensorDeviceClass.HUMIDITY
        self._attr_native_unit_of_measurement = "%"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("humidity")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboAIFirmwareSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "firmware"
        self._object_id_name = f"CuboAI Firmware {baby_name}"
        self._attr_unique_id = f"cuboai_firmware_{device_id}"
        self._attr_icon = "mdi:information-outline"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("firmware_version")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


def _on_off(val):
    """The state of an on/off setting; None (unknown) when the camera did not say."""
    if val is None:
        return None
    return "on" if val else "off"


class CuboCryDetectSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "cry_detection_status"
        self._object_id_name = f"CuboAI Cry Detection Status {baby_name}"
        self._attr_unique_id = f"cuboai_cry_detect_{device_id}"
        self._attr_icon = "mdi:baby-face-outline"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        val = cam.get("local", {}).get("cry_detect")
        return _on_off(val)

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboCoughDetectSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "cough_detection_status"
        self._object_id_name = f"CuboAI Cough Detection Status {baby_name}"
        self._attr_unique_id = f"cuboai_cough_detect_{device_id}"
        self._attr_icon = "mdi:account-voice"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        val = cam.get("local", {}).get("cough_detect")
        return _on_off(val)

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboSleepSafetySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "sleep_safety_status"
        self._object_id_name = f"CuboAI Sleep Safety Status {baby_name}"
        self._attr_unique_id = f"cuboai_sleep_safety_{device_id}"
        self._attr_icon = "mdi:shield-check"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        val = cam.get("local", {}).get("sleep_safety")
        return _on_off(val)

    @property
    def extra_state_attributes(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        local = cam.get("local", {})
        return {
            "mode": local.get("sleep_safety_mode"),
            "mode_description": local.get("sleep_safety_mode_desc"),
        }

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboWebRTCStreamSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "webrtc_stream"
        self._object_id_name = f"CuboAI WebRTC Stream {baby_name}"
        self._attr_unique_id = f"cuboai_webrtc_stream_{device_id}"
        self._attr_icon = "mdi:cctv"

    def _entry_options(self):
        """The config entry's options, however this coordinator exposes them."""
        entry = getattr(self.coordinator, "config_entry", None) or getattr(self.coordinator, "_entry", None)
        return getattr(entry, "options", {}) or {}

    @property
    def native_value(self):
        # The one live-view stream name per camera (#85). There used to be a
        # plain "cuboai_<id>" alongside it; declaring two names opened two
        # concurrent TUTK sessions and broke HomeKit on Cubo 3 (SW05).
        # With the H.264 toggle on this resolves to the transcode stream —
        # advertising the combined one there sends NVRs (and anyone reading
        # this sensor to debug HomeKit) to the HEVC they cannot decode.
        return live_stream_name(self._device_id, self._entry_options())

    @property
    def extra_state_attributes(self):
        # Prefer the ports go2rtc actually bound (self-healed on conflicts),
        # scoped to THIS entry so a second account's go2rtc is never advertised.
        entry = self.coordinator.config_entry
        configured = entry.options.get("rtsp_port", entry.data.get("rtsp_port", 8555))
        rtsp_port, api_port = effective_ports(self.hass, entry.entry_id, rtsp_default=configured)
        opts = entry.options
        nvr_enabled = bool(opts.get("nvr_enabled"))
        has_pw = bool(opts.get("nvr_password"))

        # Auth is only applied when a password is set; empty password = open
        auth = ""
        if has_pw:
            from urllib.parse import quote

            auth = f"{quote(opts.get('nvr_username') or 'cuboai', safe='')}:{quote(opts['nvr_password'], safe='')}@"

        stream = live_stream_name(self._device_id, self._entry_options())
        attrs = {
            "go2rtc_server": f"http://127.0.0.1:{api_port}",
            "rtsp_url": f"rtsp://{auth}127.0.0.1:{rtsp_port}/{stream}",
            "web_player_url": f"http://127.0.0.1:{api_port}/stream.html?src={stream}",
            "stream_id": stream,
        }

        if nvr_enabled:
            # Ready-to-paste URL for an NVR (HiLook/Hikvision, Synology, ...):
            # reachable from the LAN via the HA host's address. The ?video
            # suffix serves video only (Hikvision often rejects the AAC audio).
            host = None
            try:
                from urllib.parse import urlparse

                from homeassistant.helpers.network import get_url

                host = urlparse(get_url(self.hass, allow_external=False, allow_ip=True)).hostname
            except Exception:
                pass
            # The NVR records the stamped stream when the RTSP-timestamp option
            # is on for this camera (time burned into the image); otherwise the
            # normal live stream. Only the NVR URLs use this — rtsp_url /
            # web_player_url / stream_id above stay on the passthrough live
            # stream so the card and HomeKit are unaffected.
            nvr_stream = nvr_stream_name(self._device_id, self._entry_options())
            base = f"rtsp://{auth}{host or '<HA-IP>'}:{rtsp_port}/{nvr_stream}"
            attrs["nvr_rtsp_url"] = base
            attrs["nvr_rtsp_url_video_only"] = base + "?video"
            attrs["nvr_auth"] = "basic" if has_pw else "none (open stream)"

        # UniFi Protect: the address to type into Protect's Advanced Adoption,
        # on each camera that is exposed (each has its own port).
        group = (self.hass.data.get(DOMAIN, {}).get(entry.entry_id) or {}).get("onvif")
        onvif = group.for_camera(self._device_id) if group is not None else None
        if onvif is not None:
            stats = onvif.stats()
            attrs["unifi_protect_address"] = stats["address"] if stats["running"] else None
            attrs["unifi_protect_username"] = opts.get(OPT_PROTECT_USERNAME) or PROTECT_USERNAME_DEFAULT
            attrs["unifi_protect_status"] = "ready" if stats["running"] else (stats["start_error"] or "not running")
        return attrs

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboWifiSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "wifi_quality"
        self._object_id_name = f"CuboAI WiFi Quality {baby_name}"
        self._attr_unique_id = f"cuboai_wifi_{device_id}"
        self._attr_icon = "mdi:wifi"
        self._attr_native_unit_of_measurement = "%"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("wifi_quality")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboWifiSSIDSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "wifi_ssid"
        self._object_id_name = f"CuboAI WiFi SSID {baby_name}"
        self._attr_unique_id = f"cuboai_ssid_{device_id}"
        self._attr_icon = "mdi:wifi-cog"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("ssid")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboConnectionModeSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "connection_mode"
        self._object_id_name = f"CuboAI Connection Mode {baby_name}"
        self._attr_unique_id = f"cuboai_conn_mode_{device_id}"
        self._attr_icon = "mdi:network"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("connection_mode")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboConnectedUsersSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "connected_users"
        self._object_id_name = f"CuboAI Connected Users {baby_name}"
        self._attr_unique_id = f"cuboai_users_{device_id}"
        self._attr_icon = "mdi:account-group"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("connected_users")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


def _mat_connected(state) -> bool:
    """Whether the camera reports a breathing mat.

    The bundled cuboai-tutk library (tutk/cuboai_messages.py, parse_mat_info)
    reports the state as a word: "none", "looking" or "ready". The check used
    to compare against the number 0, which a word never equals, so the BPM and
    battery sensors stayed available with no mat and read `unknown`. The 0 is
    still accepted in case a raw state ever arrives.
    """
    return state is not None and state != 0 and state != "none"


class CuboMatBPMSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return _mat_connected(cam.get("local", {}).get("mat_state"))

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "mat_bpm"
        self._object_id_name = f"CuboAI Mat BPM {baby_name}"
        self._attr_unique_id = f"cuboai_mat_bpm_{device_id}"
        self._attr_icon = "mdi:heart-pulse"
        self._attr_native_unit_of_measurement = "bpm"
        self._attr_state_class = SensorStateClass.MEASUREMENT

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("mat_bpm")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboMatStateSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        # "none" is this sensor's own reading for "no mat", so it stays
        # available whenever the camera answered at all.
        return cam.get("local", {}).get("mat_state") is not None

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "mat_state"
        self._object_id_name = f"CuboAI Mat State {baby_name}"
        self._attr_unique_id = f"cuboai_mat_state_{device_id}"
        self._attr_icon = "mdi:bed"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        val = cam.get("local", {}).get("mat_state")
        return str(val) if val is not None else None

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboThermometerSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("smart_temp") is not None

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "thermometer_temperature"
        self._object_id_name = f"CuboAI Thermometer Temperature {baby_name}"
        self._attr_unique_id = f"cuboai_smart_temp_{device_id}"
        self._attr_device_class = SensorDeviceClass.TEMPERATURE
        self._attr_native_unit_of_measurement = "°C"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("smart_temp")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboStandTypeSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "stand_type"
        self._object_id_name = f"CuboAI Stand Type {baby_name}"
        self._attr_unique_id = f"cuboai_stand_{device_id}"
        self._attr_icon = "mdi:human-cane"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("stand_type")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboMatBatterySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return _mat_connected(cam.get("local", {}).get("mat_state"))

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "mat_battery"
        self._object_id_name = f"CuboAI Mat Battery {baby_name}"
        self._attr_unique_id = f"cuboai_mat_battery_{device_id}"
        self._attr_device_class = SensorDeviceClass.BATTERY
        self._attr_native_unit_of_measurement = "%"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("mat_battery")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboThermometerBatterySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("smart_temp") is not None

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "thermometer_battery"
        self._object_id_name = f"CuboAI Thermometer Battery {baby_name}"
        self._attr_unique_id = f"cuboai_smart_temp_battery_{device_id}"
        self._attr_device_class = SensorDeviceClass.BATTERY
        self._attr_native_unit_of_measurement = "%"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("smart_temp_battery")

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboIPAddressSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "ip_address"
        self._object_id_name = f"CuboAI IP Address {baby_name}"
        self._attr_unique_id = f"cuboai_ip_{device_id}"
        self._attr_icon = "mdi:ip-network"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("wifi_ip")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboMACAddressSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "mac_address"
        self._object_id_name = f"CuboAI MAC Address {baby_name}"
        self._attr_unique_id = f"cuboai_mac_{device_id}"
        self._attr_icon = "mdi:network"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("wifi_mac")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboWiFiRSSISensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "wifi_rssi"
        self._object_id_name = f"CuboAI WiFi RSSI {baby_name}"
        self._attr_unique_id = f"cuboai_rssi_{device_id}"
        self._attr_device_class = SensorDeviceClass.SIGNAL_STRENGTH
        self._attr_native_unit_of_measurement = "dBm"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("wifi_rssi")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboWiFiNoiseSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "wifi_noise"
        self._object_id_name = f"CuboAI WiFi Noise {baby_name}"
        self._attr_unique_id = f"cuboai_noise_{device_id}"
        self._attr_device_class = SensorDeviceClass.SIGNAL_STRENGTH
        self._attr_native_unit_of_measurement = "dBm"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("wifi_noise")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboWiFiChannelSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "wifi_channel"
        self._object_id_name = f"CuboAI WiFi Channel {baby_name}"
        self._attr_unique_id = f"cuboai_channel_{device_id}"
        self._attr_icon = "mdi:router-wireless"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("wifi_channel")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboTempAlertHighSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "temp_alert_high"
        self._object_id_name = f"CuboAI Temp Alert High {baby_name}"
        self._attr_unique_id = f"cuboai_temp_alert_high_{device_id}"
        self._attr_device_class = SensorDeviceClass.TEMPERATURE
        self._attr_native_unit_of_measurement = "°C"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("temp_alert_high")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboTempAlertLowSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "temp_alert_low"
        self._object_id_name = f"CuboAI Temp Alert Low {baby_name}"
        self._attr_unique_id = f"cuboai_temp_alert_low_{device_id}"
        self._attr_device_class = SensorDeviceClass.TEMPERATURE
        self._attr_native_unit_of_measurement = "°C"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("temp_alert_low")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboHumiAlertHighSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "humidity_alert_high"
        self._object_id_name = f"CuboAI Humidity Alert High {baby_name}"
        self._attr_unique_id = f"cuboai_humi_alert_high_{device_id}"
        self._attr_device_class = SensorDeviceClass.HUMIDITY
        self._attr_native_unit_of_measurement = "%"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("humi_alert_high")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboHumiAlertLowSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "humidity_alert_low"
        self._object_id_name = f"CuboAI Humidity Alert Low {baby_name}"
        self._attr_unique_id = f"cuboai_humi_alert_low_{device_id}"
        self._attr_device_class = SensorDeviceClass.HUMIDITY
        self._attr_native_unit_of_measurement = "%"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("humi_alert_low")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboFeverAlertHighSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("fever_alert_high") is not None

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "fever_alert_high"
        self._object_id_name = f"CuboAI Fever Alert High {baby_name}"
        self._attr_unique_id = f"cuboai_fever_alert_high_{device_id}"
        self._attr_device_class = SensorDeviceClass.TEMPERATURE
        self._attr_native_unit_of_measurement = "°C"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("fever_alert_high")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboFeverAlertLowSensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    @property
    def available(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("fever_alert_low") is not None

    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "fever_alert_low"
        self._object_id_name = f"CuboAI Fever Alert Low {baby_name}"
        self._attr_unique_id = f"cuboai_fever_alert_low_{device_id}"
        self._attr_device_class = SensorDeviceClass.TEMPERATURE
        self._attr_native_unit_of_measurement = "°C"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        return cam.get("local", {}).get("fever_alert_low")

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


class CuboCrySensitivitySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator, device_id, baby_name):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._attr_translation_key = "cry_sensitivity"
        self._object_id_name = f"CuboAI Cry Sensitivity {baby_name}"
        self._attr_unique_id = f"cuboai_cry_sensitivity_{device_id}"
        self._attr_icon = "mdi:tune"

    @property
    def native_value(self):
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        val = cam.get("local", {}).get("cry_detect_sensitivity")
        if val == 1:
            return "high"
        if val == 2:
            return "medium"
        if val == 3:
            return "low"
        return val

    @property
    def device_info(self):
        return {
            "identifiers": {("cuboai", self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }


#: DVR-history sensors: (payload field, display label, unit, labelled).
#: `baby_event` stays omitted — upstream documents it as effectively never
#: firing, and a sensor that is always the same value is noise.
#:
#: `wellbeing` IS exposed, with its uncertainty carried in the value rather
#: than hidden by leaving it out. Upstream calls it an opaque firmware activity
#: bit and maps 0 to "out of crib (caregiver?)" — with that question mark,
#: which is why the state keeps it. It is the only field that plausibly
#: corresponds to the app's "Caregiver visit" series, and it cannot be
#: confirmed without a night where someone knows they went in. Recording it is
#: what makes that comparison possible; asserting it means "caregiver" on a
#: chart would be the same mistake `baby_present`'s undocumented 0 already was.
#:
#: `labelled` marks a field whose raw number means nothing on its own: the
#: library maps it to a phrase ('in crib', 'still', 'recording'). If a value
#: arrives that it has no phrase for, the reading is not interpretable and the
#: sensor says unknown rather than showing the bare number — a "Baby Present"
#: reading of `0` looks like "no baby" when it actually means "no answer".
#: (Observed live: the camera does emit bp=0, which upstream maps to nothing —
#: it documents only 1='in crib' and 2='not in crib'.)
HISTORY_SENSORS = (
    ("baby_present", "Baby Present", None, True),
    ("wellbeing", "Caregiver Activity", None, True),
    ("noise", "Noise Level", None, False),
    ("motion", "Motion", None, True),
    ("privacy", "Privacy Mode", None, True),
)


#: The library's phrases as Home Assistant states. A state that has translations
#: must be a plain key (hassfest allows only a-z, 0-9, - and _), so the wording a
#: person reads lives in strings.json and translations/, not here.
HISTORY_STATES = {
    "in crib": "in_crib",
    "not in crib": "not_in_crib",
    "out of crib (caregiver?)": "out_of_crib",
    "flagged active": "flagged_active",
    "not flagged": "not_flagged",
    "still": "still",
    "moving": "moving",
    "recording": "recording",
    "sleep/privacy mode": "sleep_privacy",
}


def _history_state(note: str) -> str:
    """The state key for one of the library's notes.

    Notes come as "short phrase — longer explanation"; only the phrase says the
    state, and the whole note stays in the `note` attribute. Strong motion comes
    as "strong (3)": the number has no upper bound, so it cannot be part of a
    translatable state and is read from `raw_value` instead. A phrase this table
    does not know is shown as it is rather than hidden.
    """
    phrase = note.split(" — ")[0].strip()
    if phrase.startswith("strong"):
        return "strong"
    return HISTORY_STATES.get(phrase, phrase)


class CuboHistorySensor(CuboTranslatedEntity, CoordinatorEntity, SensorEntity):
    """One reading from the camera's on-board DVR history (s_log).

    This is a genuinely different source from the live sensors: it lags about a
    minute behind, so the reading's own age travels with it. `age_s`, `stale`
    and the measurement timestamp are exposed as attributes, and the entity
    goes unavailable rather than showing a value it cannot vouch for — a stale
    "baby present" displayed as current is the failure this is built to avoid.
    """

    #: Beyond this the reading is too old to represent "now" for a baby monitor.
    MAX_AGE_S = 15 * 60

    def __init__(self, coordinator, device_id, baby_name, field, label, unit, labelled=False):
        super().__init__(coordinator)
        self._device_id = device_id
        self._baby_name = baby_name
        self._field = field
        # Says which fields are coded numbers (the phrase from the bundled
        # cuboai-tutk library, tutk/cuboai_sensors.py, is the
        # state) rather than measurements (the number is the state).
        self._labelled = labelled
        self._attr_translation_key = field
        self._object_id_name = f"CuboAI {label} {baby_name}"
        self._attr_unique_id = f"cuboai_history_{field}_{device_id}"
        if unit:
            self._attr_native_unit_of_measurement = unit
        if not labelled:
            # A measurement must be numeric for Home Assistant to graph it and
            # keep statistics; without a state class it is recorded as text.
            self._attr_state_class = SensorStateClass.MEASUREMENT

    @property
    def _reading(self) -> dict:
        cam = self.coordinator.data.get("cameras", {}).get(self._device_id, {})
        history = (cam.get("local") or {}).get("history") or {}
        value = history.get(self._field)
        return value if isinstance(value, dict) else {}

    @property
    def available(self) -> bool:
        reading = self._reading
        if not reading or not reading.get("available"):
            return False
        age = reading.get("age_s")
        # An age we cannot read is not the same as a fresh one.
        if age is None:
            return False
        return age <= self.MAX_AGE_S

    @property
    def native_value(self):
        # The note the library derives ('in crib' / 'not in crib', 'still' /
        # 'moving', 'recording'), as a translatable state.
        reading = self._reading
        if not self._labelled:
            # A measurement (noise, 0-100) is always its number. The bundled
            # cuboai-tutk library (tutk/cuboai_sensors.py) annotates a loud
            # minute with the note "elevated (>=60)"; using
            # that as the state turned a numeric series into text exactly when
            # it got loud. The note stays in the attributes.
            return reading.get("value")
        note = reading.get("note")
        if note:
            return _history_state(note)
        # A value the camera reports confidently, for which the library has no
        # phrase, is still a value. Reporting unknown instead was wrong in a
        # way that only showed up against real history: baby_present reads 0
        # whenever nobody is in the room -- 0 is missing from the label map,
        # which only covers 1 "in crib" and 2 "not in crib" -- so the entity
        # sat at `unknown` for 24 hours solid. That reads as a broken sensor
        # rather than an empty room, and unknown cannot be charted or used to
        # mark up a timeline, which is the whole point of recording it.
        return reading.get("value")

    @property
    def extra_state_attributes(self):
        reading = self._reading
        if not reading:
            return {}
        return {
            "raw_value": reading.get("value"),
            "age_seconds": reading.get("age_s"),
            "measured_at": reading.get("ts_utc"),
            "stale": reading.get("stale"),
            "note": reading.get("note"),
            "source": "camera DVR history (~1 min lag)",
        }

    @property
    def device_info(self):
        return {
            "identifiers": {(DOMAIN, self._device_id)},
            "name": f"CuboAI {self._baby_name}",
            "manufacturer": "CuboAI",
            "model": "Baby Monitor",
        }
