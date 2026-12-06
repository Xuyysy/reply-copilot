import unittest
import xml.etree.ElementTree as ET
from native_mvp_ui import keyboard_done_target
from safari_permission_review import review_target, onboarding_close_target, verify_loopback_address, page_menu_target, one_day_permission_target, LOCAL_PERMISSION_TITLE, LOCAL_PERMISSION_DESCRIPTION, extension_menu_target, popup_loaded, popup_webview, popup_values, popup_button, popup_done_target, install_confirmation, popup_script_names, loopback_address_pending, review_outcome

# Mock accessibility tree based on observed screenshot, not a claimed real AX dump.
BASE='<root><XCUIElementTypeTextField visible="true" name="TabBarItemTitle" label="Address" value="127.0.0.1"/>{}</root>'
BANNER='<XCUIElementTypeStaticText visible="true" label="Userscripts-Debug"/><XCUIElementTypeStaticText visible="true" label="Additional Permissions Requested"/>'
BUTTON='<XCUIElementTypeButton visible="true" enabled="true" name="Review" x="270" y="70" width="80" height="30"/>'
def tree(content): return ET.fromstring(BASE.format(content))

class ReviewTests(unittest.TestCase):
    def test_exact_review(self): self.assertEqual(review_target(tree(BANNER+BUTTON)),(310,85))
    def test_no_banner(self): self.assertIsNone(review_target(tree('')))
    def test_wrong_extension(self):
        with self.assertRaises(RuntimeError): review_target(tree(BANNER.replace("Userscripts-Debug","Other")+BUTTON))
    def test_ambiguous_button(self):
        with self.assertRaises(RuntimeError): review_target(tree(BANNER+BUTTON*2))
    def test_wrong_host(self):
        with self.assertRaises(RuntimeError): review_target(ET.fromstring(BASE.format(BANNER+BUTTON).replace("127.0.0.1","example.org")))
    def test_hidden_button(self):
        with self.assertRaises(RuntimeError): review_target(tree(BANNER+BUTTON.replace('visible="true"','visible="false"')))
    def test_disabled_button(self):
        with self.assertRaises(RuntimeError): review_target(tree(BANNER+BUTTON.replace('enabled="true"','enabled="false"')))
    def test_alert(self):
        with self.assertRaises(RuntimeError): review_target(tree(BANNER+BUTTON+'<XCUIElementTypeAlert visible="true"/>'))
    def test_no_banner_review_is_ambiguous(self):
        with self.assertRaises(RuntimeError): review_target(tree(BUTTON))
    def test_combined_banner(self):
        self.assertEqual(review_target(tree('<XCUIElementTypeStaticText visible="true" label="Userscripts-Debug, Additional Permissions Requested"/>'+BUTTON)),(310,85))

# Sanitized structural subset of actual artifact 15908916950 / 008-safari-permission-before.xml.
TIP='<XCUIElementTypePopover visible="true"><XCUIElementTypeOther name="TipView" visible="true"><XCUIElementTypeStaticText visible="true" label="View Bookmarks, Share Menu, and Open Tabs"/></XCUIElementTypeOther><XCUIElementTypeButton visible="true" enabled="true" name="xmark.circle.fill" label="Close" x="351" y="607" width="27" height="26"/></XCUIElementTypePopover>'
MENU='<XCUIElementTypeButton visible="true" enabled="true" name="PageFormatMenuButton" label="Page Menu" x="94" y="796" width="40" height="40"/>'
class OnboardingTests(unittest.TestCase):
    def test_observed_tip(self):self.assertEqual(onboarding_close_target(tree(TIP)),(364.5,620))
    def test_no_tip(self):self.assertIsNone(onboarding_close_target(tree("")))
    def test_wrong_tip_rejected(self):
        with self.assertRaises(RuntimeError):onboarding_close_target(tree(TIP.replace("View Bookmarks, Share Menu, and Open Tabs","Permission prompt")))
    def test_close_outside_popover_rejected(self):
        with self.assertRaises(RuntimeError):onboarding_close_target(tree(TIP.replace('<XCUIElementTypeButton','</XCUIElementTypePopover><XCUIElementTypeButton').replace('/></XCUIElementTypePopover>','/>')))
    def test_hidden_address_rejected(self):
        with self.assertRaises(RuntimeError):verify_loopback_address(ET.fromstring(BASE.format("").replace('visible="true"','visible="false"')))
    def test_actual_lrm_address(self):self.assertTrue(verify_loopback_address(ET.fromstring(BASE.format("").replace("127.0.0.1","\u200e127.0.0.1"))))
    def test_fake_page_text_is_not_address(self):
        with self.assertRaises(RuntimeError):verify_loopback_address(ET.fromstring('<root><XCUIElementTypeStaticText visible="true" label="127.0.0.1"/></root>'))
    def test_wrong_port(self):
        with self.assertRaises(RuntimeError):verify_loopback_address(ET.fromstring(BASE.format("").replace("127.0.0.1","127.0.0.1:8888")))
    def test_page_menu(self):self.assertEqual(page_menu_target(tree(MENU)),(114,816))
    def test_duplicate_menu(self):
        with self.assertRaises(RuntimeError):page_menu_target(tree(MENU+MENU))

