#!/usr/bin/env python3
"""Exercise only normal Settings UI on a disposable simulator. Fail closed on ambiguity."""
import base64, json, os, pathlib, subprocess, sys, time, urllib.error, urllib.request
import xml.etree.ElementTree as ET
from settings_geometry import find_toggle
from settings_read import read_source, navigation_title
from safari_permission_review import review_target, onboarding_close_target, verify_loopback_address, page_menu_target, one_day_permission_target, extension_menu_target, popup_loaded, popup_webview, popup_values, popup_button, popup_done_target, install_confirmation, SCRIPT_NAMES, popup_script_names, loopback_address_pending, review_outcome
from fixture_server import run_gate
from product_fixture import run_product
from settings_geometry import rect
from native_mvp_ui import keyboard_done_target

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

def visible_alerts(root):
    return [e for e in root.iter("XCUIElementTypeAlert") if e.get("visible")=="true"]

def exact_safari_click(xpath):
    require_safari()
    matches=elements(xpath)
    if len(matches)!=1:raise RuntimeError("Unique verified native button not found")
    click(matches[0])

def grant_local_permission(root):
    # Standing user approval 2026-12-05: all needed disposable iOS simulator
    # test permissions. Exact observed local scope is sufficient.
    tap_safari(one_day_permission_target(root))
    for i in range(4):
        time.sleep(1)
        observed=evidence("safari-local-permission-check-"+str(i),screenshot=(i==0))
        if not visible_alerts(observed):
            verify_loopback_address(observed)
            (pathlib.Path(os.environ["OUT"])/"result.txt").open("a").write("LOCAL_ONE_DAY_PERMISSION_ACTION=DISMISSED_VERIFIED\n")
            print("Authorized local site permission action complete; injection still requires proof",flush=True)
            return True
        one_day_permission_target(observed)
    exact_safari_click("//XCUIElementTypeAlert//XCUIElementTypeButton[@name='Allow for One Day' and @label='Allow for One Day']")
    observed=evidence("safari-local-permission-after-native-click")
    if visible_alerts(observed):raise RuntimeError("Local permission alert did not dismiss")
    verify_loopback_address(observed)
    (pathlib.Path(os.environ["OUT"])/"result.txt").open("a").write("LOCAL_ONE_DAY_PERMISSION_ACTION=DISMISSED_VERIFIED\n")
    return True

def open_review(root):
    if visible_alerts(root):return grant_local_permission(root)
    target=review_target(root)
    if target is None:return False
    tap_safari(target)
    native_fallback=False
    for i in range(4):
        time.sleep(2 if i==0 else 1)
        root=evidence("safari-permission-review-"+str(i),screenshot=(i==0 or i==3))
        outcome=review_outcome(root)
        if outcome=="exact-alert":return grant_local_permission(root)
        if outcome=="banner-present" and not native_fallback:
            # Native retry only if the very same verified banner is still visible.
            exact_safari_click("//XCUIElementTypeButton[@name='Userscripts-Debug, Additional Permissions Requested, Review']//XCUIElementTypeButton[@name='Review' and @label='Review']")
            native_fallback=True
    if outcome=="local-page-no-alert":
        print("Review banner disappeared without verified grant; use normal extension popup recovery",flush=True)
        return False
    raise RuntimeError("Review banner persisted without verified alert")

def close_known_tip(root):
    target=onboarding_close_target(root)
    if target is None:return root
    tap_safari(target)
    time.sleep(2)
    root=evidence("safari-after-onboarding")
    if onboarding_close_target(root) is None:return root
    # Actual artifact 15911870424: identical popover after coordinate tap.
    exact_safari_click("//XCUIElementTypePopover//XCUIElementTypeButton[@name='xmark.circle.fill' and @label='Close']")
    for i in range(3):
        time.sleep(1)
        root=evidence("safari-onboarding-native-close-"+str(i),screenshot=(i==0))
        if onboarding_close_target(root) is None:return root
    raise RuntimeError("Known onboarding popover did not close after verified native recovery")

def inspect_safari_permission(fixture,udid,open_url):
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
    if visible_alerts(root):
        granted=grant_local_permission(root)
    else:
        root=close_known_tip(root)
        verify_loopback_address(root)
        granted=open_review(root)
    if granted:
        initialize_popup(fixture,udid,open_url)
    else:
        print("No review banner observed; proceed to actual injection gate",flush=True)

def await_loopback_address(root,label):
    for i in range(6):
        if not loopback_address_pending(root):
            verify_loopback_address(root)
            return root
        if i==5:raise RuntimeError("Safari address remained unavailable after reader transition")
        time.sleep(1)
        root=evidence(label+"-address-wait-"+str(i),screenshot=False)
    raise RuntimeError("Safari address not verified")

