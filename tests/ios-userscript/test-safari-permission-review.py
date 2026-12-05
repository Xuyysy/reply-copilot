import unittest
import xml.etree.ElementTree as ET
from safari_permission_review import review_target, onboarding_close_target, verify_loopback_address, page_menu_target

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
if __name__=="__main__": unittest.main()
