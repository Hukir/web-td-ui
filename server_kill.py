import os
import signal

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PID_FILE = os.path.join(BASE_DIR, "webserver_2626.pid")

if not os.path.exists(PID_FILE):
    print("No PID file found. Server is probably not running.")
    exit(0)

with open(PID_FILE, "r") as f:
    pid = int(f.read().strip())

try:
    os.kill(pid, signal.SIGTERM)  # graceful attempt
except ProcessLookupError:
    print("Process not found (already stopped).")
except PermissionError:
    print("Permission denied (wrong user or elevated process).")
else:
    print(f"Killed server process PID {pid}")

# Cleanup PID file
try:
    os.remove(PID_FILE)
except FileNotFoundError:
    pass
