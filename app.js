/* =========================================================================
 * app.js
 * ========================================================================= */

// --- CONFIGURATION ---
const API_URL = "http://localhost:3000/api";
// Safe Socket Initialization
let socket = null;
if (typeof io !== "undefined") {
  socket = io();
} else {
  console.error("Socket.io not loaded. Live camera will not work.");
}

// --- GLOBAL STATE ---
let activePage = "login";
let currentAudio = null; // Global reference to the currently playing audio
let streamInterval = null; // For Live Camera

// --- HELPERS ---

/**
 * Format a username so each word's first letter is capitalized
 * and spaces are removed. Example: "infosys team" -> "InfosysTeam"
 */
function formatUsername(text) {
  if (!text) return text;
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

// --- SPEECH & SOUND HELPERS ---

/**
 * Speaks text using the browser's speech synthesis.
 */
function speak(text, opts = {}, onEndCallback = null) {
  if (!("speechSynthesis" in window)) {
    console.warn("Speech synthesis not supported.");
    if (onEndCallback) onEndCallback();
    return;
  }

  // Cancel any ongoing speech to prioritize new alerts
  window.speechSynthesis.cancel();

  const u = new SpeechSynthesisUtterance(text);
  // Voice navigation commands are now always English/User Preference
  u.lang = opts.lang || "en-IN";
  u.rate = opts.rate || 1;

  if (onEndCallback) {
    u.onend = onEndCallback;
  }

  window.speechSynthesis.speak(u);
}

/**
 * Plays a simple beep sound.
 */
function playBeep(frequency = 880, duration = 200, callback = null) {
  try {
    const audioContext = new (
      window.AudioContext || window.webkitAudioContext
    )();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + duration / 1000);
    if (callback) {
      setTimeout(callback, duration + 50);
    }
  } catch (e) {
    console.warn("Could not play beep", e);
    if (callback) callback();
  }
}

/**
 * Listens for a single voice command.
 */
function listenOnce(callback) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    speak("Sorry, your browser does not support speech recognition.");
    return;
  }

  const r = new SR();
  r.lang = "en-IN"; // Always listen for English commands
  r.interimResults = false;
  r.maxAlternatives = 1;
  let didFinish = false;

  r.onstart = () => {
    console.log("🎤 Microphone listening...");
  };

  r.onresult = (ev) => {
    didFinish = true;
    const t = ev.results[0][0].transcript.trim().toLowerCase();
    console.log("🎤 Heard:", t);
    callback(t);
  };

  r.onerror = (ev) => {
    console.warn("SR error", ev.error);
    if (ev.error !== "no-speech" && ev.error !== "aborted") {
      speak("Sorry, I had trouble with the microphone. Please try again.");
    }
    if (!didFinish) {
      didFinish = true;
      callback("");
    }
  };

  r.onend = () => {
    if (!didFinish) callback("");
  };

  try {
    r.start();
  } catch (e) {
    console.warn("Could not start recognition", e);
  }
}

// --- AUTHENTICATION & API ---

function decodeToken(token) {
  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join(""),
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.error("Failed to decode token", e);
    return null;
  }
}

