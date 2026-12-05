#!/usr/bin/env python3
"""Exercise only normal Settings UI on a disposable simulator. Fail closed on ambiguity."""
import base64, json, os, pathlib, sys, time, urllib.error, urllib.request
import xml.etree.ElementTree as ET
from settings_geometry import find_toggle
from settings_read import read_source, navigation_title
from safari_permission_review import review_target, onboarding_close_target, verify_loopback_address, page_menu_target, one_day_permission_target
from fixture_server import run_gate
from product_fixture import run_product
from settings_geometry import rect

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

def evidence(label, screenshot=True, root=None):
    global seq
    seq+=1
    stem=OUT/f"{seq:03d}-{label}"
    if root is None: root=read_source(call)
    stem.with_suffix(".xml").write_text(ET.tostring(root,encoding="unicode"),encoding="utf-8")
    if screenshot:
        try:
            stem.with_suffix(".png").write_bytes(base64.b64decode(call("GET","/screenshot")))
        except Exception as exc:
            print("screenshot unavailable:",exc,flush=True)
    return root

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
    retries=0
    swipes=0
    expected_parent=navigation_title(read_source(call))
    while swipes<=max_swipes:
        try:
            eid=one_row(names)
            if eid:
                click(eid)
                # Confirm we reached the intended screen, rather than trusting a click.
                for i in range(5):
                    root=read_source(call)
                    if navigation_title(root) in names:
                        evidence(label,root=root)
                        return
                    time.sleep(0.5)
                raise RuntimeError(f"Navigation destination not verified: {names}")
            if swipes==max_swipes: break
            execute("mobile: swipe",{"direction":"up"})
            swipes+=1
            time.sleep(0.4)
        except RuntimeError as exc:
            if "stale element reference" not in str(exc).lower() or retries>=3:
                raise
            retries+=1
            root=evidence(f"{label}-stale-{retries}")
            if any(e.get("visible")=="true" for e in root.iter("XCUIElementTypeAlert")):
                raise RuntimeError("Unexpected alert after stale reference") from exc
            current=navigation_title(root)
            if current in names:
                return
            if current!=expected_parent:
                raise RuntimeError(f"Unexpected screen after stale reference: {current}") from exc
            print(f"Stale reference: reacquiring exact row ({retries}/3)",flush=True)
            time.sleep(0.8)
    evidence("missing-"+label)
    raise RuntimeError(f"Could not find exact Settings row: {names}")

def require_safari():
    if execute("mobile: activeAppInfo",{}).get("bundleId")!="com.apple.mobilesafari":
        raise RuntimeError("Safari not foreground; no UI action")

def tap_safari(target):
    require_safari()
    x,y=target
    execute("mobile: tap",{"x":x,"y":y})

def open_review(root):
    target=review_target(root)
    if target is None:return False
    tap_safari(target)
    time.sleep(2)
    reviewed=evidence("safari-permission-review")
    one_day_permission_target(reviewed) # classification only; no tap
    (pathlib.Path(os.environ["OUT"])/"result.txt").open("a").write("SAFARI_PERMISSION_REVIEW=CLICKED_EVIDENCE_CAPTURED_NOT_GRANTED\nLOCAL_ONE_DAY_OPTION=VERIFIED_NOT_GRANTED\n")
    raise RuntimeError("Safari Review opened for evidence only; no website permission granted")

def inspect_safari_permission():
    # The fixture has already received its real bootstrap GET. Bind a new
    # native session to Safari rather than the potentially terminated Settings.
    global SID
    safari_caps=dict(capabilities)
    safari_caps.update({"appium:bundleId":"com.apple.mobilesafari",
                        "appium:forceAppLaunch":False,
                        "appium:shouldTerminateApp":False,
                        "appium:useNewWDA":False})
    started=request("POST","/session",{"capabilities":{"alwaysMatch":safari_caps,"firstMatch":[{}]}},timeout=900)
    SID=started["sessionId"]
    print("Safari-specific native session created",flush=True)
    require_safari()
    root=evidence("safari-permission-before")
    # Actual first-run popover from artifact 15908916950; no generic dismissal.
    tip=onboarding_close_target(root)
    if tip is not None:
        tap_safari(tip)
        time.sleep(2)
        root=evidence("safari-after-onboarding")
        if onboarding_close_target(root) is not None:
            raise RuntimeError("Known onboarding popover did not close")
    verify_loopback_address(root)
    open_review(root)
    print("No review banner observed; proceed to actual injection gate",flush=True)

