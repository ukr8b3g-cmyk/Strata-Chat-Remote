"""Build the local, weight-free bootstrap from the listed Standard components."""
import json
from pathlib import Path
from core.config import ROOT, HOME, resource, PRESET, MODELS, digest


BASE = [
    "docs/human/UPDATE.md","tests/test_distribution.py","tests/test_dialogue_scope.py","tests/test_creation.py","tests/creation.cjs",
    "Strata Chat.exe","はじめに.html","tools/windows/build.ps1","tools/windows/Launcher.cs","tools/windows/Moon.cs",
    "core/windows_start.py","desktop/moon.ico","desktop/moon.png","presets/characters.json","tools/build_portable.py",
    ".gitignore", "AGENTS.md", "README.md", "README.ja.md", "THIRD_PARTY.md", "LICENSE", "Start.cmd",
    "ARCHITECTURE.md", "Check-Standard.cmd", "tools/check_standard.py",
    "Prepare-Voice.cmd", "Make-Voice.cmd", "Install-Meguru.cmd", "app.py",
    "Start-Workspace.cmd", "docs/human/WORKSPACE.md", "docs/human/VOICE_TASKS.md",
    "examples/skills/strata-voice-command/SKILL.md", "tests/test_parity.py", "tests/test_unified.py", "tests/test_preview.py",
    "tests/test_schedule_math.py", "tests/test_purchases.py", "tests/skills.cjs", "tests/unified.cjs",
    "models.json", "downloads.json", "manifest.json", "presets/standard.json", "presets/gguf.json",
    "assets/avatar.png", "assets/voices/yui.voice.gguf",
    "native/irodori-speech.exe", "native/speech.dll",
    "optional/meguru/worker.py", "optional/meguru/requirements.txt",
    "optional/training/features.py", "optional/training/head.py", "optional/training/runtime.py",
    "optional/training/fit.py", "optional/training/evaluate.py",
    "tests/test_training.py", "docs/llm/OUTPUT_LORA.md", "examples/dialogue/practice.jsonl",
    "desktop/companion.js","desktop/skills.js","desktop/creation.js", "desktop/creation.css", "optional/creation/native/sing-live.exe",
    "optional/creation/native/sing_live.cpp", "optional/creation/native/build-singing.cmd",
    "optional/creation/components.json", "optional/creation/assets.py", "optional/creation/downloads.py",
    "optional/creation/service.py", "optional/creation/art_engine.py", "optional/creation/art_prompt.py",
    "optional/creation/loras.py", "optional/creation/anima_worker.py", "optional/creation/song.py",
    "optional/creation/song_reading.py", "optional/creation/sing_engine.py",
    "optional/creation/notices/Anima-Lite-MIT.txt", "optional/creation/notices/Apache-2.0.txt",
    "optional/creation/notices/CircleStone.md", "optional/creation/notices/NVIDIA-Open-Model.txt",
    "optional/creation/notices/stable-diffusion.cpp.txt", "optional/creation/notices/TAEHV.txt",
    "optional/creation/notices/WORLD.txt",
    "tests/creation.cjs", "tests/dialogue_audio.py", "tests/dialogue_live.py", "tests/listening.py",
    "tests/test_dialogue_scope.py", "tests/test_creation.py", "docs/human/CREATE.md", "docs/llm/DAILY.md",
    "optional/strata_switch/StrataModelSwitch-LAN.exe", "optional/strata_switch/ModelSwitch.cs", "optional/strata_switch/owner_runtime.py",
    "optional/strata_switch/switch_client.py", "optional/strata_switch/registered.py",
    "optional/strata_switch/control.py", "desktop/remote.js",
    "tools/build_template.py", "tools/create_voice.py", "tools/setup.py",
    "docs/human/START.md", "docs/human/CUSTOMIZE.md", "docs/human/REMOTE.md",
    "docs/llm/PORTABILITY.md", "docs/llm/INSTRUCTIONS.md", "docs/llm/RECIPES.md", "docs/llm/TRAINING.md",
    "docs/human/CONVERSATION.md", "tools/verify_dialogue.py",
    "examples/dialogue/sample.jsonl", "examples/dialogue/validation.jsonl",
    "docs/llm/QUALITY.md", "docs/demo/index.html", "docs/demo/01-start.mp3",
    "docs/demo/02-flowers.mp3", "docs/demo/03-meeting.mp3",
    "docs/demo/04-switch.mp3", "docs/demo/05-flowers.mp3",
    "docs/demo/window.png", "docs/demo/after-rain.mp3",
    "examples/dialogue/README.md", "examples/dialogue/check_examples.py",
    "examples/dialogue/completion.jsonl", "examples/dialogue/preference.jsonl",
    "examples/dialogue/quality.jsonl",
    "tests/test_standard.py", "tests/fixture.py", "tests/ui.cjs","tests/voice_actions.cjs", "tests/turns.cjs",
    "tests/__init__.py", "tests/observe.py","tests/test_voice_actions.py", "tests/uptime.cjs",
    "desktop/index.html", "desktop/bootstrap.js", "desktop/style.css", "desktop/mic.js", "desktop/speech.js",
    "desktop/voice_actions.js", "desktop/app.js", "desktop/preferences.js", "desktop/setup.js", "desktop/logo.svg", "core/duplex.js", "core/voice_context.js", "core/turns.js", "core/clock.js"
]