async function handleRegistration(username, password, language) {
  try {
    const response = await fetch(`${API_URL}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, language }),
    });
    const data = await response.json();
    if (!response.ok) {
      speak(data.message || "Registration failed.");
      return false;
    }
    speak(data.message + " Please login now.");
    return true;
  } catch (error) {
    console.error("Network or server error:", error);
    speak("Could not connect to the registration server.");
    return false;
  }
}

async function handleLogin(username, password) {
  try {
    const response = await fetch(`${API_URL}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json();
    if (!response.ok) {
      speak(data.message || "Login failed.");
      return false;
    }

    localStorage.setItem("authToken", data.token);
    const payload = decodeToken(data.token);
    if (payload) {
      localStorage.setItem("userLang", payload.language);
      localStorage.setItem("username", payload.username);
      speak(`Welcome back, ${payload.username}.`);
    } else {
      speak(data.message);
    }

    return true;
  } catch (error) {
    console.error("Network or server error:", error);
    speak("Could not connect to the login server.");
    return false;
  }
}

function logoutUser() {
  localStorage.removeItem("authToken");
  localStorage.removeItem("userLang");
  localStorage.removeItem("username");
  speak("You have been logged out.");
}

function isLoggedIn() {
  return localStorage.getItem("authToken") !== null;
}

// --- UI & PAGE MANAGEMENT ---

const pages = {
  home: document.getElementById("home-page"),
  project: document.getElementById("project-page"),
  login: document.getElementById("login-page"),
  register: document.getElementById("register-page"),
  upload: document.getElementById("upload-page"),
  history: document.getElementById("history-page"),
};

const navButtons = {
  home: document.getElementById("nav-home"),
  project: document.getElementById("nav-project"),
  upload: document.getElementById("nav-upload"),
  history: document.getElementById("nav-history"),
  login: document.getElementById("nav-login"),
  register: document.getElementById("nav-register"),
  logout: document.getElementById("nav-logout"),
};

const voiceNavBtn = document.getElementById("voice-nav-btn");
const logoLink = document.getElementById("logo-home-link");

function updateNavUI() {
  const loggedIn = isLoggedIn();
  // Safe toggle helper in case elements are missing
  const toggle = (el, condition) => {
    if (el) el.classList.toggle("hidden", condition);
  };

  toggle(navButtons.home, !loggedIn);
  toggle(navButtons.project, !loggedIn);
  toggle(navButtons.upload, !loggedIn);
  toggle(navButtons.history, !loggedIn);
  toggle(navButtons.logout, !loggedIn);
  toggle(navButtons.login, loggedIn);
  toggle(navButtons.register, loggedIn);
  toggle(voiceNavBtn, !loggedIn);
}

function showPage(name) {
  if (!pages[name]) {
    console.error(`Page "${name}" not found.`);
    return;
  }
  stopCurrentAudio();
  stopLiveCamera(); // Ensure camera stops when leaving page

  activePage = name;
  Object.keys(pages).forEach((k) => {
    if (pages[k]) pages[k].classList.add("hidden");
  });

  pages[name].classList.remove("hidden");
  pages[name].setAttribute("tabindex", "-1");
  pages[name].focus();

  updateNavUI();

  if (name !== "upload" && name !== "history") {
    clearResults();
  }
  if (name === "history" && isLoggedIn()) {
    loadHistory();
  }

  playBeep(600, 150);

  const navHint = " Say 'help' for commands.";
  let pageTitle = `${name.charAt(0).toUpperCase() + name.slice(1)} page.`;
  if (name === "project") pageTitle = "About page.";

  speak(pageTitle + navHint);
}

// --- LIVE CAMERA LOGIC ---

// Listen for results from the server
if (socket) {
  socket.on("result", (data) => {
    const liveStatus = document.getElementById("live-status");
    // Only update if we are on the upload page (where camera UI is)
    if (activePage === "upload" && liveStatus) {
      if (data.objects && data.objects.length > 0) {
        const text = data.objects.join(", ") + " detected";
        liveStatus.innerText = text;
        // Prevent overlapping speech
        if (!window.speechSynthesis.speaking) {
          speak(text);
        }
      } else {
        liveStatus.innerText = "Path Clear";
      }
    }
  });
}

async function startLiveCamera() {
  const video = document.getElementById("webcam");
  const liveCanvas = document.getElementById("live-canvas");
  const ctx = liveCanvas ? liveCanvas.getContext("2d") : null;
  const container = document.getElementById("live-container");

  if (!video || !liveCanvas || !container) {
    console.error("Camera UI elements missing");
    speak("Camera interface not found.");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    video.srcObject = stream;

    // UI Updates
    container.classList.remove("hidden");
    const startBtn = document.getElementById("start-camera-btn");
    const stopBtn = document.getElementById("stop-camera-btn");
    if (startBtn) startBtn.classList.add("hidden");
    if (stopBtn) stopBtn.classList.remove("hidden");

    speak("Camera started.");

    if (streamInterval) clearInterval(streamInterval);
    streamInterval = setInterval(() => {
      if (video.readyState === video.HAVE_ENOUGH_DATA && socket) {
        liveCanvas.width = video.videoWidth;
        liveCanvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        const dataURL = liveCanvas.toDataURL("image/jpeg", 0.5);
        socket.emit("frame", dataURL);
      }
    }, 1000); // 1 FPS
  } catch (err) {
    console.error(err);
    speak("Camera access denied.");
  }
}

function stopLiveCamera() {
  const video = document.getElementById("webcam");
  if (streamInterval) clearInterval(streamInterval);
  if (video && video.srcObject) {
    video.srcObject.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }

  // UI Updates
  const container = document.getElementById("live-container");
  if (container) container.classList.add("hidden");
  const startBtn = document.getElementById("start-camera-btn");
  if (startBtn) startBtn.classList.remove("hidden");
  const stopBtn = document.getElementById("stop-camera-btn");
  if (stopBtn) stopBtn.classList.add("hidden");

  // Only speak if we were actually running
  if (streamInterval) {
    speak("Camera stopped.");
    streamInterval = null;
  }
}

// --- VOICE COMMANDS ---

function speakHelpMessage() {
  const loggedIn = isLoggedIn();
  let helpText = ["Global commands are:", "'Read page', 'Help'."];

  if (loggedIn) {
    helpText.push(
      "'Go to home', 'go to upload', 'go to about', 'go to history', or 'logout'.",
    );
  } else {
    helpText.push("'Go to login' or 'go to register'.");
  }

  helpText.push("For the current page:");
  switch (activePage) {
    case "login":
      helpText.push(
        "You can say: 'fill username', 'fill password', or 'submit'.",
      );
      break;
    case "register":
      helpText.push(
        "You can say: 'fill username', 'fill password', 'fill confirm password', or 'submit'.",
      );
      break;
    case "upload":
      helpText.push(
        "You can say: 'choose file', 'upload and detect', 'start camera', or 'stop camera'.",
      );
      break;
    default:
      helpText.push("There are no special commands for this page.");
      break;
  }
  speak(helpText.join(" "));
}

function handleVoiceCommand(command) {
  console.log("DEBUG: Voice command heard ->", command);
  if (!command) return;

  const c = command.toLowerCase();

  if (c.includes("help")) {
    speakHelpMessage();
    return;
  }
  if (c.includes("read page")) {
    readCurrentPageElements();
    return;
  }
  if (c.includes("logout") && isLoggedIn()) {
    navButtons.logout.click();
    return;
  }

  // Navigation
  if (c.startsWith("go to") || c.startsWith("navigate")) {
    let pageNameFound = null;
    if (c.includes("home")) pageNameFound = "home";
    else if (c.includes("about") || c.includes("project"))
      pageNameFound = "project";
    else if (c.includes("upload")) pageNameFound = "upload";
    else if (c.includes("history")) pageNameFound = "history";
    else if (c.includes("login")) pageNameFound = "login";
    else if (c.includes("register")) pageNameFound = "register";

    if (pageNameFound) {
      const isAuthPage =
        pageNameFound === "login" || pageNameFound === "register";
      if ((isLoggedIn() && !isAuthPage) || (!isLoggedIn() && isAuthPage)) {
        showPage(pageNameFound);
      } else {
        speak(
          isLoggedIn()
            ? "You are already logged in."
            : "You must be logged in.",
        );
      }
    } else {
      speak("Page not recognized.");
    }
    return;
  }

  // Page-Specific
  let commandHandled = false;
  // Helpers to click safely
  const click = (sel) => {
    const el = document.querySelector(sel);
    if (el) el.click();
  };

  switch (activePage) {
    case "login":
      if (c.includes("username")) {
        commandHandled = true;
        triggerMicFor("login-username");
      } else if (c.includes("password")) {
        commandHandled = true;
        triggerMicFor("login-password");
      } else if (c.includes("login")) {
        commandHandled = true;
        click('#login-form button[type="submit"]');
      }
      break;
    case "register":
      if (c.includes("username")) {
        commandHandled = true;
        triggerMicFor("reg-username");
      } else if (c.includes("confirm")) {
        commandHandled = true;
        triggerMicFor("reg-confirm-password");
      } else if (c.includes("password")) {
        commandHandled = true;
        triggerMicFor("reg-password");
      } else if (c.includes("create")) {
        commandHandled = true;
        click('#register-form button[type="submit"]');
      }
      break;
    case "upload":
      if (c.includes("choose file")) {
        commandHandled = true;
        click("#video-input");
      } else if (c.includes("upload")) {
        commandHandled = true;
        click("#upload-btn");
      } else if (c.includes("demo")) {
        commandHandled = true;
        click("#demo-btn");
      } else if (c.includes("start camera") || c.includes("start live")) {
        commandHandled = true;
        startLiveCamera();
      } else if (c.includes("stop camera")) {
        commandHandled = true;
        stopLiveCamera();
      }
      break;
  }

  if (!commandHandled) {
    speak("Sorry, command not recognized.");
  }
}

function startVoiceNavigation() {
  speak("Listening.", {}, () => {
    playBeep(880, 200, () => listenOnce(handleVoiceCommand));
  });
}

function triggerMicFor(fieldId) {
  const input = document.getElementById(fieldId);
  if (!input) return;
  const label = document.querySelector(`label[for="${fieldId}"]`);
  const fieldName = label ? label.textContent : "this field";

  speak(`Please say the value for ${fieldName}`, {}, () => {
    playBeep(880, 200, () => {
      listenOnce((text) => {
        if (!text) {
          speak("I did not hear anything.");
          return;
        }
        if (text.endsWith(".")) text = text.substring(0, text.length - 1);
        if (input.type === "password") text = text.replace(/\s/g, "");
        if (fieldId.includes("username")) text = formatUsername(text);

        // Symbol replacement
        text = text
          .replace(/at\s?the\s?rate/gi, "@")
          .replace(/at\s?symbol/gi, "@");

        input.value = text;
        speak("Value set.");
        input.focus();
      });
    });
  });
}

function readCurrentPageElements() {
  const activePageElement = pages[activePage];
  if (!activePageElement) return;
  const interactables = activePageElement.querySelectorAll(
    'button:not([aria-hidden="true"]):not(:disabled), a, input, select',
  );
  if (interactables.length === 0) {
    speak("No interactive elements found.");
    return;
  }
  let announcements = [`${interactables.length} items found.`];
  interactables.forEach((el) => {
    let text =
      el.getAttribute("aria-label") || el.title || el.textContent || el.name;
    const label = el.id
      ? document.querySelector(`label[for="${el.id}"]`)
      : null;
    if (label) text = label.textContent;
    announcements.push(
      el.tagName === "INPUT" || el.tagName === "SELECT"
        ? `Field for ${text}.`
        : `Button for ${text}.`,
    );
  });
  speak(announcements.join(" "));
}

function bindMicButtons() {
  document.querySelectorAll(".mic-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      triggerMicFor(btn.dataset.target);
    });
  });
}

