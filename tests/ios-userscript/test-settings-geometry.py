import unittest
import xml.etree.ElementTree as ET
from settings_geometry import find_toggle

def tree(state="0", inner_x="305", extra="", child_value=None, title="Userscripts-Debug"):
    val=state if child_value is None else child_value
    return ET.fromstring(f"""<App><XCUIElementTypeNavigationBar name="{title}" visible="true"/>
    <XCUIElementTypeSwitch name="Allow Extension" label="Allow Extension" visible="true" enabled="true" value="{state}" x="36" y="383" width="330" height="28">
    <XCUIElementTypeButton name="Allow Extension"/>
    <XCUIElementTypeSwitch value="{val}" visible="true" enabled="true" x="{inner_x}" y="382" width="63" height="29"/>
    {extra}</XCUIElementTypeSwitch></App>""")
class GeometryTests(unittest.TestCase):
    def test_exact_observed_geometry(self):
        self.assertEqual(find_toggle(tree()),(False,(336.5,396.5)))
    def test_on(self):
        self.assertTrue(find_toggle(tree("1"))[0])
    def test_wrong_page(self):
        with self.assertRaises(RuntimeError): find_toggle(tree(title="Safari"))
    def test_inconsistent_state(self):
        with self.assertRaises(RuntimeError): find_toggle(tree(child_value="1"))
    def test_wrong_region(self):
        with self.assertRaises(RuntimeError): find_toggle(tree(inner_x="45"))
    def test_ambiguous(self):
        with self.assertRaises(RuntimeError): find_toggle(tree(extra="<XCUIElementTypeSwitch/>"))
    def test_alert(self):
        root=tree()
        ET.SubElement(root,"XCUIElementTypeAlert",visible="true")
        with self.assertRaises(RuntimeError): find_toggle(root)
if __name__=="__main__": unittest.main()
