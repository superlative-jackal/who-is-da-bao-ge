import asyncio
import base64
import hashlib
import json
import mimetypes
import os
import struct
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).parent.resolve()
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_PLAYERS = 4

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

# rooms[room_id] = { "mode": "limited", "host": pid, "clients": { pid: { "writer": w, "hero": "frost", "name": "玩家1" } } }
rooms = {}
next_pid = 1


async def ws_send(writer, obj):
    payload = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    header = bytearray([0x81])
    n = len(payload)
    if n < 126:
        header.append(n)
    elif n < 65536:
        header.append(126)
        header.extend(struct.pack("!H", n))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", n))
    try:
        writer.write(bytes(header) + payload)
        await writer.drain()
    except Exception:
        pass


async def ws_recv(reader):
    b1, b2 = await reader.readexactly(2)
    opcode = b1 & 0x0F
    if opcode == 0x8:
        return None
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", await reader.readexactly(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", await reader.readexactly(8))[0]
    mask_key = await reader.readexactly(4) if masked else b"\x00\x00\x00\x00"
    data = bytearray(await reader.readexactly(length))
    if masked:
        for i in range(length):
            data[i] ^= mask_key[i % 4]
    if opcode == 0x9:  # ping -> pong
        return "__PING__"
    return data.decode("utf-8", errors="ignore")


async def broadcast_room(room_id, obj, exclude_pid=None):
    room = rooms.get(room_id)
    if not room:
        return
    for pid, client in list(room["clients"].items()):
        if pid != exclude_pid:
            await ws_send(client["writer"], obj)


async def send_room_state(room_id):
    room = rooms.get(room_id)
    if not room:
        return
    players = [
        {
            "id": pid,
            "hero": c["hero"],
            "name": c["name"],
            "role": c.get("role", "fighter"),
            "team": c.get("team", "red"),
            "isHost": pid == room["host"],
        }
        for pid, c in room["clients"].items()
    ]
    await broadcast_room(room_id, {
        "type": "room_state",
        "roomId": room_id,
        "mode": room["mode"],
        "format": room.get("format", "ffa"),
        "hostId": room["host"],
        "matchActive": room.get("match_active", False),
        "players": players,
    })