// --- UPLOAD & RESULTS LOGIC ---

function stopCurrentAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = "";
    currentAudio = null;
  }
}

function clearResults() {
  const res = document.getElementById("detection-results");
  if (res) res.innerHTML = "";
  const vid = document.getElementById("video-player-container");
  if (vid) vid.innerHTML = "";
  const aud = document.getElementById("audio-player-container");
  if (aud) aud.innerHTML = "";
}

function playAudioFeedback(job_id, announcement) {
  stopCurrentAudio();
  clearResults();

  const videoContainer = document.getElementById("video-player-container");
  const audioContainer = document.getElementById("audio-player-container");

  videoContainer.innerHTML = `
        <h3 class="text-lg font-bold text-teal-700 mb-2">Processed Video</h3>
        <video controls muted playsinline class="w-full rounded-lg shadow-md bg-gray-100" src="${API_URL}/results/${job_id}/final_video.mp4"></video>
    `;
  audioContainer.innerHTML = `
        <h3 class="text-lg font-bold text-teal-700 mb-2">Audio Description</h3>
        <audio controls class="w-full" src="${API_URL}/results/${job_id}/final_audio.mp3"></audio>
    `;

  const audio = audioContainer.querySelector("audio");
  currentAudio = audio;

  speak(announcement, {}, () => {
    if (currentAudio)
      currentAudio.play().catch((e) => console.warn("Audio play failed:", e));
  });
}

