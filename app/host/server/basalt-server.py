"""Run Basalt's server with the Strata host's stdin pipe as a lifeline."""

import _thread
import os
import sys
from pathlib import Path
from threading import Thread
from time import sleep


def host_gone():
    sys.stdin.buffer.read()
    _thread.interrupt_main()
    sleep(12)
    os._exit(1)


if __name__ == "__main__":
    release = sys.argv.pop(1)
    sys.path.insert(0, release)
    from serve.server import main

    managed_key = os.environ.pop("STRATA_MANAGED_BASALT_KEY")
    key_file = Path(os.environ.get("STRATA_BASALT_SHARED_KEY_FILE")
                    or Path.home() / ".strata" / "data" / "basalt-shared-key")
    try:
        with key_file.open(encoding="utf-8-sig") as handle:
            shared_key = handle.readline().strip()
    except FileNotFoundError:
        shared_key = ""
    except (OSError, UnicodeError):
        print("[server] warning: could not read the optional platform API key", file=sys.stderr, flush=True)
        shared_key = ""

    sys.argv.extend(("--api-key", managed_key))
    Thread(target=host_gone, daemon=True).start()
    sys.exit(main(additional_api_key=shared_key) if shared_key else main())
