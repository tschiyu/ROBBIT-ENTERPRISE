"""Check the new RPC and public key without logging credentials or reading a customer's data."""

import json, time, sys
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import URLError, HTTPError
from migrate import public_config


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check():
    config = public_config()
    req = Request(
        config["url"] + "/rest/v1/rpc/rb_statement",
        data=b'{"p_proof":"invalid"}',
        headers={"apikey": config["key"], "Content-Type": "application/json"},
    )
    opener = build_opener(NoRedirect())
    for i in range(8):
        try:
            with opener.open(req, timeout=10) as r:
                data = r.read().strip()
                if r.status in (200, 204) and data in (b"", b"null"):
                    print("RPC available. Invalid proof disclosed no records.")
                    return
                break
        except HTTPError as e:
            if e.code in (401, 403):
                break
        except (URLError, TimeoutError):
            pass
        time.sleep(3)
    sys.exit(
        "Check Supabase URL, publishable key, Data API and RPC permissions. Pages deployment stopped."
    )


if __name__ == "__main__":
    check()
