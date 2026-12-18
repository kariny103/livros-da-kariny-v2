"""Livros da Kariny - servidor local.

A interface fica em "web/". Os livros ficam em "acervo/livros", as capas
em "acervo/capas" e os dados (status, onde parou, marcações) em
"acervo/dados/biblioteca.json".
Só aceita conexões do próprio computador (127.0.0.1).
"""
import json
import os
import re
import shutil
import sys
import threading
import urllib.parse
import urllib.request
import webbrowser
from email.message import Message
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE = Path(__file__).resolve().parent
WEB = BASE / "web"
ACERVO = BASE / "acervo"
LIVROS = ACERVO / "livros"
CAPAS = ACERVO / "capas"
DADOS = ACERVO / "dados"
LOCAIS = DADOS / "locais"
DB = DADOS / "biblioteca.json"
DOWNLOADS = Path.home() / "Downloads"
PORT = 8765
URL = f"http://localhost:{PORT}/"
EXTS = {".pdf": "pdf", ".epub": "epub"}
ID_RE = re.compile(r"^[A-Za-z0-9-]{1,64}$")
db_lock = threading.Lock()


def make_ssl_context():
    """Usa os certificados do Windows (truststore) ou do certifi, se existirem."""
    import ssl
    try:
        import truststore
        return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except Exception:  # noqa: BLE001
        pass
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:  # noqa: BLE001
        return ssl.create_default_context()


SSL_CTX = make_ssl_context()


def safe_name(name: str) -> str:
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", name or "").strip(" .")
    if not name:
        name = "livro"
    stem, ext = os.path.splitext(name)
    return stem[:140] + ext


def unique_path(folder: Path, name: str) -> Path:
    stem, ext = os.path.splitext(name)
    p, i = folder / name, 2
    while p.exists():
        p = folder / f"{stem} ({i}){ext}"
        i += 1
    return p


def detect_type(head: bytes, name: str, ctype: str = ""):
    if b"%PDF" in head[:1024]:
        return "pdf"
    if head.startswith(b"PK") and (
        b"application/epub+zip" in head[:200]
        or name.lower().endswith(".epub")
        or "epub" in ctype
    ):
        return "epub"
    return None