def open_native_popup():
    require_safari()
    root=evidence("safari-before-popup")
    if popup_webview(root) is not None:return root
    if visible_alerts(root):
        open_review(root)
        root=evidence("safari-after-review-before-popup")
    root=await_loopback_address(root,"before-popup")
    # Refresh after a Review action even when no grant was observed; never
    # navigate using a stale pre-action tree.
    if review_target(root) is not None:
        open_review(root)
        root=await_loopback_address(evidence("safari-after-review-before-popup"),"after-review")
    tap_safari(page_menu_target(root))
    time.sleep(2)
    root=evidence("safari-page-menu")
    tap_safari(extension_menu_target(root))
    native_fallback=False
    for i in range(6):
        time.sleep(1)
        root=evidence("safari-userscripts-popup-"+str(i),screenshot=(i in (0,5)))
        if visible_alerts(root):
            grant_local_permission(root)
            continue
        if popup_webview(root) is not None:return root
        if not native_fallback and any(e.get("visible")=="true" and e.get("name")=="PageFormatMenu" for e in root.iter("XCUIElementTypeOther")):
            extension_menu_target(root)
            exact_safari_click("//XCUIElementTypeOther[@name='PageFormatMenu']//XCUIElementTypeCell[@name='Userscripts-Debug' and @label='Userscripts-Debug']")
            native_fallback=True
    raise RuntimeError("Native Userscripts popup not verified")

def close_popup(root):
    target=popup_done_target(root)
    tap_safari(target)
    time.sleep(1)
    root=evidence("safari-popup-closed")
    if popup_webview(root) is not None:
        popup_done_target(root)
        exact_safari_click("//XCUIElementTypeNavigationBar[@name='Userscripts-Debug']//XCUIElementTypeButton[@name='Done' and @label='Done']")
        root=evidence("safari-popup-closed-native")
    if popup_webview(root) is not None:raise RuntimeError("Userscripts popup failed to close")
    return await_loopback_address(root,"popup-closed")

def wait_popup_values(label,predicate,tries=6):
    for i in range(tries):
        time.sleep(1)
        root=evidence(label+"-"+str(i),screenshot=(i in (0,tries-1)))
        if visible_alerts(root):
            grant_local_permission(root)
            continue
        if predicate(root):return root
    raise RuntimeError("Expected popup state not observed: "+label)

def install_local_script(root,fixture,udid,open_url,key):
    index={"probe":0,"product":1}[key]
    name=SCRIPT_NAMES[index]
    grants=("GM.getValue","GM.setValue","GM.xmlHttpRequest") if key=="probe" else ("GM.setClipboard",)
    close_popup(root)
    reads=fixture.snapshot()["install_reads"].get(key,0)
    url="http://127.0.0.1:18765"+fixture.path("rh-install",key+".user.js")
    open_url(udid,url)
    deadline=time.monotonic()+30
    while fixture.snapshot()["install_reads"].get(key,0)<=reads:
        if time.monotonic()>=deadline:raise RuntimeError("No exact local script URL request")
        time.sleep(.5)
    root=open_native_popup()
    root=wait_popup_values("local-install-prompt-"+key,lambda r:bool(popup_values(r).intersection({"Tap to install","Tap to re-install"})))
    # The extension must refetch the same local script before exposing its install UI.
    if fixture.snapshot()["install_reads"].get(key,0)<reads+2:
        raise RuntimeError("No extension refetch of exact local install input")
    tap_safari(popup_button(root,("Tap to install","Tap to re-install")))
    root=wait_popup_values("local-install-metadata-"+key,lambda r:"Install Userscript" in popup_values(r))
    # The confirmation may scroll on an iPhone. Capture metadata in the first
    # view and only scroll the verified extension WebView for the final button.
    required={"Install Userscript",name,"http://127.0.0.1/*",*grants}
    for i in range(3):
        if required.issubset(popup_values(root)):
            try:
                target=install_confirmation(root,name,grants)
            except RuntimeError as exc:
                if "Expected unique popup button" not in str(exc):raise
            else:break
        views=elements("//XCUIElementTypeWebView[@name='Userscripts-Debug' and @label='Userscripts-Debug']")
        if len(views)!=1:raise RuntimeError("Unique popup WebView not verified for scroll")
        execute("mobile: swipe",{"direction":"up","elementId":views[0]})
        root=evidence("local-install-scroll-"+key+"-"+str(i))
    else:raise RuntimeError("Local install confirmation metadata/button not fully verified")
    require_safari()
    tap_safari(target)
    root=wait_popup_values("local-install-result-"+key,lambda r:"Tap to re-install" in popup_values(r) and "Install Userscript" not in popup_values(r))
    print("Native Userscripts install/reinstall completed:",key,flush=True)
    return root

