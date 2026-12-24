#!/usr/bin/env python3
"""Encrypt private bookings/vault.json + rendered PDF pages & QR crops into data/vault/.

Zero third-party Python dependencies on Windows (uses native Windows CNG bcrypt.dll
hardware AES-256-GCM + stdlib PBKDF2-HMAC-SHA256, plus Windows.Data.Pdf via
scripts/render_pdf_pages.ps1). Falls back to `cryptography` if run on Linux/macOS.

Binary wire formats (100% native Web Crypto API compatible):
- index.enc (ETV1):
    b"ETV1" (4B) | iterations (uint32 BE, 4B) | salt (16B) | iv (12B) | ciphertext || tag (16B)
- asset <id>.enc (ETV2):
    b"ETV2" (4B) | iv (12B) | ciphertext || tag (16B)

Private files (NEVER commit — protected by .gitignore):
- bookings/vault.json      Structured bookings, stays, passengers & PDF/QR map
- bookings/.vault-pass     Secret unlock key (auto-generated 120-bit key if absent)
- bookings/.vault-cek      32-byte Content Encryption Key (preserves OTA hashes)
- bookings/.vault-sync.json Optional private Gist sync config (gistId + gist-only token)
"""

from __future__ import annotations

import argparse
import base64
import ctypes
import hashlib
import hmac
import json
import os
import secrets
import shutil
import struct
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKINGS_DIR = ROOT / "bookings"
VAULT_SRC = BOOKINGS_DIR / "vault.json"
PASS_FILE = BOOKINGS_DIR / ".vault-pass"
CEK_FILE = BOOKINGS_DIR / ".vault-cek"
SYNC_FILE = BOOKINGS_DIR / ".vault-sync.json"
OUT_DIR = ROOT / "data" / "vault"
RENDER_PS1 = ROOT / "scripts" / "render_pdf_pages.ps1"

PBKDF2_ITERS = 210_000
KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PUBLIC_URL = "https://opossym0078.github.io/eurotour/"


# ─── AES-256-GCM backend (Windows BCrypt CNG with NIST self-test) ──────────────

class _BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint32),
        ("dwInfoVersion", ctypes.c_uint32),
        ("pbNonce", ctypes.c_void_p),
        ("cbNonce", ctypes.c_uint32),
        ("pbAuthData", ctypes.c_void_p),
        ("cbAuthData", ctypes.c_uint32),
        ("pbTag", ctypes.c_void_p),
        ("cbTag", ctypes.c_uint32),
        ("pbMacContext", ctypes.c_void_p),
        ("cbMacContext", ctypes.c_uint32),
        ("cbAAD", ctypes.c_uint32),
        ("cbData", ctypes.c_uint64),
        ("dwFlags", ctypes.c_uint32),
    ]


def _bcrypt_aes_gcm(key: bytes, iv: bytes, data: bytes, decrypt: bool = False) -> bytes:
    bcrypt = ctypes.windll.bcrypt
    h_alg = ctypes.c_void_p()
    status = bcrypt.BCryptOpenAlgorithmProvider(ctypes.byref(h_alg), "AES", None, 0)
    if status != 0:
        raise RuntimeError(f"BCryptOpenAlgorithmProvider failed: 0x{status & 0xFFFFFFFF:08x}")
    try:
        mode = "ChainingModeGCM".encode("utf-16-le") + b"\x00\x00"
        status = bcrypt.BCryptSetProperty(h_alg, "ChainingMode", mode, len(mode), 0)
        if status != 0:
            raise RuntimeError(f"BCryptSetProperty(ChainingModeGCM) failed: 0x{status & 0xFFFFFFFF:08x}")

        h_key = ctypes.c_void_p()
        key_buf = (ctypes.c_ubyte * len(key)).from_buffer_copy(key)
        status = bcrypt.BCryptGenerateSymmetricKey(h_alg, ctypes.byref(h_key), None, 0, key_buf, len(key), 0)
        if status != 0:
            raise RuntimeError(f"BCryptGenerateSymmetricKey failed: 0x{status & 0xFFFFFFFF:08x}")
        try:
            iv_buf = (ctypes.c_ubyte * len(iv)).from_buffer_copy(iv)
            info = _BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO()
            info.cbSize = ctypes.sizeof(_BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO)
            info.dwInfoVersion = 1
            info.pbNonce = ctypes.addressof(iv_buf)
            info.cbNonce = len(iv)

            if not decrypt:
                tag_buf = (ctypes.c_ubyte * 16)()
                info.pbTag = ctypes.addressof(tag_buf)
                info.cbTag = 16
                pt_len = len(data)
                pt_buf = (ctypes.c_ubyte * max(1, pt_len))()
                if pt_len:
                    ctypes.memmove(pt_buf, data, pt_len)
                ct_buf = (ctypes.c_ubyte * max(1, pt_len))()
                out_len = ctypes.c_uint32(0)
                status = bcrypt.BCryptEncrypt(
                    h_key,
                    pt_buf if pt_len else None,
                    pt_len,
                    ctypes.byref(info),
                    None,
                    0,
                    ct_buf if pt_len else None,
                    pt_len,
                    ctypes.byref(out_len),
                    0,
                )
                if status != 0:
                    raise RuntimeError(f"BCryptEncrypt failed: 0x{status & 0xFFFFFFFF:08x}")
                return bytes(ct_buf[: out_len.value]) + bytes(tag_buf)
            else:
                if len(data) < 16:
                    raise ValueError("Ciphertext shorter than 16-byte GCM tag")
                ct = data[:-16]
                tag = data[-16:]
                tag_buf = (ctypes.c_ubyte * 16).from_buffer_copy(tag)
                info.pbTag = ctypes.addressof(tag_buf)
                info.cbTag = 16
                ct_len = len(ct)
                ct_buf = (ctypes.c_ubyte * max(1, ct_len))()
                if ct_len:
                    ctypes.memmove(ct_buf, ct, ct_len)
                pt_buf = (ctypes.c_ubyte * max(1, ct_len))()
                out_len = ctypes.c_uint32(0)
                status = bcrypt.BCryptDecrypt(
                    h_key,
                    ct_buf if ct_len else None,
                    ct_len,
                    ctypes.byref(info),
                    None,
                    0,
                    pt_buf if ct_len else None,
                    ct_len,
                    ctypes.byref(out_len),
                    0,
                )
                if status != 0:
                    raise ValueError(f"BCryptDecrypt auth failed: 0x{status & 0xFFFFFFFF:08x}")
                return bytes(pt_buf[: out_len.value])
        finally:
            bcrypt.BCryptDestroyKey(h_key)
    finally:
        bcrypt.BCryptCloseAlgorithmProvider(h_alg, 0)


