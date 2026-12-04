#!/usr/bin/env python3
"""Exercise only normal Settings UI on a disposable simulator. Fail closed on ambiguity."""
import base64, json, os, pathlib, sys, time, urllib.error, urllib.request
import xml.etree.ElementTree as ET

OUT = pathlib.Path(os.environ["OUT"]) / "extension-settings"
OUT.mkdir(parents=True, exist_ok=True)
BASE = "http://127.0.0.1:4723"
SID = None
ELEMENT = "element-6066-11e4-a52e-4f735466cecf"
NAMES = ("Userscripts-Debug", "Userscripts-D", "Userscripts Debug", "Userscripts")
seq = 0

def request(method, path, payload=None, timeout=90):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(BASE+path, data=data, method=method, headers={"Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            obj = json.load(res)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"{method} {path}: {exc.code} {exc.read(1800).decode(errors='replace')}") from exc
    if isinstance(obj.get("value"),dict) and obj["value"].get("error"):
        raise RuntimeError(str(obj["value"]))
    return obj.get("value")

def call(method, path, payload=None, timeout=90):
    return request(method, "/session/"+SID+path, payload, timeout)

def evidence(label, screenshot=True):
    global seq
    seq+=1
    stem=OUT/f"{seq:03d}-{label}"
    src=call("GET","/source")
    stem.with_suffix(".xml").write_text(src,encoding="utf-8")
    if screenshot:
        try:
            stem.with_suffix(".png").write_bytes(base64.b64decode(call("GET","/screenshot")))
        except Exception as exc:
            print("screenshot unavailable:",exc,flush=True)
    return ET.fromstring(src)

def elements(xpath):
    ans=call("POST","/elements",{"using":"xpath","value":xpath})
    found=[]
    for item in ans:
        eid=item.get(ELEMENT) or item.get("ELEMENT")
        if not eid:
            continue
        if call("GET",f"/element/{eid}/displayed") is True and call("GET",f"/element/{eid}/enabled") is True:
            if eid not in found: found.append(eid)
    return found

def condition(names):
    # These are fixed literal English labels, not untrusted inputs.
    return "("+" or ".join(f"@name='{name}' or @label='{name}'" for name in names)+")"

def one_row(names):
    cond=condition(names)
    rows=elements(f"//XCUIElementTypeCell[{cond} or .//*[{cond}]]")
    if len(rows)>1:
        raise RuntimeError(f"ambiguous Settings cells for {names}: {len(rows)}")
    if rows: return rows[0]
    # Some Settings lists use buttons instead of table cells.
    buttons=elements(f"//XCUIElementTypeButton[{cond}]")
    if len(buttons)>1:
        raise RuntimeError(f"ambiguous Settings buttons for {names}: {len(buttons)}")
    return buttons[0] if buttons else None

def execute(script, args):
    return call("POST","/execute/sync",{"script":script,"args":[args]})

def click(eid):
    call("POST",f"/element/{eid}/click",{})
    time.sleep(0.8)

def navigate(label,names,max_swipes):
    print("Navigating Settings:",label,flush=True)
    for i in range(max_swipes+1):
        eid=one_row(names)
        if eid:
            click(eid)
            evidence(label)
            return
        if i<max_swipes:
            execute("mobile: swipe",{"direction":"up"})
            time.sleep(0.4)
    evidence("missing-"+label)
    raise RuntimeError(f"Could not find exact Settings row: {names}")

def switch():
    cond=condition(("Allow Extension",))
    direct=elements(f"//XCUIElementTypeSwitch[{cond}]")
    if not direct:
        direct=elements(f"//XCUIElementTypeCell[{cond} or .//*[{cond}]]//XCUIElementTypeSwitch")
    if len(direct)!=1:
        raise RuntimeError(f"Expected one Allow Extension switch, got {len(direct)}")
    return direct[0]

def read_switch(eid):
    val=call("GET",f"/element/{eid}/attribute/value")
    if str(val).lower() in ("1","true","on"): return True
    if str(val).lower() in ("0","false","off"): return False
    raise RuntimeError(f"Unrecognized extension switch state: {val!r}")

try:
    capabilities={
        "platformName":"iOS",
        "appium:automationName":"XCUITest",
        "appium:udid":os.environ["SIMULATOR_UDID"],
        "appium:bundleId":"com.apple.Preferences",
        "appium:noReset":True,
        "appium:forceAppLaunch":True,
        "appium:language":"en",
        "appium:locale":"en_US",
        "appium:autoAcceptAlerts":False,
        "appium:newCommandTimeout":240,
        "appium:wdaLaunchTimeout":240000,
        "appium:showXcodeLog":True,
        "appium:derivedDataPath":os.environ["RUNNER_TEMP"]+"/ios-wda",
    }
    prebuilt=os.environ.get("IOS_PREBUILT_WDA")
    if prebuilt:
        if not pathlib.Path(prebuilt).is_dir():
            raise RuntimeError("Missing selected prebuilt WDA")
        capabilities["appium:usePreinstalledWDA"]=True
        capabilities["appium:prebuiltWDAPath"]=prebuilt
    print("Starting XCUITest session; WDA mode:", "prebuilt" if prebuilt else "source", flush=True)
    started=request("POST","/session",{"capabilities":{"alwaysMatch":capabilities,"firstMatch":[{}]}},timeout=540)
    SID=started["sessionId"]
    print("XCUITest session created",flush=True)
    evidence("settings-start")
    # iOS 18+ Settings places Safari in Apps; this run targets iOS 26+.
    navigate("apps",("Apps",),16)
    navigate("safari",("Safari",),25)
    navigate("extensions",("Extensions",),16)
    navigate("userscripts",NAMES,10)
    root=evidence("before-switch")
    # Verify extension-specific screen, not an unrelated permission panel.
    title=[e for e in root.iter("XCUIElementTypeNavigationBar") if e.get("name") in NAMES or e.get("label") in NAMES]
    if len(title)!=1:
        raise RuntimeError("Extension screen identity not verified; refusing toggle")
    eid=switch()
    if not read_switch(eid):
        click(eid)
    evidence("after-switch")
    if not read_switch(switch()):
        raise RuntimeError("Allow Extension switch did not persist")
    print("USERSCRIPTS_SETTINGS_ENABLE=PASS",flush=True)
    (pathlib.Path(os.environ["OUT"])/"result.txt").open("a").write("USERSCRIPTS_SETTINGS_ENABLE=PASS\n")
except Exception as exc:
    print("SETTINGS_PROBE_FAILED:",exc,file=sys.stderr,flush=True)
    if SID:
        try: evidence("failure")
        except Exception as snap: print("failure evidence unavailable:",snap,file=sys.stderr)
    raise
finally:
    if SID:
        try: call("DELETE","",timeout=60)
        except Exception as exc: print("session cleanup:",exc,file=sys.stderr)
