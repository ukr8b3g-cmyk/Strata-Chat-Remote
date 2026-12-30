"""Optional local NVIDIA observations. The tests never change GPU settings or wait for idle."""
import csv
from datetime import datetime
import json
from pathlib import Path
import shutil
import subprocess
import threading
import time


def now():
    return datetime.now().astimezone().isoformat(timespec="milliseconds")


class Monitor:
    def __init__(self, label):
        self.label = label
        self.samples = []
        self.events = []
        self.done = threading.Event()
        self.thread = None
        self.exe = shutil.which("nvidia-smi.exe")

    def mark(self, phase):
        self.events.append({"timestamp":now(), "phase":phase})

    def sample(self):
        fields = "index,name,utilization.gpu,utilization.memory,memory.used,memory.total"
        while not self.done.is_set():
            try:
                result = subprocess.run([self.exe, "--query-gpu="+fields, "--format=csv,noheader,nounits"],
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5,
                    creationflags=subprocess.CREATE_NO_WINDOW, check=True)
                for row in csv.reader(result.stdout.decode("utf8", "replace").splitlines(), skipinitialspace=True):
                    if len(row) == 6:
                        data = {"timestamp":now(),"index":row[0],"name":row[1]}
                        for k, v in zip(("gpu_pct", "memory_io_pct", "used_MiB", "total_MiB"), row[2:]):
                            data[k] = int(v.strip()) if v.strip().isdecimal() else None
                        self.samples.append(data)
            except (OSError, subprocess.SubprocessError):
                break
            self.done.wait(0.75)

    def __enter__(self):
        self.start = time.perf_counter()
        self.mark("start")
        if self.exe:
            self.thread = threading.Thread(target=self.sample, daemon=True)
            self.thread.start()
        return self

    def __exit__(self, kind, value, tb):
        elapsed = round(time.perf_counter()-self.start,3)
        self.mark("end")
        self.done.set()
        if self.thread:
            self.thread.join(timeout=6)
        folder = Path(__file__).resolve().parent/"results"
        folder.mkdir(exist_ok=True)
        out = folder / (self.label+"-gpu.json")
        out.write_text(json.dumps(dict(
            note="Client GPU only. Concurrent load is included. No baseline has been subtracted.",
            elapsed_seconds=elapsed, events=self.events, samples=self.samples),indent=2), encoding="utf8")
        print("GPU observations:", len(self.samples), out.name, flush=True)
