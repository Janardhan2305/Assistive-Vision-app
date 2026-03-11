import cv2 
import time 
import threading 
import pyttsx3 
from ultralytics import YOLO 

# ----------------------------- 
# Load YOLOv8 Nano Model 
# ----------------------------- 
print("Loading YOLO model...")
model = YOLO("yolov8n.pt") 

# ----------------------------- 
# Initialize Text-to-Speech 
# ----------------------------- 
engine = pyttsx3.init() 
engine.setProperty('rate', 160) 
engine.setProperty('volume', 1.0) 

def speak(text): 
    try:
        engine.stop() 
        engine.say(text) 
        engine.runAndWait() 
    except Exception as e:
        print(f"Audio Error: {e}")
    
def speak_async(text): 
    threading.Thread(target=speak, args=(text,), daemon=True).start() 

# ----------------------------- 
# Open Camera 
# ----------------------------- 
cap = cv2.VideoCapture(0) 
if not cap.isOpened(): 
    print("Error: Could not open camera.") 
    exit() 

print("✅ Live Detection Started... Press 'q' to quit.") 

last_time = 0 
cooldown = 3 

# ----------------------------- 
# Main Loop 
# ----------------------------- 
while True: 
    ret, frame = cap.read() 
    if not ret: 
        print("❌ Error: Could not read frame from camera.")
        break 
        
    # Resize for CPU balance
    frame = cv2.resize(frame, (640, 480)) 
    
    # Run YOLO detection with an even lower confidence to force detections
    results = model(frame, imgsz=640, conf=0.25, verbose=False) 
    detected_objects = [] 
    
    for r in results: 
        # Draw bounding boxes automatically
        frame = r.plot()
        
        # Extract object names
        for box in r.boxes: 
            cls_id = int(box.cls[0]) 
            name = model.names[cls_id] 
            detected_objects.append(name) 
            
    # ==========================================
    # DIAGNOSTIC OVERLAY (To check if loop is frozen)
    # ==========================================
    timestamp = time.strftime("%H:%M:%S")
    cv2.putText(frame, f"System Active: {timestamp}", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
    cv2.putText(frame, f"Objects Found: {len(detected_objects)}", (10, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
    
    # Print what the AI sees directly to the terminal
    print(f"[{timestamp}] Seen: {detected_objects}")
    # ==========================================

    # ----------------------------- 
    # Voice Feedback Logic 
    # ----------------------------- 
    unique_objects = list(set(detected_objects)) 
    if unique_objects: 
        current_time = time.time() 
        if (current_time - last_time) > cooldown: 
            message = ", ".join(unique_objects[:2]) 
            print(f"🔊 Speaking: {message} ahead") 
            speak_async(f"{message} ahead") 
            last_time = current_time 
            
    # Display frame 
    cv2.imshow("Assistive Vision Live - DIAGNOSTIC MODE", frame) 
    if cv2.waitKey(1) & 0xFF == ord('q'): 
        break 
        
# ----------------------------- 
# Cleanup 
# ----------------------------- 
cap.release() 
cv2.destroyAllWindows() 
print("🛑 Live Detection Stopped.")