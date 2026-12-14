import argparse
import csv
import time
from datetime import datetime
from pathlib import Path

import cv2
from ultralytics import YOLO


def run_extraction(source: str, csv_path: str, conf_threshold: float, show: bool):
    # 숫자("0")면 웹캠, 아니면 영상 파일 경로로 처리
    cap_source = int(source) if source.isdigit() else source
    cap = cv2.VideoCapture(cap_source)

    if not cap.isOpened():
        raise RuntimeError(f"영상을 열 수 없습니다: {source}")

    model = YOLO("yolo11n.pt")

    # 저장 폴더 자동 생성
    out_file = Path(csv_path)
    out_file.parent.mkdir(parents=True, exist_ok=True)

    is_video_file = not source.isdigit()
    video_fps = cap.get(cv2.CAP_PROP_FPS) if is_video_file else 0.0

    frame_idx = 0
    start_time = time.perf_counter()

    with open(out_file, mode="w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["frame_idx", "elapsed_sec", "timestamp", "classes", "confidences"])

        while True:
            ret, frame = cap.read()
            if not ret:
                break

            # 영상 파일이면 영상 기준 시각, 웹캠이면 실제 경과 시각 사용
            if is_video_file and video_fps > 0:
                elapsed_sec = frame_idx / video_fps
            else:
                elapsed_sec = time.perf_counter() - start_time

            now_str = datetime.now().strftime("%H:%M:%S.%f")[:-3]

            # YOLO11n 추론 (신뢰도 0.45 이상)
            results = model(frame, conf=conf_threshold, verbose=False)[0]

            # 한 프레임 내 같은 클래스가 여러 개 잡히면 가장 높은 신뢰도만 유지
            best_conf_by_class: dict[str, float] = {}
            for box in results.boxes:
                cls_name = model.names[int(box.cls[0])]
                conf = float(box.conf[0])
                if cls_name not in best_conf_by_class or conf > best_conf_by_class[cls_name]:
                    best_conf_by_class[cls_name] = conf

            classes_str = ";".join(best_conf_by_class.keys())
            confs_str = ";".join(f"{c:.4f}" for c in best_conf_by_class.values())

            writer.writerow([frame_idx, f"{elapsed_sec:.3f}", now_str, classes_str, confs_str])

            if show:
                annotated = results.plot()
                cv2.putText(
                    annotated,
                    f"Frame: {frame_idx} | Time: {elapsed_sec:.2f}s",
                    (15, 35),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.9,
                    (0, 255, 0),
                    2,
                )
                cv2.imshow("Cammoji Eval Logger (Press 'q' to quit)", annotated)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break

            frame_idx += 1

    total_time = time.perf_counter() - start_time
    avg_fps = frame_idx / total_time if total_time > 0 else 0.0

    cap.release()
    cv2.destroyAllWindows()

    print("=" * 45)
    print(f"CSV 저장 완료: {out_file}")
    print(f"총 처리 프레임: {frame_idx} frames")
    print(f"총 소요 시간:   {total_time:.2f} sec")
    print(f"평균 처리 FPS:  {avg_fps:.2f} FPS")
    print("=" * 45)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Cammoji 실험용 프레임별 탐지 CSV 추출기")
    parser.add_argument("--source", type=str, default="0", help="웹캠 번호(0) 또는 영상 파일 경로(.mp4)")
    parser.add_argument("--csv", type=str, default="logs/detections.csv", help="저장할 CSV 경로")
    parser.add_argument("--conf", type=float, default=0.45, help="YOLO 신뢰도 임계값 (기본: 0.45)")
    parser.add_argument("--no-show", action="store_true", help="창을 띄우지 않고 빠르게 CSV만 추출")
    args = parser.parse_args()

    run_extraction(
        source=args.source,
        csv_path=args.csv,
        conf_threshold=args.conf,
        show=not args.no_show,
    )