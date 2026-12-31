# SPDX-License-Identifier: GPL-2.0-or-later
"""
Built-in Indonesian Subtitle & In-Game Button Prompts Patcher
for Kamen Rider: Memory of Heroes (CUSA17374)
Pure-Python Unity 2017.4.40f1 SerializedFile Patcher (Zero External Dependencies)
Project Lead: AO Zero | Community Partner: Bakka Sub (https://www.bakkasub.my.id)

Safely patches Media/sharedassets0.assets from a single untouched vanilla backup:
  1. Subtitle Localization (MonoBehaviour):
     - path_id 351: help_list     (tutorials, form/item help)
     - path_id 353: menu_text     (UI menus, skills, descriptions, system text)
     - path_id 358: mission_talk  (story & in-game dialogue subtitles)
     - path_id 359: name_text     (character, Rider, form, and enemy names)
  2. In-Game Controller Button Prompts (PlayStation <-> Xbox):
     - Texture2D StreamData swaps:
       UI_Button✕ (30) <- UI_ButtonA (34)
       UI_Button◯ (45) <- UI_ButtonB (27)
       UI_Button□ (46) <- UI_ButtonX (47)
       UI_Button△ (42) <- UI_ButtonY (21)
     - Button prompt labels in help_list (351) & menu_text (353):
       ✕/× -> A, ○/◯ -> B, □ -> X, △ -> Y, L1/R1 -> LB/RB, L2/R2 -> LT/RT, L3/R3 -> LS/RS
"""

import hashlib
import json
import os
import re
import shutil
import struct
import threading
from pathlib import Path
from typing import Callable, Optional

_SYNC_LOCK = threading.Lock()

TARGET_REL = Path("Media") / "sharedassets0.assets"
TEXT_PATH_IDS = {
    351: "help_list",
    353: "menu_text",
    358: "mission_talk",
    359: "name_text",
}

# Target PS4 Texture2D path_id -> Donor Xbox/ABXY Texture2D path_id in sharedassets0.assets
XBOX_TEXTURE_SWAPS = {
    30: 34,  # UI_Button✕ -> UI_ButtonA
    45: 27,  # UI_Button◯ -> UI_ButtonB
    46: 47,  # UI_Button□ -> UI_ButtonX
    42: 21,  # UI_Button△ -> UI_ButtonY
}

_XBOX_TEXT_RULES = [
    # Explicit PlayStation glyphs
    (re.compile(r"✕"), "A"),
    (re.compile(r"[◯○]"), "B"),
    (re.compile(r"□"), "X"),
    (re.compile(r"△"), "Y"),
    # Multiplication sign '×' ONLY when used as Cross button prompt
    (re.compile(r"(Tombol\s*)×", re.I), r"\1A"),
    (re.compile(r"×(\s*button)", re.I), r"A\1"),
    (re.compile(r"×(ボタン)"), r"A\1"),
    (re.compile(r"【×】"), "【A】"),
    # Shoulder, trigger & stick buttons
    (re.compile(r"\bL1\b"), "LB"),
    (re.compile(r"\bR1\b"), "RB"),
    (re.compile(r"\bL2\b"), "LT"),
    (re.compile(r"\bR2\b"), "RT"),
    (re.compile(r"\bL3\b"), "LS"),
    (re.compile(r"\bR3\b"), "RS"),
    (re.compile(r"\bOPTIONS\s+button\b", re.I), "Menu button"),
    (re.compile(r"\bTombol\s+OPTIONS\b", re.I), "Tombol Menu"),
    (re.compile(r"\bTouch\s*pad\s+button\b", re.I), "View button"),
]


def _convert_text_to_xbox(text: str) -> str:
    if not text:
        return text
    out = text
    for pat, rep in _XBOX_TEXT_RULES:
        out = pat.sub(rep, out)
    return out


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _align4(n: int) -> int:
    return (n + 3) & ~3


def _align8(n: int) -> int:
    return (n + 7) & ~7


def _read_u_str(buf: bytes, off: int):
    slen, = struct.unpack_from("<I", buf, off)
    off += 4
    s = buf[off:off + slen].decode("utf-8", "strict")
    off += _align4(slen)
    return s, off


def _write_u_str(out: bytearray, s: str):
    if "\\n" in s:
        s = s.replace("\\n", "\n")
    if "\\N" in s:
        s = s.replace("\\N", "\n")
    raw = s.encode("utf-8")
    out += struct.pack("<I", len(raw))
    out += raw
    pad = _align4(len(raw)) - len(raw)
    if pad:
        out += b"\x00" * pad