def diagnose_failed_gm(phase,report):
    # Failure diagnostics only: never overwrite or retry phase evidence.
    require_safari()
    root=evidence("safari-gm-failed-"+str(phase))
    open_review(root)
    target=page_menu_target(root)
    tap_safari(target)
    time.sleep(2)
    evidence("safari-page-menu")
    print("Captured Page Menu after failed GM; no permission granted",flush=True)

def live_product(product,udid,out,open_url):
    def tap_reply(case):
        if execute("mobile: activeAppInfo",{}).get("bundleId")!="com.apple.mobilesafari":
            raise RuntimeError("Safari not foreground")
        root=evidence("product-"+case+"-before")
        visible=[e for e in root.iter() if e.get("visible")=="true"]
        if any(e.tag=="XCUIElementTypeAlert" for e in visible):
            raise RuntimeError("Unexpected alert")
        names={v.strip() for e in visible for k in ("name","label","value") if (v:=e.get(k))}
        verify_loopback_address(root)
        if "RH product fixture" not in names:
            raise RuntimeError("Local product fixture identity not verified")
        buttons=[e for e in visible if e.tag=="XCUIElementTypeButton" and "Reply" in (e.get("name"),e.get("label")) and e.get("enabled")=="true"]
        if len(buttons)!=1:raise RuntimeError("Expected unique native Reply button")
        x,y,w,h=rect(buttons[0])
        if execute("mobile: activeAppInfo",{}).get("bundleId")!="com.apple.mobilesafari":raise RuntimeError("Safari foreground changed")
        execute("mobile: tap",{"x":x+w/2,"y":y+h/2})
    run_product(product,udid,out,open_url,tap_reply,lambda case:evidence("product-"+case+"-after"))

stage="settings"
try:
    capabilities={
        "platformName":"iOS",
        "appium:automationName":"XCUITest",
        "appium:isHeadless":True,
        "appium:udid":os.environ["SIMULATOR_UDID"],
        "appium:bundleId":"com.apple.Preferences",
        "appium:noReset":True,
        "appium:forceAppLaunch":True,
        # Fresh CI runner is already English (verified in native XML).
        # Do not force localization and restart SpringBoard/tccd/etc.
        "appium:autoAcceptAlerts":False,
        "appium:newCommandTimeout":240,
        "appium:simulatorStartupTimeout":300000,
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
    started=request("POST","/session",{"capabilities":{"alwaysMatch":capabilities,"firstMatch":[{}]}},timeout=900)
    SID=started["sessionId"]
    print("XCUITest session created",flush=True)
    if navigation_title(evidence("settings-start"))!="Settings":
        raise RuntimeError("Expected English Settings root; refuse ambiguous navigation")
    # iOS 18+ Settings places Safari in Apps; this run targets iOS 26+.
    navigate("apps",("Apps",),16)
    navigate("safari",("Safari",),25)
    navigate("extensions",("Extensions",),16)
    navigate("userscripts",NAMES,10)
    root=evidence("before-switch")
    enabled,(x,y)=find_toggle(root)
    print("Physical toggle geometry:",x,y,"enabled:",enabled,flush=True)
    if not enabled:
        active=execute("mobile: activeAppInfo",{})
        if active.get("bundleId")!="com.apple.Preferences":
            raise RuntimeError("Settings is not foreground")
        # Coordinates derived from a verified nested native switch, not fixed pixels.
        execute("mobile: tap",{"x":x,"y":y})
        for i in range(6):
            time.sleep(1)
            root=read_source(call)
            enabled,_=find_toggle(root)
            if enabled:
                break
    root=evidence("after-switch")
    if not find_toggle(root)[0]:
        raise RuntimeError("Physical Allow Extension toggle did not persist")
    print("USERSCRIPTS_SETTINGS_ENABLE=PASS",flush=True)
    (pathlib.Path(os.environ["OUT"])/"result.txt").open("a").write("USERSCRIPTS_SETTINGS_ENABLE=PASS\nREPLY_AUTOFILL=NOT_TESTED\nPHYSICAL_IPHONE=NOT_TESTED\n")
    stage="safari"
    # Keep server and simulator, end Settings-bound session before navigation.
    call("DELETE","",timeout=60)
    SID=None
    run_gate(os.environ["SIMULATOR_UDID"],pathlib.Path(os.environ["OUT"]),
             before_probe=inspect_safari_permission,after_probe=live_product,
             on_probe_failure=diagnose_failed_gm)
except Exception as exc:
    print(stage.upper()+"_PROBE_FAILED:",exc,file=sys.stderr,flush=True)
    if SID:
        try: evidence("failure")
        except Exception as snap: print("failure evidence unavailable:",snap,file=sys.stderr)
    raise
finally:
    if SID:
        try: call("DELETE","",timeout=60)
        except Exception as exc: print("session cleanup:",exc,file=sys.stderr)