def inside(child: Path, parent: Path) -> bool:
    try:
        child.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def store_stream(read_chunk, name: str, ctype: str = ""):
    """Grava um arquivo vindo em pedaços na pasta livros e valida o tipo."""
    tmp = unique_path(LIVROS, ".baixando.part")
    head = b""
    size = 0
    try:
        with open(tmp, "wb") as f:
            while True:
                chunk = read_chunk()
                if not chunk:
                    break
                if len(head) < 1024:
                    head += chunk[: 1024 - len(head)]
                f.write(chunk)
                size += len(chunk)
        kind = detect_type(head, name, ctype)
        if not kind:
            raise ValueError("O arquivo não é um PDF ou EPUB válido.")
        stem, ext = os.path.splitext(safe_name(name))
        if ext.lower() not in EXTS:
            ext = "." + kind
        final = unique_path(LIVROS, stem + ext.lower())
        os.replace(tmp, final)
        return {"file": final.name, "type": kind, "size": size}
    finally:
        if tmp.exists():
            tmp.unlink()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(WEB), **k)

    # URLs públicas -> pastas do acervo (o resto vem de "web/")
    ROTAS_ACERVO = (("/livros/", LIVROS), ("/capas/", CAPAS), ("/dados/locais/", LOCAIS))

    def translate_path(self, path):
        p = urllib.parse.urlparse(path).path
        for prefixo, pasta in self.ROTAS_ACERVO:
            if p.startswith(prefixo):
                alvo = pasta / urllib.parse.unquote(p[len(prefixo):])
                return str(alvo if inside(alvo, pasta) else pasta / "__invalido__")
        return super().translate_path(path)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ---------- utilidades ----------
    def send_json(self, data, status=200):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def read_body(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def read_json(self):
        return json.loads(self.read_body() or b"{}")

    # ---------- GET ----------
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/biblioteca":
            with db_lock:
                if DB.exists():
                    data = json.loads(DB.read_text("utf-8"))
                else:
                    data = {"books": [], "highlights": [], "settings": {}}
            return self.send_json(data)
        if path == "/api/downloads":
            return self.send_json(self.scan_downloads())
        return super().do_GET()

    def scan_downloads(self):
        found = []
        if DOWNLOADS.exists():
            base_depth = len(DOWNLOADS.parts)
            for root, dirs, files in os.walk(DOWNLOADS):
                dirs[:] = [d for d in dirs if not d.startswith(".")]
                if len(Path(root).parts) - base_depth >= 3:
                    dirs[:] = []
                for fn in files:
                    if Path(fn).suffix.lower() in EXTS:
                        p = Path(root) / fn
                        try:
                            st = p.stat()
                        except OSError:
                            continue
                        found.append({"path": str(p), "name": fn, "size": st.st_size,
                                      "mtime": st.st_mtime,
                                      "folder": str(Path(root).relative_to(DOWNLOADS))})
        found.sort(key=lambda x: -x["mtime"])
        return {"folder": str(DOWNLOADS), "files": found[:500]}

    # ---------- POST ----------
    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        try:
            if u.path == "/api/biblioteca":
                data = self.read_json()
                with db_lock:
                    tmp = DB.with_suffix(".tmp")
                    tmp.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
                    os.replace(tmp, DB)
                return self.send_json({"ok": True})

            if u.path == "/api/upload":
                name = (q.get("nome") or ["livro"])[0]
                remaining = int(self.headers.get("Content-Length") or 0)

                def chunk():
                    nonlocal remaining
                    if remaining <= 0:
                        return b""
                    c = self.rfile.read(min(1 << 20, remaining))
                    remaining -= len(c)
                    return c

                return self.send_json(store_stream(chunk, name))

            if u.path == "/api/baixar":
                url = (self.read_json().get("url") or "").strip()
                if not re.match(r"^https?://", url, re.I):
                    raise ValueError("Cole um link que comece com http:// ou https://")
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 MinhaBiblioteca"})
                with urllib.request.urlopen(req, timeout=60, context=SSL_CTX) as r:
                    m = Message()
                    m["content-disposition"] = r.headers.get("Content-Disposition", "")
                    name = m.get_filename() or urllib.parse.unquote(
                        Path(urllib.parse.urlparse(r.url).path).name) or "livro"
                    ctype = r.headers.get("Content-Type", "").lower()
                    try:
                        return self.send_json(store_stream(lambda: r.read(1 << 20), name, ctype))
                    except ValueError:
                        raise ValueError("Esse link não leva direto a um arquivo PDF ou EPUB "
                                         "(talvez seja uma página do site). Procure o link do botão de download.")

            if u.path == "/api/importar":
                src = Path(self.read_json().get("caminho", ""))
                if not inside(src, DOWNLOADS) or src.suffix.lower() not in EXTS or not src.is_file():
                    raise ValueError("Arquivo inválido.")
                with open(src, "rb") as f:
                    return self.send_json(store_stream(lambda: f.read(1 << 20), src.name))

            if u.path == "/api/capa":
                bid = (q.get("id") or [""])[0]
                if not ID_RE.match(bid):
                    raise ValueError("id inválido")
                (CAPAS / f"{bid}.jpg").write_bytes(self.read_body())
                return self.send_json({"ok": True})

            if u.path == "/api/locais":
                bid = (q.get("id") or [""])[0]
                if not ID_RE.match(bid):
                    raise ValueError("id inválido")
                (LOCAIS / f"{bid}.json").write_bytes(self.read_body())
                return self.send_json({"ok": True})

            if u.path == "/api/excluir":
                d = self.read_json()
                f = LIVROS / (d.get("file") or "")
                if d.get("file") and inside(f, LIVROS) and f.parent.resolve() == LIVROS.resolve() and f.is_file():
                    f.unlink()
                bid = d.get("id") or ""
                if ID_RE.match(bid):
                    for p in (CAPAS / f"{bid}.jpg", LOCAIS / f"{bid}.json"):
                        if p.exists():
                            p.unlink()
                return self.send_json({"ok": True})

            self.send_error(404)
        except Exception as e:  # noqa: BLE001
            self.send_json({"erro": str(e)}, 400)


def main():
    for d in (LIVROS, CAPAS, DADOS, LOCAIS):
        d.mkdir(parents=True, exist_ok=True)
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        # Já está aberto: só abre o navegador.
        webbrowser.open(URL)
        return
    print("=" * 56)
    print("  Livros da Kariny está rodando em", URL)
    print("  Seus livros ficam em:", LIVROS)
    print("  Para fechar o aplicativo, feche esta janela.")
    print("=" * 56)
    if not os.environ.get("MB_SEM_NAVEGADOR"):
        threading.Timer(0.8, lambda: webbrowser.open(URL)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())
