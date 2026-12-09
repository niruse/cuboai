import logging
import logging.handlers
import os
import queue

# Default to current directory, but can be updated dynamically
LOG_FILE_PATH = "cuboai_last_alert_debug.log"
DEBUG_LOGS_ENABLED = False

# Dedicated debug-trace logger. log_to_file() only enqueues a LogRecord (safe
# from the event loop); a QueueListener thread performs the actual file I/O —
# the same pattern Home Assistant core uses for its own log file.
_TRACE_LOGGER = logging.getLogger("custom_components.cuboai.trace")
_TRACE_LOGGER.setLevel(logging.DEBUG)
_TRACE_LOGGER.propagate = False  # keep the high-volume trace out of home-assistant.log
_TRACE_LISTENER = None
_TRACE_QUEUE_HANDLER = None


def set_log_path(config_path: str):
    """Set portable log path based on Home Assistant config directory."""
    global LOG_FILE_PATH
    LOG_FILE_PATH = os.path.join(config_path, "cuboai_last_alert_debug.log")


def set_debug_logs_enabled(enabled: bool):
    """Enable or disable debug file logging dynamically."""
    global DEBUG_LOGS_ENABLED, _TRACE_LISTENER, _TRACE_QUEUE_HANDLER
    DEBUG_LOGS_ENABLED = enabled
    # One toggle for everything: raise the whole integration to DEBUG in
    # home-assistant.log so users reporting an issue never have to edit the
    # logger: section of configuration.yaml. NOTSET restores the inherited
    # level (an explicit logger: config in configuration.yaml still wins,
    # since HA re-applies it on top of this at startup).
    try:
        logging.getLogger("custom_components.cuboai").setLevel(logging.DEBUG if enabled else logging.NOTSET)
    except Exception:
        pass
    if enabled and _TRACE_LISTENER is None:
        try:
            file_handler = logging.handlers.RotatingFileHandler(
                LOG_FILE_PATH, maxBytes=2 * 1024 * 1024, backupCount=1, delay=True
            )
            file_handler.setFormatter(logging.Formatter("%(asctime)s - %(message)s"))
            log_queue = queue.SimpleQueue()
            _TRACE_QUEUE_HANDLER = logging.handlers.QueueHandler(log_queue)
            _TRACE_LOGGER.addHandler(_TRACE_QUEUE_HANDLER)
            _TRACE_LISTENER = logging.handlers.QueueListener(log_queue, file_handler)
            _TRACE_LISTENER.start()
        except Exception:
            pass
    elif not enabled and _TRACE_LISTENER is not None:
        try:
            _TRACE_LOGGER.removeHandler(_TRACE_QUEUE_HANDLER)
            _TRACE_LISTENER.stop()
        except Exception:
            pass
        _TRACE_LISTENER = None
        _TRACE_QUEUE_HANDLER = None


def log_to_file(msg):
    if not DEBUG_LOGS_ENABLED:
        return
    try:
        _TRACE_LOGGER.debug(msg)
    except Exception:
        pass


def retry_camera_command(description: str, attempts: int = 2, delay: float = 2.0):
    """Decorator for sync camera-command helpers (run in the executor).

    The camera rate-limits rapid session attempts, so a command issued while a
    coordinator poll or another command holds a session can fail transiently —
    retry once before surfacing a clean HomeAssistantError (instead of the
    generic "unknown error" toast a raw exception produces).
    """
    import functools
    import time

    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            last_err = None
            for attempt in range(attempts):
                try:
                    return func(*args, **kwargs)
                except Exception as e:
                    last_err = e
                    if attempt < attempts - 1:
                        log_to_file(f"{description} attempt {attempt + 1} failed, retrying: {e}")
                        time.sleep(delay)
            from homeassistant.exceptions import HomeAssistantError

            raise HomeAssistantError(
                f"{description} failed — the camera may be busy, try again in a few seconds ({last_err})"
            ) from last_err

        return wrapper

    return decorator


async def async_send_showing_at_once(entity, key, value, func, *args):
    """Show a control's new value in Home Assistant, then send it to the camera.

    A camera command takes 1-5 s (a new session, often a read and then a write),
    and the entity used to show nothing until it returned (#149). The value is
    written to the coordinator's data first; if the command fails it is put back
    and the error is raised as before; a poll that replaced the data in the
    meantime already holds what the camera reported, so it is left alone then.
    """
    data = entity.coordinator.data
    local = data.setdefault("cameras", {}).setdefault(entity._device_id, {}).setdefault("local", {})
    had_value = key in local
    previous = local.get(key)
    local[key] = value
    entity.async_write_ha_state()
    try:
        result = await entity.hass.async_add_executor_job(func, *args)
    except Exception:
        if entity.coordinator.data is data:
            if had_value:
                local[key] = previous
            else:
                local.pop(key, None)
        entity.async_write_ha_state()
        raise
    # A poll that finished while the command ran may hold the value it read
    # before the camera took the command: the accepted value is written again.
    now = entity.coordinator.data.setdefault("cameras", {}).setdefault(entity._device_id, {}).setdefault("local", {})
    if now.get(key) != value:
        now[key] = value
        entity.async_write_ha_state()
    return result


def find_available_port(start_port=8555, max_port=8600):
    """Find an available port for go2rtc RTSP.

    Binds sockets, so call from an executor when on the event loop.
    """
    # Ignore standard Home Assistant ports, HA's built-in go2rtc (1984 api,
    # 8554 rtsp, 8555 webrtc — 8555 conflicts even when momentarily free, see
    # issue #80), and CuboAI's own API/WebRTC listeners (1985/8556). The scan
    # therefore suggests 8557 as the first candidate on a clean system.
    from .const import port_bindable

    IGNORE_PORTS = {8123, 4357, 8554, 8555, 1984, 1985, 8443, 5683, 5353, 8556, 8899}
    for port in range(start_port, max_port):
        if port in IGNORE_PORTS:
            continue
        # Actually try to bind to verify if the port is free
        if port_bindable(port):
            return port
    return start_port