# Sanitized structure from artifact 15910715915 / 011-safari-permission-review.xml.
def permission_xml():
    return ET.fromstring(f'''<root><XCUIElementTypeAlert visible="true" name="{LOCAL_PERMISSION_TITLE}" label="{LOCAL_PERMISSION_TITLE}">
    <XCUIElementTypeStaticText visible="true" label="{LOCAL_PERMISSION_DESCRIPTION}"/>
    <XCUIElementTypeButton visible="true" enabled="true" name="Allow for One Day" label="Allow for One Day" x="57" y="468" width="288" height="48"/>
    <XCUIElementTypeButton visible="true" enabled="true" name="Always Allow…" label="Always Allow…"/>
    <XCUIElementTypeButton visible="true" enabled="true" name="Don’t Allow" label="Don’t Allow"/>
    </XCUIElementTypeAlert></root>''')
class ScopedPermissionTests(unittest.TestCase):
    def test_exact_local_one_day_option(self):
        self.assertEqual(one_day_permission_target(permission_xml()),(201,492))
    def test_wrong_host_rejected(self):
        root=permission_xml();a=next(root.iter("XCUIElementTypeAlert"));a.set("name",LOCAL_PERMISSION_TITLE.replace("127.0.0.1","x.com"));a.set("label",a.get("name"))
        with self.assertRaises(RuntimeError):one_day_permission_target(root)
    def test_wrong_extension_rejected(self):
        root=permission_xml();a=next(root.iter("XCUIElementTypeAlert"));a.set("name",LOCAL_PERMISSION_TITLE.replace("Userscripts-Debug","Other"));a.set("label",a.get("name"))
        with self.assertRaises(RuntimeError):one_day_permission_target(root)
    def test_duplicate_alert_rejected(self):
        root=permission_xml();root.append(permission_xml()[0])
        with self.assertRaises(RuntimeError):one_day_permission_target(root)
    def test_altered_choices_rejected(self):
        root=permission_xml();b=next(root.iter("XCUIElementTypeButton"));b.set("label","Allow All Websites")
        with self.assertRaises(RuntimeError):one_day_permission_target(root)
    def test_disabled_one_day_rejected(self):
        root=permission_xml();next(root.iter("XCUIElementTypeButton")).set("enabled","false")
        with self.assertRaises(RuntimeError):one_day_permission_target(root)
    def test_wrong_description_rejected(self):
        root=permission_xml();next(root.iter("XCUIElementTypeStaticText")).set("label","All Websites")
        with self.assertRaises(RuntimeError):one_day_permission_target(root)