def aes_gcm_encrypt(key: bytes, iv: bytes, plaintext: bytes) -> bytes:
    if sys.platform == "win32":
        return _bcrypt_aes_gcm(key, iv, plaintext, decrypt=False)
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return AESGCM(key).encrypt(iv, plaintext, None)


def aes_gcm_decrypt(key: bytes, iv: bytes, ciphertext_and_tag: bytes) -> bytes:
    if sys.platform == "win32":
        return _bcrypt_aes_gcm(key, iv, ciphertext_and_tag, decrypt=True)
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return AESGCM(key).decrypt(iv, ciphertext_and_tag, None)


def self_test_aes_gcm() -> None:
    """Verify AES-256-GCM against official NIST SP 800-38D Test Case 14."""
    key = bytes.fromhex("0000000000000000000000000000000000000000000000000000000000000000")
    iv = bytes.fromhex("000000000000000000000000")
    pt = bytes.fromhex("00000000000000000000000000000000")
    expected_ct = bytes.fromhex("cea7403d4d606b6e074ec5d3baf39d18")
    expected_tag = bytes.fromhex("d0d1c8a799996bf0265b98b5d48ab919")
    got = aes_gcm_encrypt(key, iv, pt)
    if got != expected_ct + expected_tag:
        raise AssertionError(f"NIST AES-256-GCM encrypt mismatch: {got.hex()}")
    dec = aes_gcm_decrypt(key, iv, got)
    if dec != pt:
        raise AssertionError("NIST AES-256-GCM decrypt mismatch")


def generate_unlock_key() -> str:
    """Generate a high-entropy 24-char grouped unlock key (120 bits entropy)."""
    groups = ["".join(secrets.choice(KEY_ALPHABET) for _ in range(4)) for _ in range(6)]
    return "-".join(groups)


def normalize_passphrase(raw: str) -> str:
    return raw.strip()


def load_or_create_keys(rotate: bool = False, override_pass: str | None = None) -> tuple[str, bytes]:
    if override_pass:
        passphrase = normalize_passphrase(override_pass)
        PASS_FILE.write_text(passphrase + "\n", encoding="utf-8")
    elif not rotate and PASS_FILE.is_file():
        passphrase = normalize_passphrase(PASS_FILE.read_text(encoding="utf-8"))
        if not passphrase:
            passphrase = generate_unlock_key()
            PASS_FILE.write_text(passphrase + "\n", encoding="utf-8")
    else:
        passphrase = generate_unlock_key()
        PASS_FILE.write_text(passphrase + "\n", encoding="utf-8")

    if not rotate and CEK_FILE.is_file():
        cek = base64.b64decode(CEK_FILE.read_text(encoding="utf-8").strip())
        if len(cek) != 32:
            cek = secrets.token_bytes(32)
            CEK_FILE.write_text(base64.b64encode(cek).decode("ascii") + "\n", encoding="utf-8")
    else:
        cek = secrets.token_bytes(32)
        CEK_FILE.write_text(base64.b64encode(cek).decode("ascii") + "\n", encoding="utf-8")

    return passphrase, cek


