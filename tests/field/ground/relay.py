#!/usr/bin/env python3
"""A small TCP relay between the MIG-Ace runner and PostgreSQL.

Listens on LISTEN_PORT, forwards to TARGET_HOST:TARGET_PORT.
A control file (CONTROL_FILE) is polled; its content decides what the relay does:
  freeze:<seconds>   stop forwarding for that many seconds (connections stay open)
  close              close the open connections (the relay stays up)
  (empty / anything else)  pass bytes through normally

The relay is a dumb pipe: it does not understand PostgreSQL, it just moves bytes.
When frozen, it stops reading from and writing to both sides — data in flight is
dropped, the TCP connections stay open but idle.
"""
import os
import socket
import select
import sys
import threading
import time

LISTEN_PORT = int(os.environ.get("RELAY_LISTEN_PORT", "15432"))
TARGET_HOST = os.environ.get("RELAY_TARGET_HOST", "127.0.0.1")
TARGET_PORT = int(os.environ.get("RELAY_TARGET_PORT", "5432"))
CONTROL_FILE = os.environ.get("RELAY_CONTROL_FILE", "/tmp/relay_control")

# Global freeze deadline (time.time() when the freeze ends). 0 = not frozen.
freeze_until = 0.0
freeze_lock = threading.Lock()

# Track open connections so "close" can drop them.
open_sockets = []
open_lock = threading.Lock()


def log(msg):
    sys.stderr.write(f"[relay] {msg}\n")
    sys.stderr.flush()


def read_control():
    try:
        with open(CONTROL_FILE) as f:
            return f.read().strip()
    except FileNotFoundError:
        return ""


def control_poller():
    global freeze_until
    last = None
    while True:
        content = read_control()
        if content != last:
            last = content
            if content.startswith("freeze:"):
                try:
                    secs = float(content.split(":", 1)[1])
                    with freeze_lock:
                        freeze_until = time.time() + secs
                    log(f"freeze for {secs}s (until {freeze_until:.0f})")
                except (ValueError, IndexError):
                    log(f"bad control: {content!r}")
            elif content == "close":
                log("close requested — dropping open connections")
                with open_lock:
                    socks = list(open_sockets)
                for s in socks:
                    try:
                        s.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
                    try:
                        s.close()
                    except OSError:
                        pass
                with open_lock:
                    open_sockets.clear()
                log("connections dropped")
            elif content == "":
                with freeze_lock:
                    freeze_until = 0.0
                log("resume")
            else:
                log(f"ignoring control: {content!r}")
        time.sleep(0.1)


def handle_client(client_sock, addr):
    global freeze_until
    try:
        target = socket.create_connection((TARGET_HOST, TARGET_PORT))
    except OSError as e:
        log(f"cannot reach target: {e}")
        client_sock.close()
        return

    client_sock.setblocking(False)
    target.setblocking(False)

    with open_lock:
        open_sockets.append(client_sock)
        open_sockets.append(target)

    log(f"connection from {addr}")

    sockets = [client_sock, target]
    while True:
        with freeze_lock:
            frozen = time.time() < freeze_until
        if frozen:
            # When frozen, do not forward. Sleep briefly and re-check.
            time.sleep(0.1)
            # If the sockets were closed by the "close" command, exit.
            if client_sock.fileno() == -1 or target.fileno() == -1:
                break
            continue

        try:
            readable, _, exceptional = select.select(sockets, [], sockets, 1.0)
        except (OSError, ValueError):
            break

        if exceptional:
            break

        for sock in readable:
            try:
                data = sock.recv(65536)
            except (OSError, ConnectionResetError):
                data = b""
            if not data:
                other = target if sock is client_sock else client_sock
                try:
                    other.close()
                except OSError:
                    pass
                sock.close()
                with open_lock:
                    for s in (client_sock, target):
                        if s in open_sockets:
                            open_sockets.remove(s)
                return
            other = target if sock is client_sock else client_sock
            try:
                other.sendall(data)
            except (OSError, BrokenPipeError):
                sock.close()
                target.close()
                with open_lock:
                    for s in (client_sock, target):
                        if s in open_sockets:
                            open_sockets.remove(s)
                return

    try:
        client_sock.close()
    except OSError:
        pass
    try:
        target.close()
    except OSError:
        pass
    with open_lock:
        for s in (client_sock, target):
            if s in open_sockets:
                open_sockets.remove(s)


def main():
    log(f"listening on 127.0.0.1:{LISTEN_PORT} -> {TARGET_HOST}:{TARGET_PORT}")
    log(f"control file: {CONTROL_FILE}")
    t = threading.Thread(target=control_poller, daemon=True)
    t.start()

    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", LISTEN_PORT))
    server.listen(5)
    log("ready")

    while True:
        try:
            client, addr = server.accept()
        except OSError:
            break
        threading.Thread(target=handle_client, args=(client, addr), daemon=True).start()


if __name__ == "__main__":
    main()