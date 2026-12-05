"""Boot the exact selected device; do not re-enumerate CoreSimulator after boot."""
import json
import pathlib
import subprocess
import sys
import time

def selected_state(data, udid):
    matches=[d for runtime,devices in data["devices"].items()
             if "SimRuntime.iOS-" in runtime for d in devices if d["udid"]==udid]
    if len(matches)!=1 or matches[0].get("isAvailable") is not True:
        raise RuntimeError("Selected iOS device missing, unavailable or ambiguous")
    state=matches[0]["state"]
    if state not in ("Shutdown","Booting","Booted"):
        raise RuntimeError(f"Unexpected simulator state: {state}")
    return state

def ensure_booted(udid, inventory, run=subprocess.run):
    # The inventory is the same one used to select and fingerprint this device.
    # It validates identity, not the current state after opening Simulator.app.
    state=selected_state(inventory,udid)
    print("Selected device inventory state:",state,flush=True)
    started=time.monotonic()
    cmd=["xcrun","simctl","bootstatus",udid]
    if state=="Shutdown":
        # This is the only operation allowed to start the selected device.
        # No separate Simulator.app launch competes with it.
        try:
            result=run(cmd+["-b"],check=True,timeout=480,stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,text=True)
            print(result.stdout or "",flush=True)
        except subprocess.CalledProcessError as exc:
            output=exc.stdout or ""
            print(output,flush=True)
            if (exc.returncode!=149 or "com.apple.CoreSimulator.SimError, code=405" not in output
                    or "Unable to boot device in current state: Booted" not in output):
                raise
            # A runner may independently finish booting between inventory and
            # bootstatus -b. Wait on the SAME device without any boot request.
            print("BOOTSTATUS_RECOVERY=ALREADY_BOOTED",flush=True)
            run(cmd,check=True,timeout=480)
        else:
            print("Boot request succeeded",flush=True)
    else:
        run(cmd,check=True,timeout=480)
    print(f"BOOTSTATUS_EXIT_ZERO={udid}; elapsed_seconds={time.monotonic()-started:.1f}",flush=True)
    # An exact-UDID install/launch and initialized Documents check are the
    # independent functional readiness gate downstream. Never infer those from
    # bootstatus alone. Avoid another all-device inventory on a busy runner.

def collect(udid,out,run=subprocess.run):
    out.mkdir(parents=True,exist_ok=True)
    commands=[("booted-devices.txt",["xcrun","simctl","list","devices","booted"])]
    if udid:
        commands.extend([
            ("final-screen.log",["xcrun","simctl","io",udid,"screenshot",str(out/"final-screen.png")]),
            ("shutdown.log",["xcrun","simctl","shutdown",udid])])
    for name,cmd in commands:
        with (out/name).open("w") as log:
            try:
                run(cmd,check=True,stdout=log,stderr=subprocess.STDOUT,timeout=45)
            except (subprocess.SubprocessError,OSError) as exc:
                print(f"Diagnostic {name}: {exc}",file=log)
                print(f"Diagnostic {name} unavailable: {exc}",flush=True)

if __name__=="__main__":
    if sys.argv[1]=="collect":
        collect(sys.argv[2],pathlib.Path(sys.argv[3]))
    else:
        ensure_booted(sys.argv[1],json.loads(pathlib.Path(sys.argv[2]).read_text()))