def _swap_tex2d_body(target_chunk: bytes, donor_chunk: bytes) -> bytes:
    """Keep target Texture2D m_Name intact while copying donor Texture2D metadata/StreamData."""
    t_name, t_off = _read_u_str(target_chunk, 0)
    _d_name, d_off = _read_u_str(donor_chunk, 0)
    out = bytearray()
    _write_u_str(out, t_name)
    out += donor_chunk[d_off:]
    return bytes(out)


def _patch_kv5(buf: bytes, mapping: dict, xbox_prompts: bool = False) -> tuple[bytes, int]:
    """Patch menu_text (353) or name_text (359): key + string[5]."""
    out = bytearray(buf[:28])
    name, off = _read_u_str(buf, 28)
    _write_u_str(out, name)
    count, = struct.unpack_from("<I", buf, off)
    off += 4
    out += struct.pack("<I", count)

    replaced = 0
    for _ in range(count):
        key, off = _read_u_str(buf, off)
        lcnt, = struct.unpack_from("<I", buf, off)
        off += 4
        langs = []
        for _ in range(lcnt):
            s, off = _read_u_str(buf, off)
            langs.append(s)
        if len(langs) > 1 and mapping and key in mapping and mapping[key]:
            langs[1] = mapping[key]
            replaced += 1
        if xbox_prompts:
            langs = [_convert_text_to_xbox(s) for s in langs]
        _write_u_str(out, key)
        out += struct.pack("<I", len(langs))
        for s in langs:
            _write_u_str(out, s)

    if off != len(buf):
        raise ValueError(f"kv5 parse mismatch for {name}: {off} != {len(buf)}")
    return bytes(out), replaced


def _patch_mission_talk(buf: bytes, mapping: dict) -> tuple[bytes, int]:
    """Patch mission_talk (358): talk_id + speaker + uint32 + uint32 + string[5]."""
    out = bytearray(buf[:28])
    name, off = _read_u_str(buf, 28)
    _write_u_str(out, name)
    count, = struct.unpack_from("<I", buf, off)
    off += 4
    out += struct.pack("<I", count)

    replaced = 0
    for _ in range(count):
        tid, off = _read_u_str(buf, off)
        spk, off = _read_u_str(buf, off)
        f1, f2 = struct.unpack_from("<II", buf, off)
        off += 8
        lcnt, = struct.unpack_from("<I", buf, off)
        off += 4
        langs = []
        for _ in range(lcnt):
            s, off = _read_u_str(buf, off)
            langs.append(s)
        if len(langs) > 1 and mapping and tid in mapping and mapping[tid]:
            langs[1] = mapping[tid]
            replaced += 1
        _write_u_str(out, tid)
        _write_u_str(out, spk)
        out += struct.pack("<II", f1, f2)
        out += struct.pack("<I", len(langs))
        for s in langs:
            _write_u_str(out, s)

    if off != len(buf):
        raise ValueError(f"mission_talk parse mismatch: {off} != {len(buf)}")
    return bytes(out), replaced


def _patch_help_list(buf: bytes, mapping: dict, xbox_prompts: bool = False) -> tuple[bytes, int]:
    """Patch help_list (351): hid + uint32 + uint32 + sub_array(skey + string[5])."""
    out = bytearray(buf[:28])
    name, off = _read_u_str(buf, 28)
    _write_u_str(out, name)
    count, = struct.unpack_from("<I", buf, off)
    off += 4
    out += struct.pack("<I", count)

    replaced = 0
    for _ in range(count):
        hid, off = _read_u_str(buf, off)
        f1, f2 = struct.unpack_from("<II", buf, off)
        off += 8
        scnt, = struct.unpack_from("<I", buf, off)
        off += 4
        _write_u_str(out, hid)
        out += struct.pack("<III", f1, f2, scnt)
        for _ in range(scnt):
            skey, off = _read_u_str(buf, off)
            lcnt, = struct.unpack_from("<I", buf, off)
            off += 4
            langs = []
            for _ in range(lcnt):
                s, off = _read_u_str(buf, off)
                langs.append(s)
            full_key = f"{hid}:{skey}"
            if len(langs) > 1 and mapping and full_key in mapping and mapping[full_key]:
                langs[1] = mapping[full_key]
                replaced += 1
            if xbox_prompts:
                langs = [_convert_text_to_xbox(s) for s in langs]
            _write_u_str(out, skey)
            out += struct.pack("<I", len(langs))
            for s in langs:
                _write_u_str(out, s)

    if off != len(buf):
        raise ValueError(f"help_list parse mismatch: {off} != {len(buf)}")
    return bytes(out), replaced


