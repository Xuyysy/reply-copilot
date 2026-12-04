"""Wait for the exact selected simulator without racing a second boot command."""
import json
import subprocess
import sys

def selected_state(data, udid):
    matches=[d for runtime,devices in data["devices"].items()
             if "SimRuntime.iOS-" in runtime for d in devices if d["udid"]==udid]
    if len(matches)!=1 or matches[0].get("isAvailable") is not True:
        raise RuntimeError("Selected iOS device missing, unavailable or ambiguous")
    state=matches[0]["state"]
    if state not in ("Shutdown","Booting","Booted"):
        raise RuntimeError(f"Unexpected simulator state: {state}")
    return state

def ensure_booted(udid, run=subprocess.run):
    def state():
        result=run(["xcrun","simctl","list","devices","available","-j"],
                   check=True,capture_output=True,text=True,timeout=30)
        return selected_state(json.loads(result.stdout),udid)
    print("Selected device before bootstatus:",state(),flush=True)
    # -b starts a shutdown device if necessary; otherwise wait on the same target.
    # No independent simctl boot call after Simulator.app can auto-boot it.
    run(["xcrun","simctl","bootstatus",udid,"-b"],check=True,timeout=480)
    final=state()
    print("Selected device after bootstatus:",final,flush=True)
    if final!="Booted":
        raise RuntimeError("bootstatus returned without selected device Booted")

if __name__=="__main__":
    ensure_booted(sys.argv[1])