class PopupTests(unittest.TestCase):
    def test_exact_native_menu(self):
        root=ET.fromstring('<root><XCUIElementTypePopover visible="true"><XCUIElementTypeButton name="Userscripts-Debug" enabled="true" visible="true" x="20" y="40" width="120" height="44"/></XCUIElementTypePopover></root>')
        self.assertEqual(extension_menu_target(root),(80,62))
    def test_page_content_not_menu(self):
        root=ET.fromstring('<root><XCUIElementTypeWebView visible="true"><XCUIElementTypeButton name="Userscripts-Debug" enabled="true" visible="true" x="20" y="40" width="120" height="44"/></XCUIElementTypeWebView></root>')
        with self.assertRaises(RuntimeError):extension_menu_target(root)
    def test_duplicate_native_menu(self):
        root=ET.fromstring('<root><XCUIElementTypePopover visible="true"><XCUIElementTypeButton name="Userscripts-Debug" enabled="true" visible="true" x="20" y="40" width="120" height="44"/><XCUIElementTypeButton name="Userscripts" enabled="true" visible="true" x="20" y="90" width="120" height="44"/></XCUIElementTypePopover></root>')
        with self.assertRaises(RuntimeError):extension_menu_target(root)
    def test_both_popup_scripts_required(self):
        r=popup_fixture(actual_script_rows())
        self.assertTrue(popup_loaded(r));list(r.iter("XCUIElementTypeButton"))[-1].set("visible","false");self.assertFalse(popup_loaded(r))

# Structural subset of actual artifact 15917860793, 014-safari-page-menu.xml.
ACTUAL_CELL='<XCUIElementTypeCell name="Userscripts-Debug" label="Userscripts-Debug" enabled="true" visible="true" accessible="true" x="23" y="739" width="356" height="51"><XCUIElementTypeOther><XCUIElementTypeStaticText name="Userscripts-Debug" label="Userscripts-Debug" visible="true"/></XCUIElementTypeOther></XCUIElementTypeCell>'
ACTUAL_MENU='<XCUIElementTypeOther name="PageFormatMenu" visible="true" x="8" y="351" width="386" height="515"><XCUIElementTypeCollectionView visible="true"><XCUIElementTypeCell name="ConsentCard" visible="true"><XCUIElementTypeButton name="NotNowButton" label="Not Now" visible="true"/></XCUIElementTypeCell>{}</XCUIElementTypeCollectionView></XCUIElementTypeOther>'
def actual_menu(cells=ACTUAL_CELL):return ET.fromstring('<root>'+ACTUAL_MENU.format(cells)+'</root>')
class ObservedPageFormatMenuTests(unittest.TestCase):
    def test_actual_native_cell(self):self.assertEqual(extension_menu_target(actual_menu()),(201,764.5))
    def test_duplicate_cell(self):
        with self.assertRaises(RuntimeError):extension_menu_target(actual_menu(ACTUAL_CELL*2))
    def test_hidden_or_disabled_cell(self):
        for old,new in [('visible="true"','visible="false"'),('enabled="true"','enabled="false"')]:
            with self.subTest(old=old), self.assertRaises(RuntimeError):
                extension_menu_target(actual_menu(ACTUAL_CELL.replace(old,new,1)))
    def test_wrong_cell_identity(self):
        with self.assertRaises(RuntimeError):extension_menu_target(actual_menu(ACTUAL_CELL.replace('name="Userscripts-Debug"','name="Other"',1)))
    def test_missing_nested_label(self):
        with self.assertRaises(RuntimeError):extension_menu_target(actual_menu(ACTUAL_CELL.replace('label="Userscripts-Debug" visible','label="Other" visible')))
    def test_cell_outside_menu(self):
        with self.assertRaises(RuntimeError):extension_menu_target(actual_menu(ACTUAL_CELL.replace('y="739"','y="900"')))
    def test_hidden_collection(self):
        root=actual_menu();next(root.iter("XCUIElementTypeCollectionView")).set("visible","false")
        with self.assertRaises(RuntimeError):extension_menu_target(root)
    def test_fake_page_menu_in_webview(self):
        root=ET.fromstring('<root><XCUIElementTypeWebView>'+ACTUAL_MENU.format(ACTUAL_CELL)+'</XCUIElementTypeWebView></root>')
        with self.assertRaises(RuntimeError):extension_menu_target(root)

def popup_fixture(body):
    return ET.fromstring('<root><XCUIElementTypeNavigationBar name="Userscripts-Debug" visible="true"><XCUIElementTypeButton name="Done" label="Done" enabled="true" visible="true" x="340" y="434" width="35" height="35"/></XCUIElementTypeNavigationBar><XCUIElementTypeWebView name="Userscripts-Debug" label="Userscripts-Debug" visible="true"><XCUIElementTypeOther name="Userscripts popup" label="Userscripts popup" visible="true">'+body+'</XCUIElementTypeOther></XCUIElementTypeWebView></root>')
