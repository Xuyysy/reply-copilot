"""Read-only recovery after actual WDA source timeout; never replay a UI action."""
import time
import xml.etree.ElementTree as ET

def read_source(call, sleep=time.sleep):
    try:
        source=call("GET","/source",timeout=90)
    except TimeoutError:
        print("SOURCE_READ_TIMEOUT: one read-only recovery; no click replay",flush=True)
        sleep(2)
        source=call("GET","/source",timeout=120)
    return ET.fromstring(source)

def navigation_title(root):
    if any(e.get("visible")=="true" for e in root.iter("XCUIElementTypeAlert")):
        raise RuntimeError("Unexpected system alert; no automatic acceptance")
    bars=[e for e in root.iter("XCUIElementTypeNavigationBar") if e.get("visible")=="true"]
    if len(bars)!=1:
        raise RuntimeError("Expected unique visible navigation bar")
    title=bars[0].get("name") or bars[0].get("label")
    if not title:
        raise RuntimeError("Missing visible navigation title")
    return title