async function handleVideoUpload() {
  const videoInput = document.getElementById("video-input");
  const resultsDiv = document.getElementById("detection-results");

  if (videoInput.files.length === 0) {
    speak("Please select a video file first.");
    return;
  }

  const formData = new FormData();
  formData.append("video", videoInput.files[0]);

  speak("Uploading and processing.");
  resultsDiv.textContent = "Processing... Please wait.";

  try {
    const response = await fetch(`${API_URL}/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${localStorage.getItem("authToken")}` },
      body: formData,
    });
    const data = await response.json();

    if (!response.ok) {
      speak("Upload failed.");
      resultsDiv.textContent = `Error: ${data.message}`;
      return;
    }

    resultsDiv.textContent = "";
    if (activePage === "upload") {
      playAudioFeedback(data.job_id, "Processing complete. Playing results.");
    }
  } catch (error) {
    console.error("Upload failed:", error);
    speak("Upload failed.");
    resultsDiv.textContent = "Server connection error.";
  }
}

function playDemo() {
  stopCurrentAudio();
  clearResults();
  document.getElementById("detection-results").textContent =
    "Playing demo alert...";
  speak("Demo alert: Warning, car right in front of you.", {}, () => {
    setTimeout(() => {
      if (activePage === "upload")
        document.getElementById("detection-results").textContent = "";
    }, 3000);
  });
}

// --- HISTORY LOGIC ---