def _rebuild_unity_serialized_file(raw: bytes, patch_tables: dict, xbox_prompts: bool = False) -> tuple[bytes, int]:
    """Rebuild Unity 2017.4 SerializedFile (v17) with optional Indo text & Xbox button swaps."""
    metadata_size, file_size, version, data_offset = struct.unpack_from(">IIII", raw, 0)
    if version != 17:
        raise ValueError(f"Unsupported Unity SerializedFile version: {version} (expected 17)")

    pos = 16
    endian = raw[pos]
    pos += 4
    fmt = "<" if endian == 0 else ">"

    end_str = raw.index(b"\x00", pos)
    pos = end_str + 1
    target_platform, enable_type_tree = struct.unpack_from(fmt + "i?", raw, pos)
    pos += 5
    type_count, = struct.unpack_from(fmt + "i", raw, pos)
    pos += 4

    for _ in range(type_count):
        class_id, _is_stripped, _script_idx = struct.unpack_from(fmt + "i?h", raw, pos)
        pos += 7
        if class_id == 114:
            pos += 16
        pos += 16
        if enable_type_tree:
            num_nodes, str_buf_len = struct.unpack_from(fmt + "ii", raw, pos)
            pos += 8 + num_nodes * 24 + str_buf_len

    obj_count, = struct.unpack_from(fmt + "i", raw, pos)
    pos += 4
    obj_table_start = _align4(pos)

    objects = []
    by_pid = {}
    pos = obj_table_start
    for _ in range(obj_count):
        pos = _align4(pos)
        entry_off = pos
        path_id, byte_start, byte_size, type_id = struct.unpack_from(fmt + "qIII", raw, pos)
        pos += 20
        item = {
            "entry_off": entry_off,
            "path_id": path_id,
            "byte_start": byte_start,
            "byte_size": byte_size,
            "type_id": type_id,
        }
        objects.append(item)
        by_pid[path_id] = item

    header_meta = bytearray(raw[:data_offset])
    ordered = sorted(range(len(objects)), key=lambda i: objects[i]["byte_start"])
    data_blob = bytearray()
    total_replaced = 0

    for idx in ordered:
        obj = objects[idx]
        pid = obj["path_id"]
        orig_abs = data_offset + obj["byte_start"]
        chunk = raw[orig_abs:orig_abs + obj["byte_size"]]

        if xbox_prompts and pid in XBOX_TEXTURE_SWAPS:
            donor = by_pid.get(XBOX_TEXTURE_SWAPS[pid])
            if donor:
                d_abs = data_offset + donor["byte_start"]
                d_chunk = raw[d_abs:d_abs + donor["byte_size"]]
                chunk = _swap_tex2d_body(chunk, d_chunk)

        if pid in TEXT_PATH_IDS:
            table_name = TEXT_PATH_IDS[pid]
            mapping = (patch_tables or {}).get(table_name, {})
            if mapping or (xbox_prompts and pid in (351, 353)):
                if pid == 351:
                    chunk, rep = _patch_help_list(chunk, mapping, xbox_prompts=xbox_prompts)
                elif pid == 353:
                    chunk, rep = _patch_kv5(chunk, mapping, xbox_prompts=xbox_prompts)
                elif pid == 359 and mapping:
                    chunk, rep = _patch_kv5(chunk, mapping, xbox_prompts=False)
                elif pid == 358 and mapping:
                    chunk, rep = _patch_mission_talk(chunk, mapping)
                else:
                    rep = 0
                total_replaced += rep

        aligned_start = _align8(len(data_blob))
        if aligned_start > len(data_blob):
            data_blob += b"\x00" * (aligned_start - len(data_blob))

        obj["new_byte_start"] = aligned_start
        obj["new_byte_size"] = len(chunk)
        data_blob += chunk

    for obj in objects:
        struct.pack_into(
            fmt + "qIII",
            header_meta,
            obj["entry_off"],
            obj["path_id"],
            obj["new_byte_start"],
            obj["new_byte_size"],
            obj["type_id"],
        )

    new_file_size = data_offset + len(data_blob)
    struct.pack_into(">I", header_meta, 4, new_file_size)

    return bytes(header_meta) + bytes(data_blob), total_replaced


