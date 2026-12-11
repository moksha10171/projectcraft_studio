"""The MCP server, driven over its JSON-RPC protocol against the real API in-process."""
import io
import json
import shutil

import httpx
import pytest

from app.mcp_server import REPOSITORY, Backend, Server, Tools, serve


@pytest.fixture
def server(client):
    return Server(Tools(Backend("http://testserver", client=client)))


def rpc(server, method, params=None, request_id=1):
    return server.handle({"jsonrpc": "2.0", "id": request_id, "method": method, **({"params": params} if params is not None else {})})


def call(server, tool, **arguments):
    result = rpc(server, "tools/call", {"name": tool, "arguments": arguments})["result"]
    text = result["content"][0]["text"]
    return (text if result["isError"] else json.loads(text)), result["isError"]


def test_handshake_and_tool_list(server):
    init = rpc(server, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}})["result"]
    assert init["protocolVersion"] == "2025-06-18"
    assert init["serverInfo"]["name"] == "projectcraft" and "tools" in init["capabilities"]
    assert rpc(server, "initialize", {"protocolVersion": "1999-01-01"})["result"]["protocolVersion"] == "2025-06-18"
    assert server.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}) is None
    assert rpc(server, "ping")["result"] == {}
    tools = {tool["name"]: tool for tool in rpc(server, "tools/list")["result"]["tools"]}
    assert {"list_projects", "get_project", "create_project", "write_file", "build_project", "check_wiring", "list_runs", "list_boards", "run_project", "export_project", "import_project"} <= set(tools)
    assert all(tool["inputSchema"]["type"] == "object" and tool["description"] for tool in tools.values())
    assert rpc(server, "resources/list")["error"]["code"] == -32601


def test_create_read_write_and_wiring_check(server, client):
    created, failed = call(server, "create_project", name="Agent button", board_id="uno", template="button")
    assert not failed and created["boardId"] == "uno"
    listed, _ = call(server, "list_projects")
    assert [p["name"] for p in listed] == ["Agent button"]
    project, _ = call(server, "get_project", project_id=created["id"])
    assert project["files"][0]["name"] == "sketch.ino" and project["circuit"]["parts"]

    sketch = "void setup() { pinMode(7, OUTPUT); }\nvoid loop() { digitalWrite(7, HIGH); }\n"
    written, failed = call(server, "write_file", project_id=created["id"], name="sketch.ino", content=sketch, base_revision=project["revision"])
    assert not failed and written == {"saved": "sketch.ino", "created": False, "revision": project["revision"] + 1}
    added, _ = call(server, "write_file", project_id=created["id"], name="helpers.h", content="#pragma once\n")
    assert added["created"] is True
    saved = client.get(f"/api/workbench/projects/{created['id']}").json()
    assert [f["name"] for f in saved["files"]] == ["sketch.ino", "helpers.h"] and saved["files"][0]["content"] == sketch

    # The agent wrote to a stale revision: it is told to read again instead of overwriting.
    message, failed = call(server, "write_file", project_id=created["id"], name="sketch.ino", content="", base_revision=1)
    assert failed and "get_project" in message

    report, _ = call(server, "check_wiring", project_id=created["id"])
    assert report["supported"] and any(f["code"] == "unconnected-pin" and f["terminals"] == ["board:D7"] for f in report["findings"])


def test_build_reports_python_syntax_errors(server):
    created, _ = call(server, "create_project", name="Pi script", board_id="pi4", template="blink")
    call(server, "write_file", project_id=created["id"], name="main.py", content="print('hi'\n")
    result, failed = call(server, "build_project", project_id=created["id"])
    assert not failed and result["valid"] is False
    assert result["diagnostics"][0] == {"severity": "error", "message": "'(' was never closed", "file": "main.py", "line": 1, "column": 6}
    runs, _ = call(server, "list_runs", project_id=created["id"])
    assert runs[0]["valid"] is False


def test_errors_come_back_as_tool_results(server):
    message, failed = call(server, "get_project", project_id="missing")
    assert failed and message.startswith("ERROR: 404")
    message, failed = call(server, "create_project", name="X", board_id="esp32")
    assert failed and "board_id" in message
    message, failed = call(server, "no_such_tool")
    assert failed and "Unknown tool" in message


def test_unreachable_backend_explains_how_to_start_it():
    def refuse(request):
        raise httpx.ConnectError("refused", request=request)
    offline = Server(Tools(Backend("http://127.0.0.1:9", client=httpx.Client(base_url="http://127.0.0.1:9", transport=httpx.MockTransport(refuse)))))
    message, failed = call(offline, "list_projects")
    assert failed and "pnpm dev" in message


def test_stdio_framing_skips_notifications_and_survives_bad_lines(server):
    lines = "\n".join([
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}}),
        json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        "not json",
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
    ]) + "\n"
    out = io.StringIO()
    serve(server, io.StringIO(lines), out)
    responses = [json.loads(line) for line in out.getvalue().splitlines()]
    assert [r.get("id") for r in responses] == [1, None, 2]
    assert responses[1]["error"]["code"] == -32700


class RecordingRunner:
    def __init__(self):
        self.calls = []

    def run(self, bundle, options):
        self.calls.append((bundle, options))
        return {"status": "passed", "checks": [], "serial": "x" * 9000, "pins": [], "eventCount": 0}


