import json
import subprocess
import unittest
from types import SimpleNamespace
from boot_simulator import ensure_booted, selected_state

def fixture(state,available=True):
    return {"devices":{"com.apple.CoreSimulator.SimRuntime.iOS-26-5":[
        {"udid":"target","state":state,"isAvailable":available},
        {"udid":"other","state":"Booted","isAvailable":True}]}}

class BootTests(unittest.TestCase):
    def test_all_start_states_use_only_bootstatus(self):
        for state in ("Shutdown","Booting","Booted"):
            with self.subTest(state=state):
                calls=[]
                states=iter([state,"Booted"])
                def run(args,**kwargs):
                    calls.append(args)
                    return SimpleNamespace(stdout=json.dumps(fixture(next(states)))) if args[2]=="list" else SimpleNamespace()
                ensure_booted("target",run)
                self.assertEqual(calls[1],["xcrun","simctl","bootstatus","target","-b"])
                self.assertEqual(len(calls),3)
    def test_not_available(self):
        with self.assertRaises(RuntimeError): selected_state(fixture("Booted",False),"target")
    def test_missing(self):
        with self.assertRaises(RuntimeError): selected_state(fixture("Booted"),"missing")
    def test_wrong_state(self):
        with self.assertRaises(RuntimeError): selected_state(fixture("Shutting Down"),"target")
    def test_boot_failure_propagates(self):
        def run(args,**kwargs):
            if args[2]=="list": return SimpleNamespace(stdout=json.dumps(fixture("Booting")))
            raise subprocess.CalledProcessError(149,args)
        with self.assertRaises(subprocess.CalledProcessError): ensure_booted("target",run)
    def test_not_booted_after_wait(self):
        def run(args,**kwargs): return SimpleNamespace(stdout=json.dumps(fixture("Booting")))
        with self.assertRaises(RuntimeError): ensure_booted("target",run)
if __name__=="__main__": unittest.main()