def initialize_popup(fixture,udid,open_url):
    root=open_native_popup()
    root=wait_popup_values("local-popup-ready",lambda r:popup_loaded(r) or "No matched userscripts" in popup_values(r))
    if not popup_loaded(root):
        # Actual popup 15918322686: No matched userscripts, although the
        # original files were seeded. First read the native script inventory.
        tap_safari(popup_button(root,("Open save location",)))
        root=wait_popup_values("local-popup-inventory",lambda r:"All Userscripts" in popup_values(r))
        listed=popup_script_names(root)
        print("Native inventory contains expected scripts:",[n for n in SCRIPT_NAMES if n in listed],flush=True)
        tap_safari(popup_button(root,("Go back",)))
        root=wait_popup_values("local-popup-refreshed",lambda r:popup_loaded(r) or "No matched userscripts" in popup_values(r))
        if not popup_loaded(root):
            # Upstream saveFile rebuilds the manifest for ALL files. If
            # both already exist, reinstall one canonical file. Otherwise
            # install whichever is absent via the same trusted local URL.
            keys=[k for k,n in zip(("probe","product"),SCRIPT_NAMES) if n not in listed] or ["probe"]
            for key in keys:
                root=install_local_script(root,fixture,udid,open_url,key)
                # Observed 026: one native reinstall updated matches for both.
                if popup_loaded(root):break
            close_popup(root)
            open_url(udid,"http://127.0.0.1:18765/")
            time.sleep(2)
            root=open_native_popup()
            root=wait_popup_values("local-popup-matched",popup_loaded)
    if not popup_loaded(root):raise RuntimeError("Both local script matches not verified")
    print("Userscripts popup shows both installed fixture scripts",flush=True)
    (pathlib.Path(os.environ["OUT"])/"result.txt").open("a").write("USERSCRIPTS_POPUP_SCRIPTS=VISIBLE_VERIFIED\n")
    close_popup(root)
    return True

def diagnose_failed_gm(phase,report,fixture,udid,open_url):
    require_safari()
    root=evidence("safari-gm-failed-"+str(phase))
    open_review(root)
    return initialize_popup(fixture,udid,open_url)

def live_product(product,udid,out,open_url):
    def tap_reply(case):
        if execute("mobile: activeAppInfo",{}).get("bundleId")!="com.apple.mobilesafari":
            raise RuntimeError("Safari not foreground")
        root=await_loopback_address(evidence("product-"+case+"-before"),"product-"+case)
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