def test_run_project_passes_the_saved_project_and_options_to_the_runner(client):
    runner = RecordingRunner()
    server = Server(Tools(Backend("http://testserver", client=client), runner))
    created, _ = call(server, "create_project", name="Dimmer", board_id="uno", template="dimmer")
    report, failed = call(server, "run_project", project_id=created["id"], seconds=2, expect_serial=["raw=1023\nduty"],
                          expect_lcd=["Hello\nWorld"], expect_display=["lcd1"], challenges=["uno-faster"], press=["btn1"], pots={"pot1": 1})
    assert not failed and report["status"] == "passed" and report["revision"] == created["revision"]
    assert len(report["serial"]) < 9000
    bundle, options = runner.calls[0]
    assert bundle["format"] == "projectcraft-experiment" and bundle["runs"] == []
    assert bundle["project"]["files"][0]["name"] == "sketch.ino"
    assert options == ["--seconds", "2", "--expect-serial", "raw=1023\\nduty", "--expect-lcd", "Hello\\nWorld", "--expect-display", "lcd1", "--challenge", "uno-faster", "--press", "btn1", "--pot", "pot1=1"]
    message, failed = call(server, "run_project", project_id=created["id"], pots=[1])
    assert failed and "pots" in message


@pytest.mark.skipif(not (shutil.which("node") and (REPOSITORY / "frontend/node_modules/tsx").exists()
                         and (REPOSITORY / "backend/.venv").exists()),
                    reason="needs Node.js, pnpm install and pnpm setup:backend")
def test_run_project_runs_a_raspberry_pi_script_in_the_simulator(server):
    created, _ = call(server, "create_project", name="Pi blink", board_id="pi4", template="blink")
    script = ("import RPi.GPIO as GPIO\nimport time\nGPIO.setmode(GPIO.BCM)\nGPIO.setup(17, GPIO.OUT)\nprint('ready')\n"
              "while True:\n    GPIO.output(17, 1); time.sleep(0.1)\n    GPIO.output(17, 0); time.sleep(0.1)\n")
    call(server, "write_file", project_id=created["id"], name="main.py", content=script)
    report, failed = call(server, "run_project", project_id=created["id"], seconds=1, expect_serial=["ready"], challenges=["pi-faster"])
    assert not failed and report["status"] == "passed", report
    pin = next(p for p in report["pins"] if p["pin"] == "GPIO17")
    assert round(pin["frequencyHz"]) == 5 and round(pin["dutyPercent"]) == 50
    report, _ = call(server, "run_project", project_id=created["id"], seconds=1, expect_serial=["done"])
    assert report["status"] == "failed"


def test_run_project_explains_a_missing_node(server, monkeypatch):
    monkeypatch.delenv("PROJECTCRAFT_NODE", raising=False)
    monkeypatch.setattr("app.mcp_server.shutil.which", lambda name: None)
    created, _ = call(server, "create_project", name="Pi", board_id="pi4", template="blink")
    message, failed = call(server, "run_project", project_id=created["id"])
    assert failed and "Node.js" in message



def test_export_and_import_a_bundle_file(server, tmp_path):
    created, _ = call(server, "create_project", name="Bundle me", board_id="uno", template="blink")
    path = tmp_path / "blink.projectcraft.json"
    saved, failed = call(server, "export_project", project_id=created["id"], path=str(path))
    assert not failed and saved["saved"] == str(path) and saved["files"] == ["sketch.ino"]
    bundle = json.loads(path.read_text(encoding="utf-8"))
    assert bundle["format"] == "projectcraft-experiment" and bundle["project"]["name"] == "Bundle me"
    assert not list(tmp_path.glob(".*.partial"))

    message, failed = call(server, "export_project", project_id=created["id"], path=str(path))
    assert failed and "overwrite" in message
    _, failed = call(server, "export_project", project_id=created["id"], path=str(path), overwrite=True)
    assert not failed

    imported, failed = call(server, "import_project", path=str(path))
    assert not failed and imported["id"] != created["id"] and imported["name"] == "Bundle me" and imported["files"] == ["sketch.ino"]
    bundle["project"]["name"] = "From an object"
    passed, failed = call(server, "import_project", bundle=bundle)
    assert not failed and passed["name"] == "From an object"
    listed, _ = call(server, "list_projects")
    assert len(listed) == 3


def test_bundle_paths_and_contents_are_checked(server, tmp_path):
    created, _ = call(server, "create_project", name="Paths", board_id="pi4", template="blink")
    for path, expected in (("relative.json", "absolute"), (str(tmp_path / "bundle.txt"), ".json"),
                           (f" {tmp_path / 'a.json'}", "spaces"), (str(tmp_path / "missing" / "a.json"), "does not exist")):
        message, failed = call(server, "export_project", project_id=created["id"], path=path)
        assert failed and expected in message, message

    message, failed = call(server, "import_project")
    assert failed and "either path or bundle" in message
    message, failed = call(server, "import_project", path=str(tmp_path / "nope.json"))
    assert failed and "does not exist" in message
    broken = tmp_path / "broken.json"
    broken.write_text("{", encoding="utf-8")
    message, failed = call(server, "import_project", path=str(broken))
    assert failed and "not valid JSON" in message
    wokwi = tmp_path / "diagram.json"
    wokwi.write_text(json.dumps({"version": 1, "parts": []}), encoding="utf-8")
    message, failed = call(server, "import_project", path=str(wokwi))
    assert failed and "New Project" in message
    message, failed = call(server, "import_project", bundle={"format": "projectcraft-experiment", "project": {"name": "x"}})
    assert failed and message.startswith("ERROR: 422")
