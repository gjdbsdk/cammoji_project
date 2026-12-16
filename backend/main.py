import asyncio
import json
import threading
import time
from collections import deque
from pathlib import Path

import cv2
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from ultralytics import YOLO

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

model = YOLO("yolo11n.pt")

COCO_EMOJI_MAP = {
    "person": "👤", "bicycle": "🚲", "car": "🚗", "motorcycle": "🏍️",
    "airplane": "✈️", "bus": "🚌", "train": "🚆", "truck": "🚚", "boat": "🛥️",
    "traffic light": "🚦", "fire hydrant": "🧯", "stop sign": "🛑",
    "parking meter": "🅿️", "bench": "🪑", "bird": "🐦", "cat": "🐱",
    "dog": "🐶", "horse": "🐴", "sheep": "🐑", "cow": "🐮", "elephant": "🐘",
    "bear": "🐻", "zebra": "🦓", "giraffe": "🦒", "backpack": "🎒",
    "umbrella": "☂️", "handbag": "👜", "tie": "👔", "suitcase": "🧳",
    "frisbee": "🥏", "skis": "🎿", "snowboard": "🏂", "sports ball": "⚽",
    "kite": "🪁", "baseball bat": "🏏", "baseball glove": "🧤",
    "skateboard": "🛹", "surfboard": "🏄", "tennis racket": "🎾",
    "bottle": "🍾", "wine glass": "🍷", "cup": "☕", "fork": "🍴",
    "knife": "🔪", "spoon": "🥄", "bowl": "🥣", "banana": "🍌",
    "apple": "🍎", "sandwich": "🥪", "orange": "🍊", "broccoli": "🥦",
    "carrot": "🥕", "hot dog": "🌭", "pizza": "🍕", "donut": "🍩",
    "cake": "🎂", "chair": "🪑", "couch": "🛋️", "potted plant": "🪴",
    "bed": "🛏️", "dining table": "🍽️", "toilet": "🚽", "tv": "📺",
    "laptop": "💻", "mouse": "🖱️", "remote": "📱", "keyboard": "⌨️",
    "cell phone": "📱", "microwave": "📻", "oven": "🍳", "toaster": "🍞",
    "sink": "🚰", "refrigerator": "🧊", "book": "📖", "clock": "⏰",
    "vase": "🏺", "scissors": "✂️", "teddy bear": "🧸", "hair drier": "💨",
    "toothbrush": "🪥",
}

active_websockets: list[WebSocket] = []
main_loop = None

state = {
    "source": "0",
    "source_changed": False,
    "use_stabilizer": True,
    "window_n": 10,
    "threshold_k": 6,
    "latest_jpeg": None,
}


class ConfigReq(BaseModel):
    source: str | None = None
    use_stabilizer: bool | None = None


@app.get("/api/videos")
def list_videos():
    """프로젝트 루트의 videos/ 폴더에서 .mp4 목록 반환"""
    video_dir = Path("videos")
    if not video_dir.exists():
        video_dir = Path("../videos")
    if not video_dir.exists():
        return {"videos": []}
    files = sorted([str(p.as_posix()) for p in video_dir.glob("*.mp4")])
    return {"videos": files}


@app.post("/api/config")
def update_config(req: ConfigReq):
    if req.source is not None and req.source != state["source"]:
        state["source"] = req.source
        state["source_changed"] = True
    if req.use_stabilizer is not None:
        state["use_stabilizer"] = req.use_stabilizer
    return {
        "ok": True,
        "source": state["source"],
        "use_stabilizer": state["use_stabilizer"],
    }


def generate_mjpeg():
    while True:
        if state["latest_jpeg"] is not None:
            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n" + state["latest_jpeg"] + b"\r\n"
            )
        time.sleep(0.033)


