"""Run the installed GPT-SoVITS API on a private, dynamically allocated loopback port."""
import json
from pathlib import Path
import socket
import sys
import tempfile

import yaml


def prepare_chinese_frontend():
    # The v2 Chinese frontend loads a separate ONNX model for polyphonic words.
    # Both frontends return the same (phones, word2ph) format to clean_text.
    import psutil
    if psutil.virtual_memory().available >= 4 * 1024 ** 3:
        try:
            import text.chinese2
            return
        except ModuleNotFoundError as error:
            if error.name == "text.chinese2":
                return
            raise
        except Exception as error:
            reason = str(error).lower()
            if not isinstance(error, MemoryError) and not any(
                message in reason for message in ("bad allocation", "bad_alloc", "out of memory",
                                                   "failed to allocate", "not enough memory", "1455")
            ):
                raise
    from text import chinese
    sys.modules["text.chinese2"] = chinese
    print("可用内存不足，中文读音已切换到整合包的 pypinyin。", file=sys.stderr, flush=True)


def main():
    import torch
    import uvicorn

    root = Path.cwd()
    sys.path[:0] = [str(root), str(root / "GPT_SoVITS")]
    settings = json.loads(sys.stdin.buffer.readline().decode("utf-8"))
    config = yaml.safe_load((root / "GPT_SoVITS/configs/tts_infer.yaml").read_text(encoding="utf-8"))
    custom = config["custom"]
    if settings.get("cpu") or not torch.cuda.is_available() or torch.cuda.mem_get_info()[0] < 3 * 1024 ** 3:
        custom.update(device="cpu", is_half=False)
    if custom.get("device") == "cpu":
        torch.set_num_threads(min(4, torch.get_num_threads()))
        print("XIAOFEI_TTS_DEVICE=cpu", flush=True)
    if settings["gpt"]:
        custom.update(t2s_weights_path=settings["gpt"], vits_weights_path=settings["sovits"])
    with tempfile.TemporaryDirectory() as scratch, socket.socket() as listener:
        filename = Path(scratch) / "tts.yaml"
        filename.write_text(yaml.safe_dump(config, allow_unicode=True), encoding="utf-8")
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        sys.argv = ["api_v2.py", "-a", "127.0.0.1", "-p", str(port), "-c", str(filename)]
        import api_v2
        if custom.get("version") != "v1":
            prepare_chinese_frontend()
        listener.listen()
        print(f"XIAOFEI_TTS_PORT={port}", flush=True)
        uvicorn.Server(uvicorn.Config(api_v2.APP, log_level="warning")).run(sockets=[listener])


if __name__ == "__main__":
    main()
