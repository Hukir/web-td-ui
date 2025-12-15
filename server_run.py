import http.server
import socketserver
import os
import sys

PORT = 2626
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PID_FILE = os.path.join(BASE_DIR, "webserver_2626.pid")

# Write PID file
with open(PID_FILE, "w") as f:
    f.write(str(os.getpid()))

Handler = http.server.SimpleHTTPRequestHandler

with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
    httpd.serve_forever()
