import { useEffect, useState, useRef } from "react";
import "./App.css";

interface DetectionPayload {
  classes: string[];
  emojis: string[];
}

interface LogEntry {
  id: number;
  emojis: string[];
  time: string;
}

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

export default function App() {
  const [isConnected, setIsConnected] = useState(false);
  const [classes, setClasses] = useState<string[]>([]);
  const [emojis, setEmojis] = useState<string[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [videos, setVideos] = useState<string[]>([]);
  const [selectedSource, setSelectedSource] = useState<string>("0");
  const [useStabilizer, setUseStabilizer] = useState<boolean>(true);
  const [streamKey, setStreamKey] = useState<number>(0);
  const lastKeyRef = useRef("");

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
        setStreamKey((prev) => prev + 1); // 백엔드 준비 시 영상 스트림 트리거
        fetchVideos(); // 백엔드 준비된 직후 videos/ 목록 재조회
      };

      ws.onclose = () => {
        if (isUnmounted) return;
        setIsConnected(false);
        reconnectTimer = window.setTimeout(connect, 1000); // 1초 간격 자동 재연결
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

    if (classes.includes("person")) {
      let backEmoji = "";
      let umbrellaEmoji = "";
      let petEmoji = "";
      let laptopEmoji = "";
      let leftHandEmoji = "";
      let rightHandEmoji = "";
      const actions: string[] = [];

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

      for (const [cls, emoji] of Object.entries(PET_ITEMS)) {
        if (classes.includes(cls)) {
          petEmoji = emoji;
          actions.push(emoji);
          break;
        }
      }

      if (classes.includes("laptop")) {
        laptopEmoji = "💻";
        actions.push("💻");
      }

      const heldCandidates = classes.filter(
        (c) =>
          c !== "person" &&
          !BACK_ITEMS[c] &&
          !PET_ITEMS[c] &&
          c !== "umbrella" &&
          c !== "laptop",
      );

      if (heldCandidates.length > 0) {
        leftHandEmoji = EMOJI_MAP[heldCandidates[0]] || "📦";
        actions.push(leftHandEmoji);

        if (heldCandidates.length > 1) {
          rightHandEmoji = EMOJI_MAP[heldCandidates[1]] || "📦";
          actions.push(rightHandEmoji);
        }
      }

      return {
        content: (
          <>
            {backEmoji && <div className="obj-back-chair">{backEmoji}</div>}
            {umbrellaEmoji && (
              <div className="obj-back-umbrella">{umbrellaEmoji}</div>
            )}
            <div className="person-body">👤</div>
            {leftHandEmoji && (
              <div className="obj-front-cup">{leftHandEmoji}</div>
            )}
            {rightHandEmoji && (
              <div className="obj-front-phone">{rightHandEmoji}</div>
            )}
            {laptopEmoji && (
              <div className="obj-front-laptop">{laptopEmoji}</div>
            )}
            {petEmoji && <div className="obj-side-pet">{petEmoji}</div>}
          </>
        ),
        desc:
          actions.length > 0 ? `사람 + ${actions.join(" ")}` : "사람 인식됨",
      };
    }

    const itemStr = emojis.slice(0, 3).join(" ");
    return {
      content: <div className="solo-item">{itemStr}</div>,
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
                    setTimeout(() => setStreamKey((prev) => prev + 1), 1000);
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
            <div className="avatar-scene">{stage.content}</div>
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
