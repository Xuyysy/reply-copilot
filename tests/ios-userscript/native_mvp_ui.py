"""Native MVP keyboard recovery, derived from actual Safari artifact 15980364137."""
from settings_geometry import rect
from safari_permission_review import verify_loopback_address, visible_nodes

TITLE="RH local MVP fixture"

def keyboard_done_target(root,previously_verified):
    """Only dismiss the exact native keyboard toolbar on our verified fixture.
    This is NOT permission to skip the address check before product actions.
    """
    visible=visible_nodes(root)
    if any(e.tag=="XCUIElementTypeTextField" and e.get("name")=="TabBarItemTitle" for e in visible):
        verify_loopback_address(root)
        return None
    if not previously_verified:
        raise RuntimeError("No prior verified local MVP address")
    apps=[e for e in visible if e.tag=="XCUIElementTypeApplication" and e.get("bundleId")=="com.apple.mobilesafari"]
    if len(apps)!=1:raise RuntimeError("Native Safari identity not verified")
    document=[e for e in visible if e.tag=="XCUIElementTypeOther" and e.get("name")==e.get("label")==TITLE]
    if len(document)!=1:raise RuntimeError("Exact local MVP document not verified")
    editors=[e for e in document[0].iter("XCUIElementTypeTextView") if e.get("visible")=="true" and e.get("name")==e.get("label")=="Post your reply"]
    if len(editors)!=1:raise RuntimeError("Exact native reply editor not verified")
    keyboards=[e for e in visible if e.tag=="XCUIElementTypeKeyboard"]
    toolbars=[e for e in visible if e.tag=="XCUIElementTypeToolbar" and e.get("name")==e.get("label")=="Toolbar"]
    if len(keyboards)!=1 or len(toolbars)!=1:raise RuntimeError("Exact native keyboard toolbar not verified")
    toolbar=toolbars[0]
    if any(toolbar in list(w.iter()) for w in visible if w.tag=="XCUIElementTypeWebView"):
        raise RuntimeError("Page toolbar is not native keyboard")
    def buttons(label):
        return [e for e in toolbar.iter("XCUIElementTypeButton") if e.get("visible")=="true" and e.get("name")==e.get("label")==label]
    if any(len(buttons(label))!=1 for label in ("Previous","Next","Done")):
        raise RuntimeError("Unexpected keyboard accessory controls")
    done=buttons("Done")[0]
    if done.get("enabled")!="true":raise RuntimeError("Keyboard Done disabled")
    x,y,w,h=rect(done);tx,ty,tw,th=rect(toolbar);kx,ky,kw,kh=rect(keyboards[0])
    if min(x,y,tx,ty,kx,ky)<0 or min(w,h,tw,th,kw,kh)<=0 or x<tx or y<ty or x+w>tx+tw or y+h>ty+th or ty+th>ky or ky-(ty+th)>80:
        raise RuntimeError("Unexpected keyboard Done geometry")
    return x+w/2,y+h/2
