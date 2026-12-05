"""Recognize the actual Safari permissions banner; review only, never grant."""
from settings_geometry import rect

def review_target(root):
    visible=[e for e in root.iter() if e.get("visible")=="true"]
    if any(e.tag=="XCUIElementTypeAlert" for e in visible):
        raise RuntimeError("Unexpected alert: collect evidence, no authorization")
    values={v.strip() for e in visible for k in ("name","label","value") if (v:=e.get(k))}
    if not values.intersection({"127.0.0.1","127.0.0.1:18765","http://127.0.0.1:18765/","http://127.0.0.1:18765"}):
        raise RuntimeError("Exact loopback Safari address not verified")
    banner=any("Additional Permissions Requested" in v for v in values)
    buttons=[e for e in visible if e.tag=="XCUIElementTypeButton"
             and "Review" in (e.get("name"),e.get("label"))]
    if not banner and not buttons:
        return None
    if not banner or not any("Userscripts-Debug" in v for v in values) or len(buttons)!=1:
        raise RuntimeError("Ambiguous Userscripts permission banner")
    b=buttons[0]
    if b.get("enabled")!="true":
        raise RuntimeError("Review button disabled")
    x,y,w,h=rect(b)
    if x<0 or y<0:
        raise RuntimeError("Invalid Review position")
    return x+w/2,y+h/2