def derive_kek(passphrase: str, salt: bytes, iterations: int = PBKDF2_ITERS) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, iterations, dklen=32)


def encrypt_index(payload_bytes: bytes, passphrase: str) -> bytes:
    salt = secrets.token_bytes(16)
    iv = secrets.token_bytes(12)
    kek = derive_kek(passphrase, salt, PBKDF2_ITERS)
    ct_and_tag = aes_gcm_encrypt(kek, iv, payload_bytes)
    blob = b"ETV1" + struct.pack(">I", PBKDF2_ITERS) + salt + iv + ct_and_tag
    # Round-trip verification
    check = aes_gcm_decrypt(kek, iv, ct_and_tag)
    assert check == payload_bytes, "Index round-trip verification failed"
    return blob


def encrypt_asset(asset_id: str, raw_bytes: bytes, cek: bytes) -> tuple[str, bytes]:
    """Deterministic SIV-style IV so unchanged pages keep identical SHA-256 for OTA."""
    content_hash = hashlib.sha256(raw_bytes).digest()
    iv = hmac.new(cek, b"etv2-iv:" + asset_id.encode("utf-8") + content_hash, hashlib.sha256).digest()[:12]
    # Anonymized filename derived from cek + asset_id (leaks zero info about airlines/docs)
    fname = "a_" + hmac.new(cek, b"etv2-name:" + asset_id.encode("utf-8"), hashlib.sha256).hexdigest()[:12] + ".enc"
    ct_and_tag = aes_gcm_encrypt(cek, iv, raw_bytes)
    blob = b"ETV2" + iv + ct_and_tag
    assert aes_gcm_decrypt(cek, iv, ct_and_tag) == raw_bytes, f"Asset round-trip failed: {asset_id}"
    return fname, blob


