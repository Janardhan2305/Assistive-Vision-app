import cv2
import os
import sys
import uuid
import json
import subprocess  # For the FFmpeg video pipe
import re          # For text replacements
import time        # For the retry delay
from gtts import gTTS         # NEW: Using gTTS again
from pydub import AudioSegment # NEW: For merging gTTS files
from ultralytics import YOLO

# --- NEW: Translation dictionary (NOW WITH NAMES AND POSITIONS) ---
# ... (existing translation dictionary) ...
translations = {
    # 1. Sentence Templates
    'WARN_CAR_FRONT': {
        'en': 'Warning, {name} {position}. Do not move forward.',
        'hi': 'चेतावनी, {name} {position}. आगे मत बढ़ो।',
        'te': 'హెచ్చరిక, {name} {position}. ముందుకు వెళ్లవద్దు.'
    },
    'CAR_POS': {
        'en': 'There is a {name} {position}.',
        'hi': 'एक {name} {position} है।',
        'te': 'ఒక {name} {position} ఉంది.'
    },
    'WARN_TRUCK_FRONT': {
         'en': 'Warning, {name} {position}. Do not move forward.',
        'hi': 'चेतावनी, {name} {position}. आगे मत बढ़ो।',
        'te': 'హెచ్చరిక, {name} {position}. ముందుకు వెళ్లవద్దు.'
    },
    'TRUCK_POS': {
        'en': 'There is a {name} {position}.',
        'hi': 'एक {name} {position} है।',
        'te': 'ఒక {name} {position} ఉంది.'
    },
    'WARN_BUS_FRONT': {
         'en': 'Warning, {name} {position}. Do not move forward.',
        'hi': 'चेतावनी, {name} {position}. आगे मत बढ़ो।',
        'te': 'హెచ్చరిక, {name} {position}. ముందుకు వెళ్లవద్దు.'
    },
    'BUS_POS': {
        'en': 'There is a {name} {position}.',
        'hi': 'एक {name} {position} है।',
        'te': 'ఒక {name} {position} ఉంది.'
    },
    'PERSON_POS': {
        'en': 'Person {position}, be aware.',
        'hi': 'व्यक्ति {position}, सावधान रहें।', # Name is part of template now
        'te': 'ఒక వ్యక్తి {position} ఉన్నారు, జాగ్రత్తగా ఉండండి.'
    },
    'OTHER_OBJ': {
        'en': 'There is a {name} {position}.',
        'hi': 'एक {name} {position} है।',
        'te': 'ఒక {name} {position} ఉంది.'
    },
    'PATH_CLEAR': {
        'en': 'The path is clear.',
        'hi': 'रास्ता साफ है।',
        'te': 'మార్గం స్పష్టంగా ఉంది.'
    },
    'AUDIO_FAIL': {
        'en': 'Audio generation failed.',
        'hi': 'ऑडियो बनाने में विफल रहा।',
        'te': 'ఆడియో ఉత్పత్తి విఫలమైంది.'
    },

    # 2. Position Keywords
    'POSITION_KEYS': {
        'en': {'left': 'to your left', 'right': 'to your right', 'front': 'right in front of you', 'ahead': 'ahead of you', 'far': 'far ahead', 'and': 'and'},
        'hi': {'left': 'आपके बाईं ओर', 'right': 'आपके दाईं ओर', 'front': 'ठीक आपके सामने', 'ahead': 'आपसे आगे', 'far': 'काफी आगे', 'and': 'और'},
        'te': {'left': 'మీకు ఎడమ వైపున', 'right': 'మీకు కుడి వైపున', 'front': 'మీ ముందు', 'ahead': 'ముందు', 'far': 'చాలా ముందు', 'and': 'మరియు'}
    },

    # 3. Object Name Keywords
    'NAME_KEYS': {
        'en': {'person': 'person', 'car': 'car', 'truck': 'truck', 'bus': 'bus'},
        'hi': {'person': 'व्यक्ति', 'car': 'गाड़ी', 'truck': 'ट्रक', 'bus': 'बस'},
        'te': {'person': 'వ్యక్తి', 'car': 'కారు', 'truck': 'ట్రక్', 'bus': 'బస్సు'}
    }
}

# --- NEW: Helper to get translated string ---
def get_translation(key, lang, **kwargs):
# ... (existing get_translation function) ...
    """Gets a translated string, falling back to English."""
    if key not in translations:
        return "Translation key not found."
    
    if lang not in translations[key]:
        lang = 'en' # Default to English if lang not found
        
    return translations[key][lang].format(**kwargs)

# --- NEW: Helper to translate object names ---
def translate_name(name, lang):
# ... (existing translate_name function) ...
    """Translates a common object name, falling back to the original name."""
    name_lower = name.lower()
    # Get the name map for the language, default to English map, then to an empty map
    name_map = translations['NAME_KEYS'].get(lang, translations['NAME_KEYS'].get('en', {}))
    # Return the translated name, or the original name if not found
    return name_map.get(name_lower, name)


