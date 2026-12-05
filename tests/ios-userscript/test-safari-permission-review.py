import unittest
import xml.etree.ElementTree as ET
from safari_permission_review import review_target

# Mock accessibility tree based on observed screenshot, not a claimed real AX dump.
BASE='<root><XCUIElementTypeButton visible="true" name="127.0.0.1"/>{}</root>'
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
if __name__=="__main__": unittest.main()
