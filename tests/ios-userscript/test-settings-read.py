import unittest
import xml.etree.ElementTree as ET
from settings_read import read_source,navigation_title
class ReadTests(unittest.TestCase):
    def test_success_once(self):
        calls=[]
        def call(*args,**kw):
            calls.append((args,kw));return '<root><XCUIElementTypeNavigationBar visible="true" name="Apps"/></root>'
        self.assertEqual(navigation_title(read_source(call)), "Apps")
        self.assertEqual(calls,[(("GET","/source"),{"timeout":90})])
    def test_timeout_recovers_read_only(self):
        calls=[]
        def call(*args,**kw):
            calls.append((args,kw))
            if len(calls)==1:raise TimeoutError("timed out")
            return '<root><XCUIElementTypeNavigationBar visible="true" name="Apps"/></root>'
        self.assertEqual(navigation_title(read_source(call,lambda _:None)),"Apps")
        self.assertEqual(calls,[(("GET","/source"),{"timeout":90}),(("GET","/source"),{"timeout":120})])
    def test_double_timeout_fails(self):
        calls=[]
        def call(*args,**kw):
            calls.append(args);raise TimeoutError()
        with self.assertRaises(TimeoutError): read_source(call,lambda _:None)
        self.assertEqual(len(calls),2)
    def test_invalid_xml_no_retry(self):
        calls=[]
        def call(*args,**kw):
            calls.append(args);return "invalid"
        with self.assertRaises(ET.ParseError):read_source(call)
        self.assertEqual(len(calls),1)
    def test_other_error_no_retry(self):
        calls=[]
        def call(*args,**kw):
            calls.append(args);raise RuntimeError("server error")
        with self.assertRaises(RuntimeError):read_source(call)
        self.assertEqual(len(calls),1)
    def test_ambiguous_navigation_fails(self):
        with self.assertRaises(RuntimeError):navigation_title(ET.fromstring('<root><XCUIElementTypeNavigationBar visible="true" name="Apps"/><XCUIElementTypeNavigationBar visible="true" name="Settings"/></root>'))
    def test_alert_fails(self):
        with self.assertRaises(RuntimeError):navigation_title(ET.fromstring('<root><XCUIElementTypeNavigationBar visible="true" name="Apps"/><XCUIElementTypeAlert visible="true"/></root>'))
if __name__=="__main__":unittest.main()
