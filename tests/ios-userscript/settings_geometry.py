"""Identify the actual nested toggle in an observed iOS Settings accessibility tree."""
import math
NAMES = ("Userscripts-Debug", "Userscripts-D", "Userscripts Debug", "Userscripts")
def on_screen(root):
    if any(e.get("visible")=="true" for e in root.iter("XCUIElementTypeAlert")):
        raise RuntimeError("Unexpected system alert; refusing toggle")
    titles=[e for e in root.iter("XCUIElementTypeNavigationBar")
            if e.get("visible")=="true" and (e.get("name") in NAMES or e.get("label") in NAMES)]
    if len(titles)!=1:
        raise RuntimeError("Extension screen identity not verified")
def rect(e):
    r=tuple(float(e.get(k,"nan")) for k in ("x","y","width","height"))
    if not all(math.isfinite(v) for v in r) or min(r[2:])<=0:
        raise RuntimeError("Invalid toggle geometry")
    return r
def find_toggle(root):
    on_screen(root)
    parents=[e for e in root.iter("XCUIElementTypeSwitch")
             if e.get("name")=="Allow Extension" or e.get("label")=="Allow Extension"]
    if len(parents)!=1:
        raise RuntimeError("Ambiguous Allow Extension parent")
    parent=parents[0]
    children=list(parent.iter("XCUIElementTypeSwitch"))[1:]
    if len(children)!=1:
        raise RuntimeError("Expected one nested physical switch; refusing guessed coordinate")
    child=children[0]
    if any(e.get("visible")!="true" or e.get("enabled")!="true" for e in (parent,child)):
        raise RuntimeError("Switch is not visible and enabled")
    if child.get("name") or child.get("label"):
        raise RuntimeError("Unexpected labeled nested switch")
    state=parent.get("value")
    if state not in ("0","1") or child.get("value")!=state:
        raise RuntimeError("Inconsistent switch state")
    px,py,pw,ph=rect(parent)
    x,y,w,h=rect(child)
    cx,cy=x+w/2,y+h/2
    if not (0<w<pw/2 and x>=px+pw/2 and px<=cx<=px+pw and py<=cy<=py+ph):
        raise RuntimeError("Nested switch is not in expected right-hand region")
    return state=="1",(cx,cy)