def get_backup_dir(base_dir: Path) -> Path:
    return Path(base_dir) / "bin" / "user" / "vanilla_backup"


def get_patch_file(patches_dir: Path) -> Path:
    return Path(patches_dir) / "id_patch.json"


def get_indo_patch_status(game_dir: Path, base_dir: Path, patches_dir: Path) -> dict:
    game_dir = Path(game_dir)
    base_dir = Path(base_dir)
    patch_file = get_patch_file(patches_dir)
    backup_dir = get_backup_dir(base_dir)
    target_file = game_dir / TARGET_REL
    backup_file = backup_dir / TARGET_REL
    state_file = backup_dir / "patch_state.json"

    patch_available = patch_file.is_file()
    version = "1.0.0"
    author = "AO Zero & Bakka Sub"
    translated_count = 0

    if patch_available:
        try:
            meta = json.loads(patch_file.read_text(encoding="utf-8"))
            version = meta.get("patch_version", version)
            author = meta.get("author", author)
            tables = meta.get("tables", {})
            translated_count = sum(len(v) for v in tables.values() if isinstance(v, dict))
        except Exception:
            pass

    applied = False
    prompt_style = "ps"
    if state_file.is_file():
        try:
            st = json.loads(state_file.read_text(encoding="utf-8"))
            applied = bool(st.get("applied", False))
            prompt_style = st.get("prompt_style", "ps")
        except Exception:
            pass

    return {
        "applied": applied and target_file.is_file(),
        "prompt_style": prompt_style if target_file.is_file() else "ps",
        "patch_available": patch_available,
        "game_found": target_file.is_file(),
        "backup_exists": backup_file.is_file(),
        "version": version,
        "author": author,
        "translated_count": translated_count,
    }


def sync_game_assets(
    game_dir: Path,
    base_dir: Path,
    patches_dir: Path,
    indo_enabled: bool = False,
    prompt_style: str = "ps",
    progress_cb: Optional[Callable[[str], None]] = None,
    force: bool = False,
) -> dict:
    """
    Unified idempotent asset builder for Media/sharedassets0.assets.
    Combines Indo Subtitle Patch (On/Off) + In-Game Button Prompts ('ps' or 'xbox')
    from the single pristine vanilla backup. Serialized with _SYNC_LOCK.
    """
    with _SYNC_LOCK:
        return _sync_game_assets_locked(
            game_dir, base_dir, patches_dir, indo_enabled, prompt_style, progress_cb, force
        )


