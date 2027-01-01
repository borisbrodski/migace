#!/usr/bin/env python3
"""ask.py — runs "mig make" in a terminal and answers its questions, as a developer does.

  ask.py <answers as JSON: [[regular expression, answer], ...]> <command ...>      the first expression that fits the question decides; without one the answer is an empty line.
"""
import json, os, pty, re, select, sys, time
answers, command = [(re.compile(a, re.S), b) for a, b in json.loads(sys.argv[1])], sys.argv[2:]
pid, fd = pty.fork()
if pid == 0:
    os.environ.update(NO_COLOR='1', COLUMNS='200'); os.execvp(command[0], command)
seen, asked, quiet = '', 0, time.time()
while True:
    ready, _, _ = select.select([fd], [], [], 0.3)
    if ready:
        try: data = os.read(fd, 65536)
        except OSError: break
        if not data: break
        text = data.decode('utf8', 'replace'); seen += text; sys.stdout.write(text); sys.stdout.flush(); quiet = time.time(); continue
    tail = re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', seen[asked:]).rstrip('\r')
    if time.time() - quiet > 0.6 and re.search(r'(\]|:|\?|>) ?$', tail):
        answer = next((b for a, b in answers if a.search(tail)), ''); asked = len(seen); os.write(fd, (answer + '\n').encode()); quiet = time.time()
    elif time.time() - quiet > 120: os.write(fd, b'\x03')
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
