import subprocess
import tempfile
import unittest
from types import SimpleNamespace
from pathlib import Path
from boot_simulator import ensure_booted, selected_state, collect

def fixture(state,available=True):
    return {"devices":{"com.apple.CoreSimulator.SimRuntime.iOS-26-5":[
        {"udid":"target","state":state,"isAvailable":available},
        {"udid":"other","state":"Booted","isAvailable":True}]}}

class BootTests(unittest.TestCase):
    def test_all_start_states_use_only_exact_bootstatus(self):
        for state in ("Shutdown","Booting","Booted"):
            with self.subTest(state=state):
                calls=[]
                def run(args,**kwargs):
                    calls.append((args,kwargs))
                    return SimpleNamespace(stdout="Finished")
                ensure_booted("target",fixture(state),run)
                expected=["xcrun","simctl","bootstatus","target"]+(["-b"] if state=="Shutdown" else [])
                self.assertEqual(len(calls),1)
                self.assertEqual(calls[0][0],expected)
                self.assertTrue(calls[0][1]["check"])
                self.assertEqual(calls[0][1]["timeout"],480)
    def test_exact_booted_race_recovers_without_boot_flag(self):
        calls=[]
        def run(args,**kwargs):
            calls.append(args)
            if args[-1]=="-b":
                raise subprocess.CalledProcessError(149,args,output="(domain=com.apple.CoreSimulator.SimError, code=405):\nUnable to boot device in current state: Booted")
            return SimpleNamespace(stdout="Finished")
        ensure_booted("target",fixture("Shutdown"),run)
        self.assertEqual(calls,[["xcrun","simctl","bootstatus","target","-b"],
                                ["xcrun","simctl","bootstatus","target"]])
    def test_other_149_errors_do_not_recover(self):
        calls=[]
        def run(args,**kwargs):
            calls.append(args)
            raise subprocess.CalledProcessError(149,args,output="different error")
        with self.assertRaises(subprocess.CalledProcessError): ensure_booted("target",fixture("Shutdown"),run)
        self.assertEqual(len(calls),1)
    def test_recovery_failure_propagates(self):
        def run(args,**kwargs):
            if args[-1]=="-b":
                raise subprocess.CalledProcessError(149,args,output="(domain=com.apple.CoreSimulator.SimError, code=405):\nUnable to boot device in current state: Booted")
            raise subprocess.CalledProcessError(1,args)
        with self.assertRaises(subprocess.CalledProcessError): ensure_booted("target",fixture("Shutdown"),run)
    def test_not_available(self):
        with self.assertRaises(RuntimeError): selected_state(fixture("Booted",False),"target")
    def test_missing(self):
        with self.assertRaises(RuntimeError): selected_state(fixture("Booted"),"missing")
    def test_ambiguous(self):
        data=fixture("Booted")
        data["devices"]["com.apple.CoreSimulator.SimRuntime.iOS-26-5"].append({"udid":"target","state":"Booted","isAvailable":True})
        with self.assertRaises(RuntimeError): selected_state(data,"target")
    def test_wrong_state(self):
        with self.assertRaises(RuntimeError): selected_state(fixture("Shutting Down"),"target")
    def test_boot_failure_propagates(self):
        def run(args,**kwargs): raise subprocess.CalledProcessError(149,args)
        with self.assertRaises(subprocess.CalledProcessError): ensure_booted("target",fixture("Booting"),run)
    def test_boot_timeout_propagates(self):
        def run(args,**kwargs): raise subprocess.TimeoutExpired(args,480)
        with self.assertRaises(subprocess.TimeoutExpired): ensure_booted("target",fixture("Booting"),run)
    def test_diagnostic_timeout_does_not_block_shutdown(self):
        calls=[]
        def run(args,**kwargs):
            calls.append(args)
            self.assertEqual(kwargs["timeout"],45)
            if args[2]=="list": raise subprocess.TimeoutExpired(args,45)
        with tempfile.TemporaryDirectory() as tmp:
            collect("target",Path(tmp),run)
            self.assertEqual(calls[-1],["xcrun","simctl","shutdown","target"])
            self.assertIn("timed out",(Path(tmp)/"booted-devices.txt").read_text())
    def test_missing_udid_does_not_shutdown_any_device(self):
        calls=[]
        with tempfile.TemporaryDirectory() as tmp:
            collect("",Path(tmp),lambda args,**kwargs:calls.append(args))
        self.assertEqual(calls,[["xcrun","simctl","list","devices","booted"]])
if __name__=="__main__": unittest.main()