def files():
    # Do not export a personal model catalog or a replaced default image.
    approved=json.loads((ROOT/"assets/voices/standard.json").read_bytes())
    if (MODELS["voices"] != approved or [v["id"] for v in approved]!="miu yui little nanoda rin emma hakata osaka kei nobunaga".split() or
            any(item["file"]!="assets/voices/"+item["id"]+".voice.gguf" or
                digest(ROOT/item["file"])!=item["sha256"] for item in approved)
            or digest(ROOT/"assets/voices/yui.voice.gguf") !=
               "b27de9a1e34292ba32463949020dfef72ed85d23667dca662f3447727b6de146"
            or digest(ROOT/"assets/avatar.png") !=
               "20b652e4c5c624aa082e582cce6822f7a3ba7afc04bed4f657834ab0973915c3"
            or PRESET["shared"] != dict(voice="miu", avatar="round", speech=True, meguru=False,web=True)):
        raise ValueError("標準素材や初期値が変わっています。個人用の設定を含めずに作成してください。")
    def physical(rel):
        if rel in ("Strata Chat.exe","はじめに.html"):return HOME/rel
        if HOME!=ROOT and rel.endswith(".cmd") and "/" not in rel:return HOME/"tools"/rel
        return resource(rel)
    paths = {physical(rel) for rel in BASE}
    paths.update(ROOT/item["file"] for item in approved)
    paths.add(ROOT/"assets/voices/standard.json")
    workspace=HOME/"optional/workspace"
    paths.add(workspace/"files.json")
    paths.update(workspace/name for name in json.loads((workspace/"files.json").read_bytes()))
    for sub in ("core","adapters"):
        paths.update((ROOT/sub).glob("*.py"))
    for sub in ("runtime","notices","adapters/reading_runtime/pymecari-0.4.0"):
        paths.update(p for p in (ROOT/sub).rglob("*") if p.is_file() and
                     "__pycache__" not in p.parts and p.suffix.lower() not in (".pyc",".log",".tmp"))
    paths.add(ROOT/"adapters/reading_runtime/models/models/models-20261217/mecari_prons.bin.xz")
    for path in sorted(paths):
        if not path.is_file() or not path.resolve().is_relative_to(HOME):
            raise ValueError("必要なファイルを確認してください。 " + path.name)
        base=ROOT if path.is_relative_to(ROOT) else HOME
        yield path, path.relative_to(base).as_posix()


def build():
    from tools.release import main
    main()


if __name__ == "__main__":
    build()