def _sync_game_assets_locked(
    game_dir: Path,
    base_dir: Path,
    patches_dir: Path,
    indo_enabled: bool = False,
    prompt_style: str = "ps",
    progress_cb: Optional[Callable[[str], None]] = None,
    force: bool = False,
) -> dict:
    def log(msg: str):
        if progress_cb:
            progress_cb(msg)

    game_dir = Path(game_dir)
    game_dir_norm = str(game_dir.resolve())
    base_dir = Path(base_dir)
    target_file = game_dir / TARGET_REL
    backup_dir = get_backup_dir(base_dir)
    backup_file = backup_dir / TARGET_REL
    manifest_file = backup_dir / "vanilla_manifest.json"
    state_file = backup_dir / "patch_state.json"

    want_indo = bool(indo_enabled)
    want_style = "xbox" if str(prompt_style).lower() == "xbox" else "ps"

    if not target_file.is_file():
        return {"success": False, "applied": False, "prompt_style": "ps", "message": f"File game tidak ditemukan: {target_file}"}

    # Fast-path: if patch_state already matches desired state and same game_dir, skip I/O
    if not force:
        if state_file.is_file():
            try:
                st = json.loads(state_file.read_text(encoding="utf-8"))
                same_dir = (st.get("game_dir", "") == game_dir_norm)
                if same_dir and bool(st.get("applied", False)) == want_indo and st.get("prompt_style", "ps") == want_style:
                    return {
                        "success": True,
                        "applied": want_indo,
                        "prompt_style": want_style,
                        "skipped": True,
                        "message": "Asset state already synchronized.",
                    }
            except Exception:
                pass
        elif not want_indo and want_style == "ps":
            return {
                "success": True,
                "applied": False,
                "prompt_style": "ps",
                "skipped": True,
                "message": "Original vanilla assets active.",
            }

    # Pure vanilla restore when both Indo and Xbox prompts are OFF
    if not want_indo and want_style == "ps":
        if backup_file.is_file():
            log("[PATCH] Mengembalikan sharedassets0.assets ke Original Vanilla (PS4)...")
            tmp_target = target_file.with_suffix(".assets.tmp")
            shutil.copy2(backup_file, tmp_target)
            os.replace(tmp_target, target_file)
        if state_file.parent.is_dir():
            state_file.write_text(
                json.dumps({"applied": False, "prompt_style": "ps", "game_dir": game_dir_norm}, indent=2),
                encoding="utf-8",
            )
        return {
            "success": True,
            "applied": False,
            "prompt_style": "ps",
            "message": "File game dikembalikan ke Original (EN/JP · Tombol PlayStation).",
        }

    # Ensure pristine vanilla backup exists before any modification
    backup_dir.mkdir(parents=True, exist_ok=True)
    backup_file.parent.mkdir(parents=True, exist_ok=True)
    if not backup_file.is_file():
        log("[PATCH] Membuat backup file original (vanilla) pertama kali...")
        tmp_bak = backup_file.with_suffix(".assets.tmp")
        shutil.copy2(target_file, tmp_bak)
        os.replace(tmp_bak, backup_file)
        sha = _sha256_file(backup_file)
        manifest_file.write_text(
            json.dumps({"target": str(TARGET_REL), "sha256": sha, "size": backup_file.stat().st_size}, indent=2),
            encoding="utf-8",
        )

    tables = {}
    version = "1.0.0"
    if want_indo:
        patch_file = get_patch_file(patches_dir)
        if not patch_file.is_file():
            return {"success": False, "applied": False, "prompt_style": want_style, "message": f"File patch tidak ditemukan: {patch_file}"}
        patch_data = json.loads(patch_file.read_text(encoding="utf-8"))
        tables = patch_data.get("tables", {})
        version = patch_data.get("patch_version", "1.0.0")

    log(f"[PATCH] Menyusun sharedassets0.assets (Indo={'ON' if want_indo else 'OFF'}, Prompts={want_style.upper()})...")
    vanilla_raw = backup_file.read_bytes()
    patched_raw, replaced_count = _rebuild_unity_serialized_file(
        vanilla_raw, tables, xbox_prompts=(want_style == "xbox")
    )

    tmp_target = target_file.with_suffix(".assets.tmp")
    tmp_target.write_bytes(patched_raw)
    os.replace(tmp_target, target_file)

    state_file.write_text(
        json.dumps({
            "applied": want_indo,
            "prompt_style": want_style,
            "game_dir": game_dir_norm,
            "version": version,
            "replaced_count": replaced_count,
        }, indent=2),
        encoding="utf-8",
    )

    parts = []
    if want_indo:
        parts.append(f"Patch Bahasa Indonesia v{version} ({replaced_count} teks)")
    else:
        parts.append("Subtitle Original (EN/JP)")
    parts.append("Tombol Xbox (ABXY)" if want_style == "xbox" else "Tombol PlayStation")
    msg = "Aktif: " + " · ".join(parts)
    log(f"[PATCH] {msg}")
    return {
        "success": True,
        "applied": want_indo,
        "prompt_style": want_style,
        "replaced_count": replaced_count,
        "version": version,
        "message": msg,
    }


def apply_indo_patch(
    game_dir: Path,
    base_dir: Path,
    patches_dir: Path,
    progress_cb: Optional[Callable[[str], None]] = None,
    prompt_style: Optional[str] = None,
) -> dict:
    if prompt_style is None:
        prompt_style = get_indo_patch_status(game_dir, base_dir, patches_dir).get("prompt_style", "ps")
    return sync_game_assets(game_dir, base_dir, patches_dir, indo_enabled=True, prompt_style=prompt_style, progress_cb=progress_cb, force=True)


def restore_vanilla(
    game_dir: Path,
    base_dir: Path,
    progress_cb: Optional[Callable[[str], None]] = None,
    patches_dir: Optional[Path] = None,
    prompt_style: str = "ps",
) -> dict:
    pdir = Path(patches_dir) if patches_dir else Path(base_dir) / "patches"
    return sync_game_assets(game_dir, base_dir, pdir, indo_enabled=False, prompt_style=prompt_style, progress_cb=progress_cb, force=True)