def live_native_mvp(udid,out):
    # Existing Safari session, after independent old product + transport gate.
    # New server is memory-only and serves no page-world copy of the script.
    work=out/"native-mvp"
    work.mkdir(exist_ok=False)
    log=(work/"server.log").open("w")
    proc=subprocess.Popen(["node","api/scripts/serve-ios-mvp-native.mjs",str(work)],stdout=log,stderr=subprocess.STDOUT)
    state_path=work/"mvp-native-evidence.json"
    def wait_state(predicate,timeout=30):
        deadline=time.monotonic()+timeout
        while time.monotonic()<deadline:
            if proc.poll() is not None:raise RuntimeError("Isolated MVP server exited")
            if state_path.is_file():
                data=json.loads(state_path.read_text())
                if data["errors"]:raise RuntimeError("Isolated MVP server reported error")
                if data.get("report",{} ) and data["report"]["submits"]!=0:raise RuntimeError("Unexpected native submit")
                if predicate(data):return data
            time.sleep(.5)
        raise RuntimeError("Native MVP server evidence not reached")
    verified_address=False
    def tap_action(label,prefix=False):
        nonlocal verified_address
        for attempt in range(8):
            require_safari()
            root=evidence("mvp-"+str(seq)+"-action",screenshot=False)
            # Actual artifact 15980364137/044: editor focus opens the
            # keyboard and hides Safari's address. Dismiss only the exact
            # native Done, then independently verify the address again.
            visible=[e for e in root.iter() if e.get("visible")=="true"]
            if visible_alerts(root):raise RuntimeError("Unexpected MVP alert")
            if verified_address and not any(e.tag=="XCUIElementTypeTextField" and e.get("name")=="TabBarItemTitle" for e in visible) and not any(e.tag=="XCUIElementTypeKeyboard" for e in visible):
                # Safari may still be restoring chrome after Done. Read-only
                # bounded wait; never click a product control without address.
                time.sleep(1)
                continue
            target=keyboard_done_target(root,verified_address)
            if target is not None:
                wait_state(lambda d:d["pageHits"]==1 and d.get("report") and d["report"]["hostCount"]==1)
                tap_safari(target)
                print("Native MVP keyboard dismissed; rechecking address",flush=True)
                time.sleep(1)
                continue
            verify_loopback_address(root)
            verified_address=True
            require_safari()
            visible=[e for e in root.iter() if e.get("visible")=="true"]
            if visible_alerts(root):raise RuntimeError("Unexpected MVP alert")
            documents=[e for e in visible if e.tag=="XCUIElementTypeOther" and e.get("name")==e.get("label")=="RH local MVP fixture"]
            if len(documents)!=1:raise RuntimeError("Native MVP fixture identity not verified")
            scope=documents[0]
            if label!="Reply":
                groups=[e for e in scope.iter("XCUIElementTypeOther") if e.get("visible")=="true" and e.get("name")==e.get("label")=="X Reply Helper 测试工具栏"]
                if len(groups)!=1:raise RuntimeError("Exact native MVP toolbar not verified")
                scope=groups[0]
            def matches(e):
                vals=[e.get(k) or "" for k in ("name","label")]
                return any(v.startswith(label) if prefix else v==label for v in vals)
            buttons=[e for e in scope.iter("XCUIElementTypeButton") if e.get("visible")=="true" and e.get("enabled")=="true" and matches(e)]
            if len(buttons)>1:raise RuntimeError("Ambiguous MVP action")
            if len(buttons)==1:
                x,y,w,h=rect(buttons[0])
                if min(x,y)<0 or w<=0 or h<=0:raise RuntimeError("Invalid MVP action geometry")
                tap_safari((x+w/2,y+h/2))
                return
            # Only scroll the already verified synthetic page.
            if attempt in (2,4):execute("mobile: swipe",{"direction":"up"})
            time.sleep(1)
        raise RuntimeError("Native MVP action not visible: "+label)
    try:
        start=wait_state(lambda d:bool(d.get("pageUrl")))
        url=start["pageUrl"]
        if not url.startswith("http://127.0.0.1:18765/rh-mvp/") or not url.endswith("/reply"):
            raise RuntimeError("Unexpected native MVP URL")
        from fixture_server import open_url
        open_url(udid,url)
        wait_state(lambda d:d["pageHits"]==1)
        tap_action("Reply")
        wait_state(lambda d:d.get("report") and d["report"]["state"]=="mvp-idle" and d["report"]["empty"])
        tap_action("绑定账号")
        wait_state(lambda d:d["issued"])
        # Synthetic website approval only after native bind request reached
        # the existing Worker handler. The web credential stays server-side.
        (work/"mvp-approve-local").touch(exist_ok=False)
        wait_state(lambda d:d["approved"])
        time.sleep(3.5)
        tap_action("检查授权")
        tap_action("确认账号")
        tap_action("生成 AI 回复")
        ready=wait_state(lambda d:d.get("report") and d["report"]["state"]=="candidates",timeout=45)
        if not ready["report"]["empty"] or ready["report"]["inputs"]!=0 or ready["balance"]!=199:
            raise RuntimeError("MVP candidates did not preserve empty editor / ACK settlement")
        tap_action("轻幽默 · [TEST DRAFT — DO NOT SEND] ",prefix=True)
        done=wait_state(lambda d:d.get("report") and d["report"]["state"]=="filled")
        r=done["report"]
        if not (r["correctDraft"] and r["inputs"]==1 and r["hostCount"]==1 and r["inline"] and r["submits"]==0 and done["balance"]==199):
            raise RuntimeError("Native MVP draft/geometry/settlement not verified")
        calls=done["calls"]
        posts=[c for c in calls if c["method"]=="POST"]
        if len([c for c in posts if c["path"]=="/v1/ios/ai/generate" and c["status"]==200])!=1 or len([c for c in posts if c["path"].endswith("/delivered") and c["status"]==200])!=1:
            raise RuntimeError("Expected one generation and ACK")
        if not all(c["origin"]=="http://127.0.0.1:18765" and not c["cookie"] and c["status"]<400 for c in calls):
            raise RuntimeError("Unexpected native MVP transport")
        evidence("native-mvp-filled")
        print("LIVE_NATIVE_MVP_PASS: actual Safari GM adapter + local Worker + candidate choice + one ACK, zero submits",flush=True)
        (out/"result.txt").open("a").write("MVP_NATIVE_INTEGRATION=PASS\n")
    finally:
        proc.terminate()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()
        log.close()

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
    stage="native-mvp"
    live_native_mvp(os.environ["SIMULATOR_UDID"],pathlib.Path(os.environ["OUT"]))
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