def render_pdfs_batch(jobs: list[dict], manifest_path: Path) -> dict[str, dict]:
    """Render all PDFs and QR crops in a single PowerShell + WinRT process."""
    if not jobs:
        return {}
    manifest_path.write_text(
        json.dumps({"jobs": jobs}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    cmd = [
        "powershell",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(RENDER_PS1),
        "-ManifestPath",
        str(manifest_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", check=False)
    if res.returncode != 0:
        raise RuntimeError(f"Batch PDF render failed:\n{res.stderr}\n{res.stdout}")
    lines = [ln.strip() for ln in res.stdout.splitlines() if ln.strip()]
    return json.loads(lines[-1])


def pack(rotate: bool = False, override_pass: str | None = None, preview_dir: Path | None = None) -> int:
    self_test_aes_gcm()

    if not VAULT_SRC.is_file():
        print(f"ERROR: Missing {VAULT_SRC}", file=sys.stderr)
        return 1

    passphrase, cek = load_or_create_keys(rotate=rotate, override_pass=override_pass)
    src = json.loads(VAULT_SRC.read_text(encoding="utf-8"))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    written_files: set[str] = set()
    total_asset_bytes = 0

    out_items: list[dict] = []
    with tempfile.TemporaryDirectory(prefix="eurotour_vault_") as td:
        tmp_root = Path(td)
        render_jobs: list[dict] = []
        for item in src.get("items", []):
            pdf_rel = item.get("pdf")
            img_rel = item.get("image")
            if not pdf_rel and not img_rel:
                continue
            src_rel = pdf_rel or img_rel
            src_path = BOOKINGS_DIR / src_rel
            if not src_path.is_file():
                raise FileNotFoundError(f"Missing media file referenced in vault.json: {src_path}")
            qr_specs = item.get("qrs", [])
            crops_payload = [
                {
                    "page": int(qr.get("page", 1)),
                    "x": float(qr["crop"][0]),
                    "y": float(qr["crop"][1]),
                    "w": float(qr["crop"][2]),
                    "h": float(qr["crop"][3]),
                    "out": f"qr_{idx + 1}.png",
                }
                for idx, qr in enumerate(qr_specs)
            ]
            job = {
                "id": item["id"],
                "kind": "pdf" if pdf_rel else "image",
                "outDir": str(tmp_root / item["id"]),
                "pageWidth": 1150,
                "qrWidth": 600,
                "jpegQuality": 80,
                "crops": crops_payload,
            }
            if pdf_rel:
                job["pdfPath"] = str(src_path)
            else:
                job["imagePath"] = str(src_path)
            render_jobs.append(job)

        rendered_map = render_pdfs_batch(render_jobs, tmp_root / "manifest.json")

        for item in src.get("items", []):
            out_item = {k: v for k, v in item.items() if k not in ("pdf", "image", "qrs")}
            out_item["pages"] = []
            out_item["qrs"] = []

            has_media = bool(item.get("pdf") or item.get("image"))
            qr_specs = item.get("qrs", [])
            if has_media:
                item_tmp = tmp_root / item["id"]
                rendered = rendered_map.get(item["id"], {})
                pages = rendered.get("pages", [])
                if isinstance(pages, dict):
                    pages = [pages]

                for pg in pages:
                    pg_file = item_tmp / pg["file"]
                    raw = pg_file.read_bytes()
                    asset_id = f"{item['id']}:p{pg['page']}"
                    enc_name, enc_blob = encrypt_asset(asset_id, raw, cek)
                    (OUT_DIR / enc_name).write_bytes(enc_blob)
                    written_files.add(enc_name)
                    total_asset_bytes += len(enc_blob)
                    out_item["pages"].append({
                        "p": int(pg["page"]),
                        "f": enc_name,
                        "mime": "image/jpeg",
                        "w": int(pg["width"]),
                        "h": int(pg["height"]),
                    })
                    if preview_dir:
                        preview_dir.mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(pg_file, preview_dir / f"{item['id']}_p{pg['page']}.jpg")

                for idx, qr in enumerate(qr_specs):
                    qr_file = item_tmp / f"qr_{idx + 1}.png"
                    if not qr_file.is_file():
                        raise FileNotFoundError(f"QR crop not generated for {item['id']} #{idx + 1}")
                    raw = qr_file.read_bytes()
                    asset_id = f"{item['id']}:qr{idx + 1}"
                    enc_name, enc_blob = encrypt_asset(asset_id, raw, cek)
                    (OUT_DIR / enc_name).write_bytes(enc_blob)
                    written_files.add(enc_name)
                    total_asset_bytes += len(enc_blob)
                    out_item["qrs"].append({
                        "label": qr.get("label", f"Билет {idx + 1}"),
                        "code": qr.get("code", ""),
                        "codeLabel": qr.get("codeLabel", "Код"),
                        "f": enc_name,
                        "mime": "image/png",
                    })
                    if preview_dir:
                        preview_dir.mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(qr_file, preview_dir / f"{item['id']}_qr{idx + 1}.png")

            out_items.append(out_item)

    sync_cfg = None
    if SYNC_FILE.is_file():
        raw_sync = json.loads(SYNC_FILE.read_text(encoding="utf-8"))
        if isinstance(raw_sync, dict):
            gist_id = str(raw_sync.get("gistId") or "").strip()
            token = str(raw_sync.get("token") or "").strip()
            if gist_id and token:
                sync_cfg = {"gistId": gist_id, "token": token}

    index_payload = {
        "v": 1,
        "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "cek": base64.b64encode(cek).decode("ascii"),
        "passengers": src.get("passengers", []),
        "stays": src.get("stays", []),
        "items": out_items,
    }
    if sync_cfg is not None:
        index_payload["sync"] = sync_cfg
    index_bytes = json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    index_blob = encrypt_index(index_bytes, passphrase)
    (OUT_DIR / "index.enc").write_bytes(index_blob)
    written_files.add("index.enc")

    # Remove stale .enc files from data/vault/
    for old in OUT_DIR.glob("*.enc"):
        if old.name not in written_files:
            old.unlink()

    all_enc = sorted(written_files)
    total_kb = (total_asset_bytes + len(index_blob)) / 1024.0
    print(f"Vault packed successfully: {len(all_enc)} encrypted files ({total_kb:.1f} KB total)")
    if sync_cfg is not None:
        print(f"Checklist sync embedded (secret gist {sync_cfg['gistId']})")
    else:
        print("Checklist sync: not embedded (add gistId + token to bookings/.vault-sync.json)")
    print("Files for sw.js SHELL:")
    for name in all_enc:
        print(f"  './data/vault/{name}',")
    print("")
    print(f"Unlock key saved locally (gitignored): {PASS_FILE}")
    print(f"Web / Telegram link: {PUBLIC_URL}#unlock={passphrase}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Pack encrypted EuroTour bookings vault into data/vault/")
    ap.add_argument("--rotate-key", action="store_true", help="Generate a brand-new unlock key and CEK")
    ap.add_argument("--passphrase", default=None, help="Explicit unlock passphrase to use and save locally")
    ap.add_argument("--preview-dir", type=Path, default=None, help="Optional local scratch dir to inspect rendered JPEGs/QRs")
    args = ap.parse_args()
    return pack(rotate=args.rotate_key, override_pass=args.passphrase, preview_dir=args.preview_dir)


if __name__ == "__main__":
    raise SystemExit(main())