def process_video_and_generate_audio(input_video_path, lang_code='en'):
# ... (existing code) ...
    job_id = str(uuid.uuid4())
    base_dir = os.path.dirname(os.path.abspath(__file__))

    # Construct paths relative to the script's location
    model4_path = os.path.join(base_dir, "models", "best (4).pt")
    model5_path = os.path.join(base_dir, "models", "best (5).pt")
    
    # Output paths
    results_dir = os.path.join(base_dir, "results", job_id)
    audio_temp_dir = os.path.join(results_dir, "temp_audio")
    final_audio_path = os.path.join(results_dir, "final_audio.mp3")
    final_video_path = os.path.join(results_dir, "final_video.mp4")

    os.makedirs(audio_temp_dir, exist_ok=True)

    # --- 2. LOAD ALL 2 MODELS ---
    try:
        print("⚙ Loading model 1...")
        model4 = YOLO(model4_path)
        print("✅ Model 1 loaded.")
        print("⚙ Loading model 2...")
        model5 = YOLO(model5_path)
        print("✅ Model 2 loaded.")
    except Exception as e:
        return {"status": "error", "message": f"Error loading YOLO models: {e}"}

    cap = cv2.VideoCapture(input_video_path)
# ... (existing code) ...
    frame_width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    frame_height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS)
    frame_count = 0
    
    # --- VIDEO FIX: Setup FFmpeg subprocess pipe (WORKING) ---
# ... (existing ffmpeg_cmd) ...
    ffmpeg_cmd = [
        'ffmpeg', '-y', '-f', 'rawvideo', '-vcodec', 'rawvideo',
        '-s', f'{frame_width}x{frame_height}',
        '-pix_fmt', 'bgr24', '-r', str(fps),
        '-i', '-', '-an', '-vcodec', 'libx264',
        '-pix_fmt', 'yuv420p', final_video_path
    ]
    
    ffmpeg_process = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    
    last_known_detections = []
    all_alerts = [] # List to store all translated alert strings

    # --- HELPER FUNCTIONS ---
    def get_natural_position(frame_width, frame_height, bbox, lang):
# ... (existing get_natural_position function) ...
        """Calculates natural language position IN THE SPECIFIED LANGUAGE."""
        x1, y1, x2, y2 = bbox
        obj_cx = (x1 + x2) / 2
        
        # Get the correct translation map for the language
        pos_map = translations['POSITION_KEYS'].get(lang, translations['POSITION_KEYS']['en'])

        horizontal_pos = pos_map['left'] if obj_cx < frame_width * 0.4 else pos_map['right'] if obj_cx > frame_width * 0.6 else ""
        proximity = pos_map['front'] if y2 > frame_height * 0.75 else pos_map['ahead'] if y2 > frame_height * 0.5 else pos_map['far']
        
        position_text = f"{proximity} {pos_map['and']} {horizontal_pos}" if horizontal_pos else proximity
        
        # Return the fully translated position string
        return position_text

    def get_alert_key(object_name, position_text_en):
# ... (existing get_alert_key function) ...
        """Generates a translation key based on object name and ENGLISH position."""
        name_lower = object_name.lower()
        if 'car' in name_lower:
            return 'WARN_CAR_FRONT' if "front" in position_text_en else 'CAR_POS'
        elif 'truck' in name_lower:
            return 'WARN_TRUCK_FRONT' if "front" in position_text_en else 'TRUCK_POS'
        elif 'bus' in name_lower:
            return 'WARN_BUS_FRONT' if "front" in position_text_en else 'BUS_POS'
        elif 'person' in name_lower or 'pedestrian' in name_lower:
            return 'PERSON_POS'
        else:
            # Return a tuple for other objects
            return 'OTHER_OBJ'

    while cap.isOpened():
# ... (existing code) ...
        ret, frame = cap.read()
        if not ret: break
        frame_count += 1

        # --- SPEED BOOST: Process every 30th frame instead of 20th ---
        if frame_count % 30 == 0:
            all_detections = []
            
            # --- Run Model 1 (best 4) ---
# ... (existing model 1 prediction) ...
            results_m4 = model4.predict(frame, conf=0.4, verbose=False)
            for r in results_m4:
                for box in r.boxes:
                    all_detections.append({"bbox": box.xyxy[0].tolist(), "name": model4.names[int(box.cls[0])]})

            # --- Run Model 2 (best 5) ---
# ... (existing model 2 prediction) ...
            results_m5 = model5.predict(frame, conf=0.4, verbose=False)
            for r in results_m5:
                for box in r.boxes:
                     all_detections.append({"bbox": box.xyxy[0].tolist(), "name": model5.names[int(box.cls[0])]})

            last_known_detections = all_detections # For drawing
            
            closest_object = max(all_detections, key=lambda det: (det["bbox"][2] - det["bbox"][0]) * (det["bbox"][3] - det["bbox"][1]), default=None)

            if closest_object:
