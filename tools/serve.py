# -*- coding: utf-8 -*-
"""
本機預覽伺服器（只用 Python 標準函式庫）。
網站使用 ES 模組與 fetch 讀取 JSON，直接雙擊 index.html（file://）無法執行，
請用本程式以 HTTP 開啟：

    py -3 tools/serve.py            # 預設 http://127.0.0.1:9010/
    py -3 tools/serve.py 9010       # 指定連接埠
    py -3 tools/serve.py --lan      # 讓同一個 Wi-Fi 的手機也能連線測試
"""
import functools
import http.server
import os
import socket
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    # 補上部分 Python 版本缺少的 MIME 類型
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml",
        ".md": "text/plain; charset=utf-8",
    }

    protocol_version = "HTTP/1.1"  # chunked 傳輸需要 HTTP/1.1

    def end_headers(self):
        # 開發時停用快取，修改檔案後重新整理即可看到結果
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        """
        大於 64 KB 的檔案改用 chunked 傳輸（不送 Content-Length）。
        部分防毒軟體（例如 Avast 網頁防護）會截斷本機約 256 KB 以上、帶 Content-Length 的回應，
        導致大型 JSON（3D 建築資料）讀取失敗。GitHub Pages 不受影響。
        """
        path = self.translate_path(self.path)
        if not os.path.isfile(path) or os.path.getsize(path) <= 65536:
            return super().do_GET()
        try:
            fh = open(path, "rb")
        except OSError:
            return self.send_error(404, "File not found")
        with fh:
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(path))
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            while True:
                block = fh.read(65536)
                if not block:
                    break
                self.wfile.write(f"{len(block):X}\r\n".encode() + block + b"\r\n")
            self.wfile.write(b"0\r\n\r\n")

    def log_message(self, fmt, *args):
        sys.stderr.write("%s\n" % (fmt % args))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else int(os.environ.get("KOREA_PORT", "9010"))
    host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
    handler = functools.partial(Handler, directory=ROOT)
    server = http.server.ThreadingHTTPServer((host, port), handler)
    print(f"韓國沉浸式旅遊：http://127.0.0.1:{port}/")
    if host == "0.0.0.0":
        ip = socket.gethostbyname(socket.gethostname())
        print(f"手機請連：http://{ip}:{port}/（需在同一個網路）")
    print("按 Ctrl+C 結束")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
