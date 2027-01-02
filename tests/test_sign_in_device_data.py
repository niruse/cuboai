"""The device data sent with a sign-in (issue #179), in the layout the CuboAI
app's Amplify library uses."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from datetime import datetime
from unittest.mock import MagicMock, patch

from custom_components.cuboai.api import asf
from custom_components.cuboai.api import cuboai_functions as api

POOL = "us-east-1_EXAMPLE"
CLIENT = "exampleclientid"
NAME = "Parent@Example.com"


def _decode(encoded):
    outer = json.loads(base64.b64decode(encoded))
    return outer, json.loads(outer["payload"])


def test_layout_and_signature_match_the_app():
    outer, payload = _decode(asf.encoded_data(NAME, POOL, CLIENT))

    assert set(outer) == {"payload", "signature", "version"}
    assert outer["version"] == "ANDROID20171114"
    # HMAC-SHA256 keyed with the client id over version + payload, base64.
    mac = hmac.new(CLIENT.encode(), (outer["version"] + outer["payload"]).encode(), hashlib.sha256)
    assert outer["signature"] == base64.b64encode(mac.digest()).decode()

    assert set(payload) == {"contextData", "username", "userPoolId", "timestamp"}
    assert payload["username"] == NAME
    assert payload["userPoolId"] == POOL
    assert payload["timestamp"].isdigit() and len(payload["timestamp"]) == 13
    assert set(payload["contextData"]) == {
        "ApplicationName", "ApplicationTargetSdk", "ApplicationVersion",
        "DeviceBrand", "DeviceFingerprint", "DeviceHardware", "DeviceName", "Product", "BuildType",
        "DeviceOsReleaseVersion", "DeviceSdkVersion",
        "ClientTimezone", "Platform", "ThirdPartyDeviceId", "DeviceId", "DeviceLanguage",
        "ScreenHeightPixels", "ScreenWidthPixels",
    }  # fmt: skip
    assert payload["contextData"]["Platform"] == "ANDROID"
    assert all(isinstance(v, str) for v in payload["contextData"].values())


def test_an_account_is_always_the_same_device():
    first = asf.device_ids("Parent@Example.com")
    assert first == asf.device_ids(" parent@example.com ")
    assert first != asf.device_ids("other@example.com")
    assert len(first[1]) == 16 and int(first[1], 16) >= 0
    # The later steps name the account by its id; the device stays the same.
    _, by_name = _decode(asf.encoded_data(NAME, POOL, CLIENT))
    _, by_id = _decode(asf.encoded_data("1111-2222", POOL, CLIENT, typed_name=NAME))
    assert by_id["username"] == "1111-2222"
    assert by_id["contextData"]["DeviceId"] == by_name["contextData"]["DeviceId"]


def test_timezone_is_the_standard_offset_as_the_app_writes_it():
    summer = datetime(2026, 7, 1, 12, 0)
    assert asf.timezone_offset("Europe/London", summer) == "00:00"
    assert asf.timezone_offset("Asia/Jerusalem", summer) == "02:00"
    assert asf.timezone_offset("America/New_York", summer) == "-05:00"
    assert asf.timezone_offset("Asia/Kolkata", summer) == "05:30"
    assert asf.timezone_offset("Not/AZone", summer) == "00:00"


def test_language_is_written_like_a_phone_locale():
    try:
        asf.set_locale("Europe/London", "en-GB")
        assert asf.context_data(NAME)["DeviceLanguage"] == "en_GB"
        asf.set_locale("Europe/Berlin", "de", "de")
        assert asf.context_data(NAME)["DeviceLanguage"] == "de_DE"
        assert asf.context_data(NAME)["ClientTimezone"] == "01:00"
    finally:
        asf.set_locale(None, "en-US")


def test_missing_values_never_stop_a_sign_in():
    assert asf.user_context(NAME, None, CLIENT) == {}
    assert asf.user_context(MagicMock(), POOL, CLIENT) == {}
    assert asf.user_context("", POOL, CLIENT) == {}
    with patch.object(asf, "encoded_data", side_effect=RuntimeError("boom")):
        assert asf.user_context(NAME, POOL, CLIENT) == {}


def test_every_sign_in_request_carries_the_device_data():
    client = MagicMock()
    client.initiate_auth.return_value = {"ChallengeParameters": {"USER_ID_FOR_SRP": "1111-2222"}}
    client.respond_to_auth_challenge.return_value = {
        "ChallengeName": "SMS_MFA", "Session": "s", "ChallengeParameters": {},
    }  # fmt: skip
    aws = MagicMock()
    aws.pool_id = POOL
    aws.get_auth_params.return_value = {"USERNAME": NAME, "SRP_A": "aa"}
    aws.process_challenge.return_value = {"USERNAME": "1111-2222"}

    with patch.object(api.boto3, "client", return_value=client), patch.object(api, "AWSSRP", return_value=aws):
        resp, aws_out, client_out, auth_params = api.initiate_user_srp_auth(NAME, "pw", POOL, CLIENT, "secret", "ua")
        step = api.respond_to_password_verifier(resp, aws_out, client_out, CLIENT, "secret", "ua", auth_params)
        client.respond_to_auth_challenge.return_value = {"AuthenticationResult": {"IdToken": "t"}}
        api.respond_to_mfa_challenge(CLIENT, "secret", step["session"], step["username"], "123456")

    first = client.initiate_auth.call_args.kwargs["UserContextData"]["EncodedData"]
    second, third = (
        c.kwargs["UserContextData"]["EncodedData"] for c in client.respond_to_auth_challenge.call_args_list
    )
    devices = set()
    for encoded, name in ((first, NAME), (second, "1111-2222"), (third, "1111-2222")):
        _, payload = _decode(encoded)
        assert payload["username"] == name
        assert payload["userPoolId"] == POOL
        devices.add(payload["contextData"]["DeviceId"])
    assert len(devices) == 1


def test_a_sign_in_without_a_pool_id_is_sent_as_before():
    client = MagicMock()
    client.respond_to_auth_challenge.return_value = {"AuthenticationResult": {"IdToken": "t"}}
    aws = MagicMock()  # no real pool id on it
    aws.process_challenge.return_value = {"USERNAME": "u"}
    api.respond_to_password_verifier(
        {"ChallengeParameters": {"USER_ID_FOR_SRP": "u"}}, aws, client, CLIENT, "secret", "ua", {"USERNAME": "u"}
    )
    assert "UserContextData" not in client.respond_to_auth_challenge.call_args.kwargs


def test_the_sign_in_service_sees_the_apps_library_not_boto3():
    """The HTTP headers of the Cognito requests are the app library's."""
    sent = {}

    def capture(request, **_kwargs):
        sent.update(request.headers)
        raise RuntimeError("stop before the network")

    client = api._cognito_client("us-east-1")
    client.meta.events.register("before-send.cognito-idp.*", capture)
    try:
        client.initiate_auth(AuthFlow="USER_SRP_AUTH", AuthParameters={"USERNAME": "u"}, ClientId=CLIENT)
    except Exception:  # noqa: BLE001
        pass
    agent = sent["User-Agent"]
    agent = agent.decode() if isinstance(agent, bytes) else agent
    assert agent.startswith("aws-sdk-kotlin/")
    assert "lib/amplify-android#" in agent
    assert "oto3" not in agent and "otocore" not in agent
    extra = sent["x-amz-user-agent"]
    extra = extra.decode() if isinstance(extra, bytes) else extra
    assert extra.startswith("aws-sdk-kotlin/")
