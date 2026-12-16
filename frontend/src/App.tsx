import {
  useEffect,
  useState,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import "./App.css";

interface DetectedItem {
  class_name: string;
  emoji: string;
  x: number;
  y: number;
}

interface DetectionPayload {
  classes: string[];
  emojis: string[];
  items?: DetectedItem[];
}

interface LogEntry {
  id: number;
  emojis: string[];
  time: string;
}

const ITEM_X_OFFSET = -8; // 소품 가로 위치 보정 (% 단위, 음수일수록 왼쪽으로 이동)
const ITEM_Y_OFFSET = -12; // 소품 세로 위치 보정 (% 단위, 음수일수록 위로 이동)

const EMOJI_MAP: Record<string, string> = {
  person: "👤",
  bicycle: "🚲",
  car: "🚗",
  motorcycle: "🏍️",
  airplane: "✈️",
  bus: "🚌",
  train: "🚆",
  truck: "🚚",
  boat: "🛥️",
  "traffic light": "🚦",
  "fire hydrant": "🧯",
  "stop sign": "🛑",
  "parking meter": "🅿️",
  bench: "🪑",
  bird: "🐦",
  cat: "🐱",
  dog: "🐶",
  horse: "🐴",
  sheep: "🐑",
  cow: "🐮",
  elephant: "🐘",
  bear: "🐻",
  zebra: "🦓",
  giraffe: "🦒",
  backpack: "🎒",
  umbrella: "☂️",
  handbag: "👜",
  tie: "👔",
  suitcase: "🧳",
  frisbee: "🥏",
  skis: "🎿",
  snowboard: "🏂",
  "sports ball": "⚽",
  kite: "🪁",
  "baseball bat": "🏏",
  "baseball glove": "🧤",
  skateboard: "🛹",
  surfboard: "🏄",
  "tennis racket": "🎾",
  bottle: "🍾",
  "wine glass": "🍷",
  cup: "☕",
  fork: "🍴",
  knife: "🔪",
  spoon: "🥄",
  bowl: "🥣",
  banana: "🍌",
  apple: "🍎",
  sandwich: "🥪",
  orange: "🍊",
  broccoli: "🥦",
  carrot: "🥕",
  "hot dog": "🌭",
  pizza: "🍕",
  donut: "🍩",
  cake: "🎂",
  chair: "🪑",
  couch: "🛋️",
  "potted plant": "🪴",
  bed: "🛏️",
  "dining table": "🍽️",
  toilet: "🚽",
  tv: "📺",
  laptop: "💻",
  mouse: "🖱️",
  remote: "📱",
  keyboard: "⌨️",
  "cell phone": "📱",
  microwave: "📻",
  oven: "🍳",
  toaster: "🍞",
  sink: "🚰",
  refrigerator: "🧊",
  book: "📖",
  clock: "⏰",
  vase: "🏺",
  scissors: "✂️",
  "teddy bear": "🧸",
  "hair drier": "💨",
  toothbrush: "🪥",
};

const BACK_ITEMS: Record<string, string> = {
  chair: "🪑",
  couch: "🛋️",
  bench: "🪑",
  bed: "🛏️",
};

const PET_ITEMS: Record<string, string> = {
  dog: "🐶",
  cat: "🐱",
  bird: "🐦",
  "teddy bear": "🧸",
  horse: "🐴",
  sheep: "🐑",
  cow: "🐮",
  elephant: "🐘",
  bear: "🐻",
  zebra: "🦓",
  giraffe: "🦒",
  "potted plant": "🪴",
};

const clampPercent = (
  ratio: number,
  min: number,
  max: number,
  mirrorX = false,
  offset = 0,
): number => {
  const pct = (mirrorX ? 1 - ratio : ratio) * 100 + offset;
  return Math.min(max, Math.max(min, pct));
};

const getPositionStyle = (
  x: number,
  y: number,
  zIndex: number,
  mirrorX = false,
  isPerson = false,
): CSSProperties => {
  const left = clampPercent(
    x,
    isPerson ? 28 : 12,
    isPerson ? 72 : 84,
    mirrorX,
    isPerson ? 0 : ITEM_X_OFFSET,
  );
  const rawTop = isPerson ? y * 100 : y * 100 + ITEM_Y_OFFSET;
  const top = Math.min(
    isPerson ? 60 : 76,
    Math.max(isPerson ? 40 : 14, rawTop),
  );

  return {
    position: "absolute",
    left: `${left}%`,
    top: `${top}%`,
    right: "auto",
    bottom: "auto",
    transform: "translate(-50%, -50%)",
    zIndex,
    transition: "left 0.12s ease-out, top 0.12s ease-out",
  };
};

export default function App() {
  const [isConnected, setIsConnected] = useState(false);
  const [classes, setClasses] = useState<string[]>([]);
  const [emojis, setEmojis] = useState<string[]>([]);
  const [items, setItems] = useState<DetectedItem[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [videos, setVideos] = useState<string[]>([]);
  const [selectedSource, setSelectedSource] = useState<string>("0");
  const [useStabilizer, setUseStabilizer] = useState<boolean>(true);
  const [streamKey, setStreamKey] = useState<number>(0);
  const lastKeyRef = useRef("");

  const isWebcam = selectedSource === "0";

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let isUnmounted = false;

    const fetchVideos = () => {
      fetch("http://127.0.0.1:8000/api/videos")
        .then((res) => res.json())
        .then((data) => setVideos(data.videos || []))
        .catch(() => {});
    };

    const connect = () => {
      if (isUnmounted) return;
      ws = new WebSocket("ws://127.0.0.1:8000/ws");

      ws.onopen = () => {
        if (isUnmounted) return;
        setIsConnected(true);
        setStreamKey((prev) => prev + 1);
        fetchVideos();
      };

      ws.onclose = () => {
        if (isUnmounted) return;
        setIsConnected(false);
        reconnectTimer = window.setTimeout(connect, 1000);
      };

      ws.onerror = () => {
        ws?.close();
      };

      ws.onmessage = (event) => {
        const data: DetectionPayload = JSON.parse(event.data);
        const incomingClasses = data.classes || [];
        const incomingEmojis = data.emojis || [];

        setClasses(incomingClasses);
        setEmojis(incomingEmojis);
        setItems(
          data.items ||
            incomingClasses.map((cls) => ({
              class_name: cls,
              emoji: EMOJI_MAP[cls] || "📦",
              x: 0.5,
              y: 0.5,
            })),
        );

        const currentKey = incomingClasses.slice().sort().join(",");
        if (incomingClasses.length > 0 && currentKey !== lastKeyRef.current) {
          lastKeyRef.current = currentKey;
          const newLog: LogEntry = {
            id: Date.now(),
            emojis: incomingEmojis,
            time: new Date().toLocaleTimeString(),
          };
          setLogs((prev) => [newLog, ...prev.slice(0, 19)]);
        }
      };
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  const handleSourceChange = async (source: string) => {
    setSelectedSource(source);
    await fetch("http://127.0.0.1:8000/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
    });
  };

  const handleToggleStabilizer = async () => {
    const next = !useStabilizer;
    setUseStabilizer(next);
    await fetch("http://127.0.0.1:8000/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ use_stabilizer: next }),
    });
  };

  const renderStage = () => {
    if (classes.length === 0) {
      return {
        content: (
          <div className="person-body" style={{ opacity: 0.4 }}>
            🫥
          </div>
        ),
        desc: "카메라에 사물을 비춰보세요",
      };
    }

    const itemMap = new Map<string, DetectedItem>();
    for (const it of items) {
      itemMap.set(it.class_name, it);
    }

    const getCoord = (cls: string) => itemMap.get(cls) || { x: 0.5, y: 0.5 };

    if (classes.includes("person")) {
      let backEmoji = "";
      let umbrellaEmoji = "";
      const actions: string[] = [];
      const frontNodes: ReactNode[] = [];

      const personPos = getCoord("person");

      // BACK_ITEMS는 좌표 이동 없이 App.css 고정 위치 유지
      for (const [cls, emoji] of Object.entries(BACK_ITEMS)) {
        if (classes.includes(cls)) {
          backEmoji = emoji;
          actions.push(emoji);
          break;
        }
      }

      if (classes.includes("umbrella")) {
        umbrellaEmoji = "☂️";
        actions.push("☂️");
      }

      for (const cls of classes) {
        if (cls === "person" || BACK_ITEMS[cls] || cls === "umbrella") continue;

        const emoji = EMOJI_MAP[cls] || "📦";
        const pos = getCoord(cls);
        actions.push(emoji);

        if (cls === "laptop") {
          frontNodes.push(
            <div
              key={cls}
              className="obj-front-laptop"
              style={getPositionStyle(pos.x, pos.y, 3, isWebcam)}
            >
              {emoji}
            </div>,
          );
        } else if (PET_ITEMS[cls]) {
          frontNodes.push(
            <div
              key={cls}
              className="obj-side-pet"
              style={getPositionStyle(pos.x, pos.y, 3, isWebcam)}
            >
              {emoji}
            </div>,
          );
        } else {
          frontNodes.push(
            <div
              key={cls}
              className="obj-front-cup"
              style={getPositionStyle(pos.x, pos.y, 3, isWebcam)}
            >
              {emoji}
            </div>,
          );
        }
      }

      return {
        content: (
          <>
            {backEmoji && <div className="obj-back-chair">{backEmoji}</div>}
            {umbrellaEmoji && (
              <div className="obj-back-umbrella">{umbrellaEmoji}</div>
            )}
            <div
              className="person-body"
              style={getPositionStyle(
                personPos.x,
                personPos.y,
                2,
                isWebcam,
                true,
              )}
            >
              👤
            </div>
            {frontNodes}
          </>
        ),
        desc:
          actions.length > 0 ? `사람 + ${actions.join(" ")}` : "사람 인식됨",
      };
    }

    const soloItems = items.slice(0, 3);
    return {
      content: (
        <>
          {soloItems.map((it) =>
            BACK_ITEMS[it.class_name] ? (
              <div key={it.class_name} className="obj-back-chair">
                {it.emoji}
              </div>
            ) : (
              <div
                key={it.class_name}
                className="solo-item"
                style={getPositionStyle(it.x, it.y, 3, isWebcam)}
              >
                {it.emoji}
              </div>
            ),
          )}
        </>
      ),
      desc: `사물 감지됨 (${emojis.join(" ")})`,
    };
  };

  const stage = renderStage();

  return (
    <>
      <header className="app-header">
        <h1 className="title">✨ Cammoji Stage</h1>
        <div className={`status-badge ${isConnected ? "connected" : ""}`}>
          <span className="status-dot" />
          <span>
            {isConnected
              ? "카메라 & 백엔드 실시간 연결됨"
              : "백엔드 연결 대기 중..."}
          </span>
        </div>
      </header>

      <main className="container">
        <div className="top-row">
          <div className="video-card">
            <div className="video-controls">
              <select
                className="source-select"
                value={selectedSource}
                onChange={(e) => handleSourceChange(e.target.value)}
              >
                <option value="0">📷 실시간 웹캠 (0)</option>
                {videos.map((v) => (
                  <option key={v} value={v}>
                    🎬 {v.split("/").pop()}
                  </option>
                ))}
              </select>

              <button
                className={`toggle-btn ${useStabilizer ? "on" : "off"}`}
                onClick={handleToggleStabilizer}
              >
                {useStabilizer ? "🛡️ 다수결 안정화 ON" : "⚡ 단일 프레임 (OFF)"}
              </button>
            </div>

            <div className="video-wrapper">
              {isConnected ? (
                <img
                  key={streamKey}
                  src={`http://127.0.0.1:8000/video_feed?t=${streamKey}`}
                  alt="Cammoji Video Feed"
                  className="video-stream"
                  onError={() => {
                    window.setTimeout(
                      () => setStreamKey((prev) => prev + 1),
                      1000,
                    );
                  }}
                />
              ) : (
                <span className="empty-text">
                  ⏳ 백엔드 및 카메라 연결을 기다리는 중...
                </span>
              )}
            </div>
          </div>

          <div className="stage-card">
            <div className="stage-title">Cammoji Live Scene</div>
            <div className="avatar-scene" style={{ position: "relative" }}>
              {stage.content}
            </div>
            <div className="scene-action-text">{stage.desc}</div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">🔍 현재 감지된 사물</div>
          <div className="detected-badges">
            {emojis.length === 0 ? (
              <span className="empty-text">인식된 사물이 없습니다.</span>
            ) : (
              emojis.map((e, idx) => (
                <span key={idx} className="badge">
                  {e}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">📋 감지 히스토리 로그</div>
          <div className="log-box">
            {logs.length === 0 ? (
              <span className="empty-text">기록된 감지 내역이 없습니다.</span>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="log-item">
                  <span>{log.emojis.join("  ")}</span>
                  <span className="log-time">{log.time}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </main>
    </>
  );
}
