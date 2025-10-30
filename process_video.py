import cv2
import os
import sys
import uuid
import json
from gtts import gTTS
from ultralytics import YOLO
from pydub import AudioSegment

def process_video_and_generate_audio(input_video_path):
    job_id = str(uuid.uuid4())
    base_dir = os.path.dirname(os.path.abspath(__file__))

    # Construct paths relative to the script's location
    model4_path = os.path.join(base_dir, "models", "best (4).pt")
    model5_path = os.path.join(base_dir, "models", "best (5).pt")
    
    # Output paths
    results_dir = os.path.join(base_dir, "results", job_id)
    audio_output_dir = os.path.join(results_dir, "frame_audio")
    final_audio_path = os.path.join(results_dir, "final_audio.mp3")
    final_video_path = os.path.join(results_dir, "final_video.mp4") # Video output path

    # Ensure the output directory for this job exists
    os.makedirs(audio_output_dir, exist_ok=True)

    try:
        model4 = YOLO(model4_path)
        model5 = YOLO(model5_path)
    except Exception as e:
        return {"status": "error", "message": f"Error loading YOLO models: {e}"}

    def speed_up_audio(file_path, speed_factor=1.3):
        try:
            audio = AudioSegment.from_mp3(file_path)
            fast_audio = audio.speedup(playback_speed=speed_factor)
            fast_audio.export(file_path, format="mp3")
        except:
            pass

    cap = cv2.VideoCapture(input_video_path)
    if not cap.isOpened():
        return {"status": "error", "message": "Could not open input video."}

    frame_width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    frame_height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS)
    frame_count = 0
    last_closest_object_name = None

    # --- UPDATED: Setup VideoWriter with fallbacks ---
    # Try 'avc1' (H.264) first, as it's more common for .mp4
    fourcc_avc1 = cv2.VideoWriter_fourcc(*'avc1')
    fourcc_mp4v = cv2.VideoWriter_fourcc(*'mp4v')
    
    out = cv2.VideoWriter(final_video_path, fourcc_avc1, fps, (frame_width, frame_height))
    if not out.isOpened():
        print("Warning: 'avc1' codec failed. Falling back to 'mp4v'.")
        out = cv2.VideoWriter(final_video_path, fourcc_mp4v, fps, (frame_width, frame_height))
        if not out.isOpened():
            return {"status": "error", "message": "Could not open video writer with 'avc1' or 'mp4v' codec."}
    
    last_known_detections = [] 
    audio_generated = False

    def get_natural_position(frame_width, frame_height, bbox):
        x1, y1, x2, y2 = bbox
        obj_cx = (x1 + x2) / 2
        horizontal_pos = "to your left" if obj_cx < frame_width * 0.4 else "to your right" if obj_cx > frame_width * 0.6 else ""
        proximity = "right in front of you" if y2 > frame_height * 0.75 else "ahead of you" if y2 > frame_height * 0.5 else "far ahead"
        return f"{proximity} and {horizontal_pos}" if horizontal_pos else proximity

    def generate_instructional_text(object_name, position):
        name_lower = object_name.lower()
        if 'car' in name_lower or 'truck' in name_lower or 'bus' in name_lower:
            return f"Warning, {name_lower} {position}. Do not move forward." if "right in front" in position else f"There is a {name_lower} {position}."
        elif 'person' in name_lower or 'pedestrian' in name_lower:
            return f"Person {position}, be aware."
        else:
            return f"There is a {name_lower} {position}."

    while cap.isOpened():
        ret, frame = cap.read()
        if not ret: break
        frame_count += 1

        if frame_count % 20 == 0:
            all_detections = []
            for model in [model4, model5]:
                results = model.predict(source=frame, save=False, show=False, verbose=False)
                for r in results:
                    if r.boxes:
                        for box in r.boxes:
                            x1, y1, x2, y2 = box.xyxy[0].tolist()
                            cls = int(box.cls[0])
                            all_detections.append({"bbox": [x1, y1, x2, y2], "name": model.names[cls]})

            last_known_detections = all_detections 

            closest_object = max(
                all_detections,
                key=lambda det: (det["bbox"][2] - det["bbox"][0]) * (det["bbox"][3] - det["bbox"][1]),
                default=None
            )

            current_obj_name = closest_object["name"] if closest_object else None
            if current_obj_name != last_closest_object_name:
                if closest_object:
                    pos = get_natural_position(frame_width, frame_height, closest_object["bbox"])
                    text = generate_instructional_text(closest_object["name"], pos)
                else:
                    text = "The path is clear."

                audio_path = os.path.join(audio_output_dir, f"frame_{frame_count:05d}.mp3")
                tts = gTTS(text=text, lang='en')
                tts.save(audio_path)
                speed_up_audio(audio_path)
                audio_generated = True
                last_closest_object_name = current_obj_name

        for det in last_known_detections:
            x1, y1, x2, y2 = [int(v) for v in det["bbox"]] 
            color = (0, 0, 255) # Red
            if 'car' in det["name"].lower() or 'truck' in det["name"].lower() or 'bus' in det["name"].lower():
                color = (0, 0, 255)
            elif 'person' in det["name"].lower():
                color = (0, 255, 255) # Yellow
            else:
                color = (0, 255, 0) # Green

            cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
            cv2.rectangle(frame, (x1, y1 - 20), (x1 + len(det["name"]) * 10, y1), color, -1)
            cv2.putText(frame, det["name"], (x1, y1 - 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 2)
        
        out.write(frame)

    cap.release()
    out.release() # Release the video writer

    if not audio_generated:
        tts = gTTS(text="The path is clear.", lang='en')
        tts.save(final_audio_path)
    else:
        audio_files = sorted(os.listdir(audio_output_dir))
        combined = AudioSegment.empty()
        for file in audio_files:
            combined += AudioSegment.from_mp3(os.path.join(audio_output_dir, file))
        combined.export(final_audio_path, format="mp3")

    # --- NEW: Final check to make sure video was created ---
    if not os.path.exists(final_video_path) or os.path.getsize(final_video_path) == 0:
        return {
            "status": "error",
            "message": "Processed video file was not created or is empty. Check video codecs."
        }

    return {
        "status": "success",
        "job_id": job_id,
        "final_audio": final_audio_path,
        "final_video": final_video_path
    }


if __name__ == "__main__":
    if len(sys.argv) > 1:
        video_path_arg = sys.argv[1]
        data = process_video_and_generate_audio(video_path_arg)
        print(json.dumps(data))
    else:
        print(json.dumps({"status": "error", "message": "No video file path provided"}))

#---Hello World