def popup_text(value):return '<XCUIElementTypeStaticText label="'+value+'" visible="true"/>'
def popup_btn(value):return '<XCUIElementTypeButton name="'+value+'" label="'+value+'" enabled="true" visible="true" x="20" y="620" width="100" height="40"/>'
class LocalInstallTests(unittest.TestCase):
    def test_observed_empty_popup(self):
        root=popup_fixture(popup_text("No matched userscripts")+popup_btn("Open save location"))
        self.assertIsNotNone(popup_webview(root));self.assertFalse(popup_loaded(root));self.assertIn("No matched userscripts",popup_values(root))
        self.assertEqual(popup_button(root,("Open save location",)),(70,640))
        self.assertEqual(popup_done_target(root),(357.5,451.5))
    def test_page_text_not_popup(self):
        root=ET.fromstring('<root>'+popup_text("Reply Helper isolated simulator GM probe")+popup_text("Reply Helper LOCAL Safari fixture ONLY")+'</root>')
        self.assertFalse(popup_loaded(root));self.assertIsNone(popup_webview(root))
    def install_root(self,extra=""):
        return popup_fixture(''.join(popup_text(t) for t in ("Install Userscript","Reply Helper LOCAL Safari fixture ONLY","http://127.0.0.1/*","GM.setClipboard"))+popup_btn("Install")+extra)
    def test_install_exact_scope(self):
        self.assertEqual(install_confirmation(self.install_root(),"Reply Helper LOCAL Safari fixture ONLY",("GM.setClipboard",)),(70,640))
    def test_reject_additional_host(self):
        with self.assertRaises(RuntimeError):install_confirmation(self.install_root(popup_text("https://x.com/*")),"Reply Helper LOCAL Safari fixture ONLY",("GM.setClipboard",))
    def test_reject_additional_grant(self):
        with self.assertRaises(RuntimeError):install_confirmation(self.install_root(popup_text("GM.xmlHttpRequest")),"Reply Helper LOCAL Safari fixture ONLY",("GM.setClipboard",))
    def test_reject_wrong_script(self):
        with self.assertRaises(RuntimeError):install_confirmation(self.install_root(),"Reply Helper isolated simulator GM probe",("GM.setClipboard",))
    def test_reject_duplicate_button(self):
        with self.assertRaises(RuntimeError):install_confirmation(self.install_root(popup_btn("Install")),"Reply Helper LOCAL Safari fixture ONLY",("GM.setClipboard",))

def actual_script_rows():
    return ''.join(popup_btn(n+" js").replace('enabled="true"','enabled="true" accessible="true"') for n in ("Reply Helper isolated simulator GM probe","Reply Helper LOCAL Safari fixture ONLY"))
class ActualScriptRowsTests(unittest.TestCase):
    def test_actual_inventory_names_but_not_matches(self):
        root=popup_fixture(popup_text("All Userscripts")+actual_script_rows())
        self.assertEqual(popup_script_names(root),{"Reply Helper isolated simulator GM probe","Reply Helper LOCAL Safari fixture ONLY"})
        self.assertFalse(popup_loaded(root))
    def test_actual_installed_matches(self):
        self.assertTrue(popup_loaded(popup_fixture(popup_text("Installed")+actual_script_rows())))
    def test_plain_metadata_text_not_match(self):
        self.assertFalse(popup_loaded(popup_fixture(popup_text("Reply Helper isolated simulator GM probe")+popup_text("Reply Helper LOCAL Safari fixture ONLY"))))
    def test_duplicate_actual_row_rejected(self):
        with self.assertRaises(RuntimeError):popup_loaded(popup_fixture(actual_script_rows()*2))
    def test_inaccessible_row_not_counted(self):
        self.assertFalse(popup_loaded(popup_fixture(actual_script_rows().replace('accessible="true"','accessible="false"',1))))
    def test_reader_transition_only(self):
        r=ET.fromstring('<root><XCUIElementTypeButton name="ReaderButton" label="Page Menu" visible="true"/></root>')
        self.assertTrue(loopback_address_pending(r))
        with self.assertRaises(RuntimeError):verify_loopback_address(r)
    def test_wrong_visible_host_not_pending(self):
        r=ET.fromstring('<root><XCUIElementTypeButton name="ReaderButton" label="Page Menu" visible="true"/><XCUIElementTypeTextField name="TabBarItemTitle" label="Address" value="x.com" visible="true"/></root>')
        self.assertFalse(loopback_address_pending(r))
        with self.assertRaises(RuntimeError):verify_loopback_address(r)