async function loadHistory() {
  const historyList = document.getElementById("history-list");
  if (!historyList) return; // Guard
  historyList.innerHTML = "<li>Loading history...</li>";

  try {
    const response = await fetch(`${API_URL}/history`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("authToken")}` },
    });
    if (!response.ok) throw new Error("Failed to fetch");
    const items = await response.json();

    if (items.length === 0) {
      historyList.innerHTML = "<li>History is empty.</li>";
      speak("History is empty.");
      return;
    }

    historyList.innerHTML = "";
    items.forEach((item) => {
      const li = document.createElement("li");
      li.className =
        "p-4 bg-gray-50 rounded-lg shadow-sm border border-gray-200 flex justify-between items-center";

      const textDiv = document.createElement("div");
      textDiv.innerHTML = `<span class="font-bold text-teal-800">${item.originalName}</span><span class="block text-sm text-gray-600">${new Date(item.timestamp).toLocaleString()}</span>`;

      const btn = document.createElement("button");
      btn.className =
        "bg-teal-600 text-white py-2 px-4 rounded-full font-bold hover:bg-teal-700";
      btn.textContent = "Play";
      btn.onclick = () => {
        speak(`Playing results for ${item.originalName}`);
        showPage("upload");
        playAudioFeedback(item.job_id, "Playing results.");
      };

      li.appendChild(textDiv);
      li.appendChild(btn);
      historyList.appendChild(li);
    });
    speak("History loaded.");
  } catch (e) {
    historyList.innerHTML = "<li>Could not load history.</li>";
    speak("Could not load history.");
  }
}

// --- INITIALIZATION ---

window.addEventListener("load", () => {
  bindMicButtons();

  // Safe Event Listener Attachment
  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      // FIX: Check if fields exist
      if (!e.target.username || !e.target.password) {
        speak("Login form incomplete.");
        return;
      }
      const user = formatUsername(e.target.username.value.trim());
      const pass = e.target.password.value;
      if (await handleLogin(user, pass))
        setTimeout(() => showPage("home"), 1000);
    });
  }

  const registerForm = document.getElementById("register-form");
  if (registerForm) {
    registerForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      // FIX: Check if fields exist before accessing .value
      const usernameInput = e.target.username;
      const passwordInput = e.target.password;

      if (!usernameInput || !passwordInput) {
        console.error(
          "Registration fields missing in HTML. Please restore index.html inputs.",
        );
        speak("Registration form is missing fields.");
        return;
      }

      const user = formatUsername(usernameInput.value.trim());
      const pass = passwordInput.value;

      // Robust check for language field
      let lang = "en";
      if (e.target.language) {
        lang = e.target.language.value;
      }

      // Robust check for confirm password field
      let confirmPass = "";
      if (e.target["confirm-password"]) {
        confirmPass = e.target["confirm-password"].value;
      }

      // Only check match if confirm field exists
      if (e.target["confirm-password"] && pass !== confirmPass) {
        speak("Passwords do not match.");
        return;
      }

      if (await handleRegistration(user, pass, lang))
        setTimeout(() => showPage("login"), 1500);
    });
  }

  // Nav Buttons
  Object.keys(navButtons).forEach((key) => {
    const btn = navButtons[key];
    if (btn) {
      btn.addEventListener("click", () => {
        if (key === "logout") {
          logoutUser();
          showPage("login");
        } else showPage(key);
      });
    }
  });

  const toReg = document.getElementById("to-register");
  if (toReg) toReg.addEventListener("click", () => showPage("register"));

  const toLog = document.getElementById("to-login");
  if (toLog) toLog.addEventListener("click", () => showPage("login"));

  if (logoLink)
    logoLink.addEventListener("click", () =>
      showPage(isLoggedIn() ? "home" : "login"),
    );

  // Functional Buttons
  if (voiceNavBtn) voiceNavBtn.addEventListener("click", startVoiceNavigation);

  const uploadBtn = document.getElementById("upload-btn");
  if (uploadBtn) uploadBtn.addEventListener("click", handleVideoUpload);

  const demoBtn = document.getElementById("demo-btn");
  if (demoBtn) demoBtn.addEventListener("click", playDemo);

  // Camera Buttons
  const startCam = document.getElementById("start-camera-btn");
  if (startCam) startCam.addEventListener("click", startLiveCamera);
  const stopCam = document.getElementById("stop-camera-btn");
  if (stopCam) stopCam.addEventListener("click", stopLiveCamera);

  // Keyboard Shortcuts
  document.body.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (e.key.toLowerCase() === "v") startVoiceNavigation();
    if (e.key.toLowerCase() === "r") readCurrentPageElements();
  });

  // Start
  if (isLoggedIn()) {
    const user = localStorage.getItem("username");
    speak(user ? `Welcome back, ${user}.` : "Welcome back.");
    showPage("home");
  } else {
    updateNavUI();
    showPage("login");
  }
});