@app.get("/video_feed")
def video_feed():
    return StreamingResponse(
        generate_mjpeg(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    active_websockets.append(websocket)
    try:
        while True:
            await asyncio.sleep(1)
    except WebSocketDisconnect:
        if websocket in active_websockets:
            active_websockets.remove(websocket)


async def broadcast_detection(
    detected_classes: list[str],
    detected_emojis: list[str],
    detected_items: list[dict],
):
    if active_websockets:
        message = json.dumps({
            "classes": detected_classes,
            "emojis": detected_emojis,
            "items": detected_items,
        })
        for ws in list(active_websockets):
            try:
                await ws.send_text(message)
            except Exception:
                pass


def open_capture(source: str):
    src = int(source) if source.isdigit() else source
    return cv2.VideoCapture(src)


def camera_loop():
    cap = open_capture(state["source"])
    history: deque[set[str]] = deque(maxlen=state["window_n"])
    last_coords: dict[str, tuple[float, float]] = {}

    last_update_time = time.time()
    UPDATE_INTERVAL = 0.1

    print("🚀 캠모지 백엔드 시작 (웹 UI에서 영상과 아바타를 확인하세요)")

    while True:
        if state["source_changed"]:
            cap.release()
            cap = open_capture(state["source"])
            history.clear()
            last_coords.clear()
            state["source_changed"] = False

        if not cap.isOpened():
            time.sleep(0.2)
            continue

        ret, frame = cap.read()
        if not ret:
            if not state["source"].isdigit():
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                history.clear()
                last_coords.clear()
                continue
            time.sleep(0.05)
            continue

        frame_h, frame_w = frame.shape[:2]
        results = model(frame, conf=0.45, verbose=False)
        raw_classes = set()
        frame_coords: dict[str, tuple[float, float]] = {}
        best_conf: dict[str, float] = {}

        for result in results:
            for box in result.boxes:
                cls_id = int(box.cls[0])
                class_name = model.names[cls_id]
                conf = float(box.conf[0])
                raw_classes.add(class_name)

                x1, y1, x2, y2 = map(int, box.xyxy[0])
                if conf > best_conf.get(class_name, -1.0):
                    cx = round(((x1 + x2) / 2.0) / frame_w, 4)
                    cy = round(((y1 + y2) / 2.0) / frame_h, 4)
                    frame_coords[class_name] = (cx, cy)
                    best_conf[class_name] = conf

                cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 2)
                cv2.putText(
                    frame,
                    f"{class_name} {conf:.2f}",
                    (x1, max(y1 - 10, 20)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.6,
                    (0, 255, 0),
                    2,
                )

        last_coords.update(frame_coords)

        history.append(raw_classes)
        if state["use_stabilizer"]:
            counts: dict[str, int] = {}
            for frame_set in history:
                for cls in frame_set:
                    counts[cls] = counts.get(cls, 0) + 1
            final_classes = sorted(
                [cls for cls, cnt in counts.items() if cnt >= state["threshold_k"]]
            )
        else:
            final_classes = sorted(list(raw_classes))

        final_emojis = sorted(
            list({COCO_EMOJI_MAP.get(cls, "📦") for cls in final_classes})
        )

        final_items = []
        for cls in final_classes:
            cx, cy = last_coords.get(cls, (0.5, 0.5))
            final_items.append({
                "class_name": cls,
                "emoji": COCO_EMOJI_MAP.get(cls, "📦"),
                "x": cx,
                "y": cy,
            })

        ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
        if ok:
            state["latest_jpeg"] = buf.tobytes()

        current_time = time.time()
        if current_time - last_update_time >= UPDATE_INTERVAL:
            if main_loop and main_loop.is_running():
                asyncio.run_coroutine_threadsafe(
                    broadcast_detection(final_classes, final_emojis, final_items),
                    main_loop,
                )
            last_update_time = current_time

        if not state["source"].isdigit():
            time.sleep(0.03)


@app.on_event("startup")
async def startup_event():
    global main_loop
    main_loop = asyncio.get_event_loop()
    cam_thread = threading.Thread(target=camera_loop, daemon=True)
    cam_thread.start()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=False)