class ReviewOutcomeTests(unittest.TestCase):
    def test_actual_disappeared_banner_is_not_grant(self):
        self.assertEqual(review_outcome(tree(MENU)),"local-page-no-alert")
    def test_same_banner_remains(self):
        self.assertEqual(review_outcome(tree(BANNER+BUTTON+MENU)),"banner-present")
    def test_unknown_alert_hard_stop(self):
        with self.assertRaises(RuntimeError):review_outcome(tree(MENU+'<XCUIElementTypeAlert visible="true" name="Other"/>'))
    def test_wrong_host_hard_stop(self):
        with self.assertRaises(RuntimeError):review_outcome(ET.fromstring(BASE.format(MENU).replace("127.0.0.1","example.org")))
    def test_no_verified_menu_hard_stop(self):
        with self.assertRaises(RuntimeError):review_outcome(tree(""))

# Structural subset of real artifact 15980364137/044-mvp-43-action.xml.
NATIVE_KEYBOARD='''<root><XCUIElementTypeApplication visible="true" bundleId="com.apple.mobilesafari">
<XCUIElementTypeWebView visible="true"><XCUIElementTypeOther visible="true" name="RH local MVP fixture" label="RH local MVP fixture">
<XCUIElementTypeTextView visible="true" name="Post your reply" label="Post your reply"/>
<XCUIElementTypeButton visible="true" enabled="true" name="绑定账号" label="绑定账号"/>
</XCUIElementTypeOther></XCUIElementTypeWebView>
<XCUIElementTypeToolbar visible="true" name="Toolbar" label="Toolbar" x="0" y="508" width="402" height="48">
<XCUIElementTypeButton visible="true" enabled="false" name="Previous" label="Previous"/>
<XCUIElementTypeButton visible="true" enabled="false" name="Next" label="Next"/>
<XCUIElementTypeButton visible="true" enabled="true" name="Done" label="Done" x="341" y="513" width="40" height="38"/>
</XCUIElementTypeToolbar><XCUIElementTypeKeyboard visible="true" x="0" y="583" width="402" height="233"/>
</XCUIElementTypeApplication></root>'''
class NativeMvpKeyboardTests(unittest.TestCase):
    def test_observed_keyboard(self):
        self.assertEqual(keyboard_done_target(ET.fromstring(NATIVE_KEYBOARD),True),(361,532))
    def test_requires_prior_address(self):
        with self.assertRaises(RuntimeError):keyboard_done_target(ET.fromstring(NATIVE_KEYBOARD),False)
    def test_wrong_document(self):
        with self.assertRaises(RuntimeError):keyboard_done_target(ET.fromstring(NATIVE_KEYBOARD.replace("RH local MVP fixture","Other")),True)
    def test_wrong_keyboard_button(self):
        with self.assertRaises(RuntimeError):keyboard_done_target(ET.fromstring(NATIVE_KEYBOARD.replace('name="Done" label="Done"','name="Post" label="Post"')),True)
    def test_visible_address_requires_exact_host(self):
        self.assertIsNone(keyboard_done_target(tree(""),False))
        with self.assertRaises(RuntimeError):keyboard_done_target(ET.fromstring(BASE.format("").replace("127.0.0.1","example.org")),True)
    def test_alert_fails_closed(self):
        with self.assertRaises(RuntimeError):keyboard_done_target(ET.fromstring(NATIVE_KEYBOARD.replace("</root>",'<XCUIElementTypeAlert visible="true"/></root>')),True)
    def test_duplicate_native_done_rejected(self):
        with self.assertRaises(RuntimeError):keyboard_done_target(ET.fromstring(NATIVE_KEYBOARD.replace("</XCUIElementTypeToolbar>",'<XCUIElementTypeButton visible="true" enabled="true" name="Done" label="Done"/></XCUIElementTypeToolbar>')),True)

if __name__=="__main__": unittest.main()
