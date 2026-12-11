"""Check first-launch labels using the Android accessibility tree on a fresh emulator."""
import subprocess
import time
import xml.etree.ElementTree as ET


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True)


def check_screen(package, apk, labels):
    adb("install", apk)
    adb("shell", "am", "start", "-W", "-n", package + "/com.monotheistmw.edupulse.MainActivity")
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/login.xml")
            tree = ET.fromstring(adb("shell", "cat", "/sdcard/login.xml"))
        except (ET.ParseError, subprocess.CalledProcessError):
            time.sleep(2)
            continue
        visible = {node.get(attr, "").strip().casefold()
                   for node in tree.iter("node") if node.get("package") == package
                   for attr in ("text", "content-desc")}
        if all(label.casefold() in visible for label in labels):
            print(f"{package} displayed {', '.join(labels)}")
            return
        time.sleep(2)
    raise RuntimeError(f"{package} did not display {labels} on first launch")


# Fresh installations must display their login UI without downloading UI scripts.
adb("shell", "svc", "wifi", "disable")
adb("shell", "svc", "data", "disable")
try:
    check_screen("com.monotheistmw.edupulse", "/tmp/school.apk",
                 ["School Code", "Administrator Name", "Teacher", "Parent / Student"])
    check_screen("com.monotheistmw.edupulse.founder", "/tmp/founder.apk", ["Founder Email"])
finally:
    adb("shell", "svc", "wifi", "enable")
    adb("shell", "svc", "data", "enable")
