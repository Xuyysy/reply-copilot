"""Strict native UI classifiers for the authorized disposable simulator."""
from settings_geometry import rect

HOSTS={"127.0.0.1","127.0.0.1:18765","http://127.0.0.1:18765/","http://127.0.0.1:18765"}
TIP_TITLE="View Bookmarks, Share Menu, and Open Tabs"
def visible_nodes(root):
    visible=[e for e in root.iter() if e.get("visible")=="true"]
    if any(e.tag=="XCUIElementTypeAlert" for e in visible):
        raise RuntimeError("Unexpected alert: collect evidence, no authorization")
    return visible

def normalized(v):
    return (v or "").strip().strip("\u200e\u200f").strip()

def verify_loopback_address(root):
    fields=[e for e in visible_nodes(root) if e.tag=="XCUIElementTypeTextField"
            and e.get("name")=="TabBarItemTitle" and e.get("label")=="Address"]
    if len(fields)!=1 or normalized(fields[0].get("value")) not in HOSTS:
        raise RuntimeError("Exact loopback Safari address not verified")
    return True

def button_center(b):
    if b.get("enabled")!="true":
        raise RuntimeError("Target button disabled")
    x,y,w,h=rect(b)
    if x<0 or y<0:raise RuntimeError("Invalid button position")
    return x+w/2,y+h/2

def onboarding_close_target(root):
    visible=visible_nodes(root)
    tips=[e for e in visible if e.get("name")=="TipView"]
    if not tips:return None
    popovers=[e for e in visible if e.tag=="XCUIElementTypePopover"]
    if len(tips)!=1 or len(popovers)!=1 or tips[0] not in list(popovers[0].iter()):
        raise RuntimeError("Unknown Safari onboarding popover")
    tip=tips[0]
    if not any(e.get("visible")=="true" and e.get("label")==TIP_TITLE for e in tip.iter()):
        raise RuntimeError("Unknown Safari onboarding tip")
    # The real accessibility tree places Close inside this same native popover.
    buttons=[e for e in popovers[0].iter() if e.tag=="XCUIElementTypeButton"
             and e.get("visible")=="true" and e.get("name")=="xmark.circle.fill" and e.get("label")=="Close"]
    if len(buttons)!=1:raise RuntimeError("Ambiguous Safari onboarding Close")
    return button_center(buttons[0])

def page_menu_target(root):
    verify_loopback_address(root)
    buttons=[e for e in visible_nodes(root) if e.tag=="XCUIElementTypeButton"
             and e.get("name")=="PageFormatMenuButton" and e.get("label")=="Page Menu"]
    if len(buttons)!=1:raise RuntimeError("Exact Safari Page Menu not verified")
    return button_center(buttons[0])

def review_target(root):
    verify_loopback_address(root)
    visible=visible_nodes(root)
    values={normalized(v) for e in visible for k in ("name","label","value") if (v:=e.get(k))}
    banner=any("Additional Permissions Requested" in v for v in values)
    buttons=[e for e in visible if e.tag=="XCUIElementTypeButton"
             and "Review" in (e.get("name"),e.get("label"))]
    if not banner and not buttons:
        return None
    if not banner or not any("Userscripts-Debug" in v for v in values) or len(buttons)!=1:
        raise RuntimeError("Ambiguous Userscripts permission banner")
    return button_center(buttons[0])

LOCAL_PERMISSION_TITLE="“Userscripts-Debug” would like to access 127.0.0.1."
LOCAL_PERMISSION_DESCRIPTION="This extension will be able to read and alter webpages and see your browsing history on this website. This could include sensitive information, including passwords, phone numbers, and credit cards."

def one_day_permission_target(root):
    """Read-only classification of the exact observed site-only prompt.
    This function NEVER invokes a UI action. A matching prompt is not a grant.
    """
    alerts=[e for e in root.iter("XCUIElementTypeAlert") if e.get("visible")=="true"]
    if len(alerts)!=1:raise RuntimeError("Expected unique visible site permission alert")
    alert=alerts[0]
    if alert.get("name")!=LOCAL_PERMISSION_TITLE or alert.get("label")!=LOCAL_PERMISSION_TITLE:
        raise RuntimeError("Unexpected extension or permission scope")
    nodes=[e for e in alert.iter() if e.get("visible")=="true"]
    if not any(e.tag=="XCUIElementTypeStaticText" and e.get("label")==LOCAL_PERMISSION_DESCRIPTION for e in nodes):
        raise RuntimeError("Unexpected permission description")
    buttons=[e for e in nodes if e.tag=="XCUIElementTypeButton"]
    if len(buttons)!=3 or {e.get("label") for e in buttons}!={"Allow for One Day","Always Allow…","Don’t Allow"}:
        raise RuntimeError("Unexpected permission choices")
    targets=[e for e in buttons if e.get("name")==e.get("label")=="Allow for One Day"]
    if len(targets)!=1:raise RuntimeError("Unique temporary local permission option not verified")
    return button_center(targets[0])


def extension_menu_target(root):
    visible=visible_nodes(root)
    parents={child:parent for parent in root.iter() for child in parent}
    matches=[]
    for e in visible:
        if e.tag not in ("XCUIElementTypeButton","XCUIElementTypeCell","XCUIElementTypeMenuItem"):
            continue
        if not {"Userscripts-Debug","Userscripts"}.intersection({e.get("name"),e.get("label")}):
            continue
        lineage=[]
        p=parents.get(e)
        while p is not None:
            lineage.append(p)
            p=parents.get(p)
        if any(p.tag=="XCUIElementTypeWebView" for p in lineage):continue
        # iOS 26.5 actual artifact 15917860793: PageFormatMenu is
        # XCUIElementTypeOther, with CollectionView -> Cell, not Popover.
        page_menus=[p for p in lineage if p.tag=="XCUIElementTypeOther"
                    and p.get("name")=="PageFormatMenu" and p.get("visible")=="true"]
        if page_menus:
            if len(page_menus)!=1 or e.tag!="XCUIElementTypeCell" or e.get("name")!=e.get("label") or e.get("name") not in ("Userscripts-Debug","Userscripts"):
                continue
            if not any(p.tag=="XCUIElementTypeCollectionView" and p.get("visible")=="true" for p in lineage[:lineage.index(page_menus[0])]):
                continue
            if not any(p.tag=="XCUIElementTypeStaticText" and p.get("visible")=="true" and p.get("name")==p.get("label")==e.get("name") for p in e.iter()):
                continue
            if e.get("accessible")!="true":
                continue
            x,y,w,h=rect(e)
            mx,my,mw,mh=rect(page_menus[0])
            if not (mx<=x and my<=y and x+w<=mx+mw and y+h<=my+mh):
                continue
        elif not any(p.tag in ("XCUIElementTypePopover","XCUIElementTypeMenu","XCUIElementTypeSheet") and p.get("visible")=="true" for p in lineage):
            continue
        matches.append(e)
    if len(matches)!=1:raise RuntimeError("Unique native Userscripts popup entry not verified")
    return button_center(matches[0])

def popup_loaded(root):
    values={normalized(e.get(k)) for e in visible_nodes(root) for k in ("name","label","value")}
    return {"Reply Helper isolated simulator GM probe","Reply Helper LOCAL Safari fixture ONLY"}.issubset(values)