# ... (existing translation logic) ...
                # --- NEW TRANSLATION LOGIC ---
                
                # 1. Get object's English name
                name_en = closest_object["name"]
                
                # 2. Get object's English position (to check for "front")
                pos_text_en = get_natural_position(frame_width, frame_height, closest_object["bbox"], 'en')
                
                # 3. Get object's TRANSLATED position (for audio)
                pos_text_lang = get_natural_position(frame_width, frame_height, closest_object["bbox"], lang_code)

                # 4. Get the correct sentence template key
                alert_key = get_alert_key(name_en, pos_text_en)
                
                # 5. Get the object's TRANSLATED name (for audio)
                name_lang = translate_name(name_en, lang_code)
                
                # 6. Assemble the final translated text
                if alert_key == 'PERSON_POS':
                    # Person template doesn't need {name}
                    translated_text = get_translation(alert_key, lang_code, position=pos_text_lang)
                else:
                    translated_text = get_translation(alert_key, lang_code, name=name_lang, position=pos_text_lang)
                
                all_alerts.append(translated_text)
            else:
                all_alerts.append(get_translation('PATH_CLEAR', lang_code))

        # Draw boxes on *every* frame
# ... (existing drawing loop) ...
        for det in last_known_detections:
            x1, y1, x2, y2 = [int(v) for v in det["bbox"]] 
            name = det["name"]
            color = (0, 255, 0) # Green
            if 'car' in name.lower() or 'truck' in name.lower() or 'bus' in name.lower(): color = (0, 0, 255) # Red
            elif 'person' in name.lower(): color = (0, 255, 255) # Yellow
            cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
            cv2.rectangle(frame, (x1, y1 - 20), (x1 + len(name) * 10, y1), color, -1)
            cv2.putText(frame, name, (x1, y1 - 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 2)
        
        try:
# ... (existing ffmpeg stdin write) ...
            ffmpeg_process.stdin.write(frame.tobytes())
        except (IOError, BrokenPipeError):
            print("Warning: FFmpeg pipe broke. Stopping video write.")
            break

    cap.release()
# ... (existing ffmpeg close) ...
    ffmpeg_process.stdin.close()
    ffmpeg_process.wait()

    # --- 5. AUDIO FIX: Process all alerts at the END using gTTS with retry ---
# ... (existing audio generation logic) ...
    if not all_alerts:
        unique_alerts = [get_translation('PATH_CLEAR', lang_code)]
    else:
        unique_alerts = []
        last_alert = ""
        for alert in all_alerts:
            if alert != last_alert:
                unique_alerts.append(alert)
                last_alert = alert
    
    print(f"⚙ Generating {len(unique_alerts)} unique audio segments...")
    
    temp_audio_files = []
    combined_audio = AudioSegment.empty()

    try:
        for i, text in enumerate(unique_alerts):
            tts_file = os.path.join(audio_temp_dir, f"seg_{i:04d}.mp3")
            
            # --- ROBUST RETRY LOGIC ---
            retries = 3
            while retries > 0:
                try:
                    tts = gTTS(text=text, lang=lang_code)
                    tts.save(tts_file)
                    
                    # Load and append
                    seg = AudioSegment.from_mp3(tts_file)
                    combined_audio += seg + AudioSegment.silent(duration=700) # Add pause
                    
                    temp_audio_files.append(tts_file)
                    print(f"  ✅ Segment {i+1}/{len(unique_alerts)} created.")
                    break # Success, exit retry loop
                
                except Exception as e:
                    if "429" in str(e): # Rate limit error
                        print(f"  ⏳ Rate limit hit. Sleeping for 5 seconds... ({retries} retries left)")
                        time.sleep(5)
                        retries -= 1
                    else:
                        raise e # Raise other errors
            
            if retries == 0:
                print(f"  ❌ Failed to generate segment {i} after 3 retries. Skipping.")

        # Export the final combined audio
        combined_audio.export(final_audio_path, format="mp3")
        print("✅ Final audio file created (online).")

    except Exception as e:
        print(f"Error during gTTS generation: {e}")
        try:
            tts = gTTS(text=get_translation('AUDIO_FAIL', lang_code), lang=lang_code)
            tts.save(final_audio_path)
        except Exception:
            pass # Failed to create fallback
    
    finally:
        # Clean up temp files
        for f in temp_audio_files:
            try: os.remove(f)
            except Exception: pass

    # --- Final check to make sure video was created ---
# ... (existing final check) ...
    if not os.path.exists(final_video_path) or os.path.getsize(final_video_path) == 0:
        return {
            "status": "error",
            "message": "Processed video file was not created or is empty. Check FFmpeg install."
        }

    return {
# ... (existing return) ...
        "status": "success",
        "job_id": job_id,
        "final_audio": final_audio_path,
        "final_video": final_video_path
    }


if __name__ == "__main__":
# ... (existing main block) ...
    if len(sys.argv) > 2:
        # Script is called with language
        video_path_arg = sys.argv[1]
        lang_code_arg = sys.argv[2]
        data = process_video_and_generate_audio(video_path_arg, lang_code_arg)
        print(json.dumps(data))
    elif len(sys.argv) > 1:
        # Script is called without language (fallback to 'en')
        video_path_arg = sys.argv[1]
        data = process_video_and_generate_audio(video_path_arg) # Defaults to 'en'
        print(json.dumps(data))
    else:
        print(json.dumps({"status": "error", "message": "No video file path provided"}))

