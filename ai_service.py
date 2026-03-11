from flask import Flask, request, jsonify
from ultralytics import YOLO
import base64
import numpy as np
import cv2
from flask_cors import CORS

app = Flask(__name__)
CORS(app) # Allow requests from Node.js

# Load Model ONCE at startup
print("⏳ Loading YOLOv8 Model... (This may take a moment)")
model = YOLO("yolov8n.pt") 
print("✅ Model Loaded! Waiting for images...")

@app.route('/detect', methods=['POST'])
def detect():
    try:
        # 1. Get Image Data
        data = request.json
        image_data = base64.b64decode(data['image'])

        # 2. Convert to OpenCV Format
        np_arr = np.frombuffer(image_data, np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)

        # 3. Run Inference
        results = model.predict(img, conf=0.5, verbose=False)

        # 4. Extract Labels
        detected_objects = []
        for result in results:
            for box in result.boxes:
                class_id = int(box.cls[0])
                label = model.names[class_id]
                detected_objects.append(label)

        # Remove duplicates (e.g., don't say "car, car, car")
        unique_objects = list(set(detected_objects))

        return jsonify({
            "success": True,
            "objects": unique_objects
        })

    except Exception as e:
        print(f"Error: {e}")
        return jsonify({"success": False, "error": str(e)}), 500

if __name__ == '__main__':
    # Run on Port 5000
    app.run(port=5000, debug=False)