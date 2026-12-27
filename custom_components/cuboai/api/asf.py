"""The device data the CuboAI app sends to the sign-in service with every sign-in.

The app signs in through AWS Amplify, which adds `UserContextData` to the Cognito
requests: a description of the phone and the app, signed with the app client id.
The sign-in service scores a sign-in without it as risky and can refuse it with
"Unable to login because of security reasons" (issue #179). This module builds the
same data, in the layout read from the app (version 2.29.1,
com.amplifyframework.auth.cognito.asf).

Nothing here is secret and nothing is stored: the device ids are derived from the
account name, so an account always looks like the same phone.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import time
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

_LOGGER = logging.getLogger(__name__)

# The version tag Amplify signs with and sends.
VERSION = "ANDROID20171114"

# The app, as its own package says (CuboAi 2.29.1).
APPLICATION = {
    "ApplicationName": "CuboAi",
    "ApplicationTargetSdk": "36",
    "ApplicationVersion": "2.29.1",
}

# One ordinary phone. Every install describes the same model; the ids differ.
BUILD = {
    "DeviceBrand": "google",
    "DeviceFingerprint": "google/panther/panther:14/AP2A.240805.005/12025142:user/release-keys",
    "DeviceHardware": "panther",
    "DeviceName": "Pixel 7",
    "Product": "panther",
    "BuildType": "user",
    "DeviceOsReleaseVersion": "14",
    "DeviceSdkVersion": "34",
}
SCREEN = {"ScreenHeightPixels": "2209", "ScreenWidthPixels": "1080"}

# The HTTP headers of the app's AWS library (Amplify 2.33.0 on aws-sdk-kotlin
# 1.5.15), for the same phone. The sign-in service also looks at who is asking.
SDK_USER_AGENT = (
    "aws-sdk-kotlin/1.5.15 ua/2.1 api/cognito-identity-provider#1.5.15 os/android#14 lang/kotlin#{kotlin}"
    " md/javaVersion#0 md/jvmName#Dalvik md/jvmVersion#2.1.0 md/androidApiVersion#34 md/androidRelease#14"
    " lib/amplify-android#2.33.0 md/locale#{locale}"
)
X_AMZ_USER_AGENT = (
    "aws-sdk-kotlin/1.5.15 ua/2.1 api/cognito-identity-provider#1.5.15 os/android#14 lang/kotlin#{kotlin}"
)
KOTLIN = "2.0.20"


def sdk_user_agent() -> str:
    return SDK_USER_AGENT.format(kotlin=KOTLIN, locale=_locale["language"])


def x_amz_user_agent() -> str:
    return X_AMZ_USER_AGENT.format(kotlin=KOTLIN)


_NAMESPACE = uuid.UUID("6f1d3c0a-7b52-4c0e-9a55-0d1c7e2a4b17")

# Set from Home Assistant's own settings before a sign-in (set_locale).
_locale = {"time_zone": None, "language": "en_US"}

# What the later steps of one sign-in need: the service names the account by its
# id there, not by the name that was typed. account id -> (name typed, pool id)
_signing_in: dict[str, tuple[str, str]] = {}


def set_locale(time_zone: str | None, language: str | None, country: str | None = None) -> None:
    """Home Assistant's time zone and language, as the phone would report them."""
    _locale["time_zone"] = time_zone or None
    lang = (language or "en").replace("-", "_")
    if "_" not in lang and country:
        lang = f"{lang}_{country.upper()}"
    _locale["language"] = lang


def remember(account_id: str, typed_name: str, pool_id: str) -> None:
    """Keep what the next step of this sign-in (the SMS code) needs."""
    if isinstance(account_id, str) and isinstance(typed_name, str) and isinstance(pool_id, str):
        _signing_in[account_id] = (typed_name, pool_id)


def remembered(account_id: str) -> tuple[str, str] | None:
    return _signing_in.get(account_id)


def timezone_offset(time_zone: str | None = None, now: datetime | None = None) -> str:
    """The zone's standard offset from UTC as the app writes it: 02:00, -05:00."""
    seconds = 0
    name = time_zone if time_zone is not None else _locale["time_zone"]
    if name:
        try:
            moment = (now or datetime.now()).replace(tzinfo=ZoneInfo(name))
            seconds = int((moment.utcoffset() - (moment.dst() or timedelta(0))).total_seconds())
        except Exception:  # noqa: BLE001 - an unknown zone name must not stop a sign-in
            seconds = 0
    hours, minutes = divmod(abs(seconds) // 60, 60)
    return f"{'-' if seconds < 0 else ''}{hours:02d}:{minutes:02d}"


def device_ids(typed_name: str) -> tuple[str, str]:
    """(DeviceId, ThirdPartyDeviceId) for an account: the same every time."""
    seed = typed_name.strip().lower()
    return str(uuid.uuid5(_NAMESPACE, seed)), hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16]


def context_data(typed_name: str) -> dict[str, str]:
    device_id, android_id = device_ids(typed_name)
    return {
        **APPLICATION,
        **BUILD,
        "ClientTimezone": timezone_offset(),
        "Platform": "ANDROID",
        "ThirdPartyDeviceId": android_id,
        "DeviceId": device_id,
        "DeviceLanguage": _locale["language"],
        **SCREEN,
    }


def signature(payload: str, client_id: str) -> str:
    """HMAC-SHA256 over the version tag and the payload, keyed with the client id."""
    mac = hmac.new(client_id.encode("utf-8"), digestmod=hashlib.sha256)
    mac.update(VERSION.encode("utf-8"))
    mac.update(payload.encode("utf-8"))
    return base64.b64encode(mac.digest()).decode("ascii")


def encoded_data(username: str, pool_id: str, client_id: str, typed_name: str | None = None) -> str:
    """The value of UserContextData.EncodedData.

    `username` is the name this request carries; `typed_name` is the name the
    user signed in with, which the device ids are derived from (the same when
    omitted).
    """
    payload = json.dumps(
        {
            "contextData": context_data(typed_name or username),
            "username": username,
            "userPoolId": pool_id,
            "timestamp": str(int(time.time() * 1000)),
        },
        separators=(",", ":"),
    )
    response = json.dumps(
        {"payload": payload, "signature": signature(payload, client_id), "version": VERSION},
        separators=(",", ":"),
    )
    return base64.b64encode(response.encode("utf-8")).decode("ascii")


def user_context(username, pool_id, client_id, typed_name=None) -> dict:
    """Keyword arguments for a Cognito call: {"UserContextData": ...}, or {} when
    the data cannot be built. A sign-in is never stopped by this module."""
    try:
        if not (isinstance(username, str) and isinstance(pool_id, str) and isinstance(client_id, str)):
            return {}
        if not username or not pool_id or not client_id:
            return {}
        if typed_name is not None and not isinstance(typed_name, str):
            typed_name = None
        return {"UserContextData": {"EncodedData": encoded_data(username, pool_id, client_id, typed_name)}}
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("Sign-in device data could not be built: %s", type(err).__name__)
        return {}