async def handle_ws(reader, writer, query_str):
    global next_pid
    params = urllib.parse.parse_qs(query_str)
    room_id = (params.get("room", ["306A"])[0] or "306A").upper()[:12]

    if room_id not in rooms:
        rooms[room_id] = {"mode": "limited", "format": "ffa", "host": None, "match_active": False, "clients": {}}

    room = rooms[room_id]
    if len(room["clients"]) >= MAX_PLAYERS:
        await ws_send(writer, {"type": "error", "message": "房间已满（最多4人）"})
        writer.close()
        return

    pid = next_pid
    next_pid += 1
    if room["host"] is None:
        room["host"] = pid

    fighters = sum(1 for c in room["clients"].values() if c.get("role", "fighter") == "fighter")
    default_role = "spectator" if (room.get("format") == "duel" and fighters >= 2) else "fighter"
    red_cnt = sum(1 for c in room["clients"].values() if c.get("team") == "red")
    blue_cnt = sum(1 for c in room["clients"].values() if c.get("team") == "blue")
    default_team = "red" if red_cnt <= blue_cnt else "blue"

    room["clients"][pid] = {
        "writer": writer,
        "hero": "frost",
        "name": f"大爆哥#{pid}",
        "role": default_role,
        "team": default_team,
    }

    await ws_send(writer, {"type": "welcome", "playerId": pid, "roomId": room_id})
    await send_room_state(room_id)

    try:
        while True:
            msg_str = await ws_recv(reader)
            if msg_str is None:
                break
            if msg_str == "__PING__":
                continue
            try:
                msg = json.loads(msg_str)
            except Exception:
                continue

            mtype = msg.get("type")
            if mtype == "select_hero":
                room["clients"][pid]["hero"] = msg.get("hero", "frost")
                if msg.get("name"):
                    room["clients"][pid]["name"] = str(msg["name"])[:16]
                if msg.get("role") in ("fighter", "spectator"):
                    if msg["role"] == "fighter" and room.get("format") == "duel":
                        fighters = sum(1 for k, c in room["clients"].items() if k != pid and c.get("role") == "fighter")
                        if fighters < 2:
                            room["clients"][pid]["role"] = "fighter"
                    else:
                        room["clients"][pid]["role"] = msg["role"]
                if msg.get("team") in ("red", "blue"):
                    room["clients"][pid]["team"] = msg["team"]
                await send_room_state(room_id)
            elif mtype == "set_mode" and pid == room["host"]:
                room["mode"] = msg.get("mode", "limited")
                if msg.get("format") in ("ffa", "duel", "team"):
                    room["format"] = msg["format"]
                await send_room_state(room_id)
            elif mtype == "start_match" and pid == room["host"]:
                room["match_active"] = True
                await broadcast_room(room_id, {"type": "match_start", "mode": room["mode"], "format": room.get("format", "ffa")})
            elif mtype == "match_begin" and pid == room["host"]:
                room["match_active"] = True
                await broadcast_room(room_id, {"type": "match_begin", "mode": room["mode"], "format": room.get("format", "ffa")})
            elif mtype == "kick" and pid == room["host"]:
                target_pid = msg.get("targetId")
                if target_pid in room["clients"] and target_pid != pid:
                    tc = room["clients"].pop(target_pid)
                    await ws_send(tc["writer"], {"type": "kicked"})
                    try:
                        tc["writer"].close()
                    except Exception:
                        pass
                    await broadcast_room(room_id, {"type": "player_left", "playerId": target_pid})
                    await send_room_state(room_id)
            elif mtype == "time_stop" and pid == room["host"]:
                await broadcast_room(room_id, {"type": "time_stop", "active": bool(msg.get("active")), "hostId": pid})
            elif mtype == "announce":
                await broadcast_room(room_id, {"type": "announce", "text": str(msg.get("text", ""))[:80], "fromName": room["clients"][pid]["name"]})
            elif mtype == "match_over":
                room["match_active"] = False
                await broadcast_room(room_id, {"type": "match_over", "rankings": msg.get("rankings", [])})
            elif mtype == "kill":
                msg["from"] = pid
                await broadcast_room(room_id, msg)
            elif mtype == "chat":
                await broadcast_room(room_id, {
                    "type": "chat",
                    "fromName": room["clients"][pid]["name"],
                    "text": str(msg.get("text", ""))[:60],
                })
            elif mtype in ("state", "throw_nade", "damage", "respawn", "leave_match", "sword_slash", "local_timestop", "decoy_spawn", "decoy_break", "team_round_win"):
                msg["from"] = pid
                await broadcast_room(room_id, msg, exclude_pid=pid)
    except (asyncio.IncompleteReadError, ConnectionResetError):
        pass
    finally:
        room = rooms.get(room_id)
        if room and pid in room["clients"]:
            del room["clients"][pid]
            if not room["clients"]:
                del rooms[room_id]
            else:
                if room["host"] == pid:
                    room["host"] = next(iter(room["clients"]))
                await broadcast_room(room_id, {"type": "player_left", "playerId": pid})
                await send_room_state(room_id)
        try:
            writer.close()
        except Exception:
            pass


async def handle_http(reader, writer):
    try:
        raw = await reader.readuntil(b"\r\n\r\n")
    except Exception:
        writer.close()
        return

    lines = raw.decode("utf-8", errors="ignore").split("\r\n")
    if not lines:
        writer.close()
        return

    parts = lines[0].split(" ")
    if len(parts) < 2:
        writer.close()
        return
    method, raw_path = parts[0], parts[1]
    parsed = urllib.parse.urlparse(raw_path)
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()

    if parsed.path == "/ws" and headers.get("upgrade", "").lower() == "websocket":
        key = headers.get("sec-websocket-key", "")
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        )
        writer.write(resp.encode("ascii"))
        await writer.drain()
        await handle_ws(reader, writer, parsed.query)
        return

    if parsed.path == "/healthz":
        body = b"OK"
        writer.write(
            f"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body
        )
        await writer.drain()
        writer.close()
        return

    rel = urllib.parse.unquote(parsed.path.lstrip("/")) or "index.html"
    target = (ROOT / rel).resolve()
    if not str(target).startswith(str(ROOT)) or not target.is_file():
        body = b"404 Not Found"
        writer.write(
            f"HTTP/1.1 404 Not Found\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body
        )
        await writer.drain()
        writer.close()
        return

    ctype, _ = mimetypes.guess_type(str(target))
    ctype = ctype or "application/octet-stream"
    data = target.read_bytes()
    header = (
        f"HTTP/1.1 200 OK\r\n"
        f"Content-Type: {ctype}\r\n"
        f"Content-Length: {len(data)}\r\n"
        f"Cache-Control: no-cache\r\n"
        f"Connection: close\r\n\r\n"
    ).encode("ascii")
    writer.write(header + data)
    await writer.drain()
    writer.close()


async def main():
    port = int(os.environ.get("PORT", "8055"))
    server = await asyncio.start_server(handle_http, "0.0.0.0", port)
    print(f"谁是大爆哥服务器已启动: http://0.0.0.0:{port}/")
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
