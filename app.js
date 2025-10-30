/* =========================================================================
 * app.js (UPDATED to handle video playback)
 * ========================================================================= */

const API_URL = 'http://localhost:3000/api';
let activePage = 'login';

/* =========================================================================
 * Core Helpers (Speech, Sound)
 * ========================================================================= */

function speak(text, opts = {}, onEndCallback = null) {
  if (!('speechSynthesis' in window)) {
    if (onEndCallback) onEndCallback();
    return;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = opts.lang || 'en-US';
  u.rate = opts.rate || 1;
  if (onEndCallback) {
    u.onend = onEndCallback;
  }
  window.speechSynthesis.speak(u);
}

function playBeep(frequency = 880, duration = 200, callback) {
  try {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + duration / 1000);
    if (callback) {
      setTimeout(callback, duration + 50);
    }
  } catch (e) {
    console.warn("Could not play beep", e);
    if (callback) {
      callback();
    }
  }
}

function listenOnce(callback, lang = 'en-US', timeoutMs = 10000) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    speak("Sorry, your browser does not support speech recognition.");
    return;
  }
  const r = new SR();
  r.lang = lang;
  r.interimResults = false;
  r.maxAlternatives = 1;
  let didFinish = false;
  r.onresult = (ev) => {
    didFinish = true;
    const t = ev.results[0][0].transcript.trim();
    callback(t.toLowerCase());
  };
  r.onerror = (ev) => {
    console.warn('SR error', ev.error);
    if (ev.error !== 'no-speech') {
      speak("Sorry, I had trouble with the microphone. Please try again.");
    }
    callback('');
  };
  r.onend = () => {
    if (!didFinish) callback('');
  };
  try {
    r.start();
    setTimeout(() => {
      try { r.stop(); } catch (e) {}
    }, timeoutMs);
  } catch (e) {
    console.warn('Could not start recognition', e);
  }
}

/* =========================================================================
 * Client-Side Authentication (API Communication)
 * ========================================================================= */

async function handleRegistration(username, password) {
  try {
    const response = await fetch(`${API_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json();
    if (!response.ok) {
      speak(data.message || 'Registration failed.');
      return false;
    }
    speak(data.message + ' Please login now.');
    return true;
  } catch (error) {
    console.error('Network or server error:', error);
    speak('Could not connect to the registration server.');
    return false;
  }
}

async function handleLogin(username, password) {
  try {
    const response = await fetch(`${API_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json();
    if (!response.ok) {
      speak(data.message || 'Login failed.');
      return false;
    }
    localStorage.setItem('authToken', data.token);
    speak(data.message);
    return true;
  } catch (error) {
    console.error('Network or server error:', error);
    speak('Could not connect to the login server.');
    return false;
  }
}

function logoutUser() {
  localStorage.removeItem('authToken');
  speak("You have been logged out.");
}

function isLoggedIn() {
  return localStorage.getItem('authToken') !== null;
}

/* =========================================================================
 * Page and UI Management
 * ========================================================================= */

const pages = {
  home: document.getElementById('home-page'),
  project: document.getElementById('project-page'),
  login: document.getElementById('login-page'),
  register: document.getElementById('register-page'),
  upload: document.getElementById('upload-page'),
  history: document.getElementById('history-page'),
};

const navButtons = {
  home: document.getElementById('nav-home'),
  project: document.getElementById('nav-project'),
  upload: document.getElementById('nav-upload'),
  history: document.getElementById('nav-history'),
  login: document.getElementById('nav-login'),
  register: document.getElementById('nav-register'),
  logout: document.getElementById('nav-logout'),
};

const voiceNavBtn = document.getElementById('voice-nav-btn');
const logoLink = document.getElementById('logo-home-link');

function updateNavUI() {
  const loggedIn = isLoggedIn();
  navButtons.home.classList.toggle('hidden', !loggedIn);
  navButtons.project.classList.toggle('hidden', !loggedIn);
  navButtons.upload.classList.toggle('hidden', !loggedIn);
  navButtons.history.classList.toggle('hidden', !loggedIn);
  navButtons.logout.classList.toggle('hidden', !loggedIn);
  navButtons.login.classList.toggle('hidden', loggedIn);
  navButtons.register.classList.toggle('hidden', loggedIn);
}

function showPage(name) {
  if (!pages[name]) {
    console.error(`Page "${name}" not found.`);
    return;
  }
  activePage = name;
  Object.keys(pages).forEach((k) => pages[k].classList.add('hidden'));
  pages[name].classList.remove('hidden');
  pages[name].setAttribute('tabindex', '-1');
  pages[name].focus();
  updateNavUI();
  playBeep(600, 150);
  const navHint = " Say 'help' for commands.";
  
  // Clear players when navigating away from upload page
  if (name !== 'upload') {
    document.getElementById('audio-player-container').innerHTML = '';
    document.getElementById('video-player-container').innerHTML = '';
  }
  
  // Specific page logic
  switch (name) {
    case 'home': speak('Home page.' + navHint); break;
    case 'project': speak('About page.' + navHint); break;
    case 'login': speak('Login page.' + navHint); break;
    case 'register': speak('Register page.' + navHint); break;
    case 'upload': speak('Upload page.'.concat(navHint)); break;
    case 'history': 
      speak('History page.' + navHint); 
      loadHistory(); // Load history when page is shown
      break;
  }
}

/* =========================================================================
 * Voice Command Handling
 * ========================================================================= */

function speakHelpMessage() {
  const loggedIn = isLoggedIn();
  let helpText = ["Global commands are:", "'Read page', 'Help'."];
  if (loggedIn) {
    helpText.push("'Go to home', 'go to upload', 'go to about', 'go to history', or 'logout'.");
  } else {
    helpText.push("'Go to login' or 'go to register'.");
  }
  speak(helpText.join(' '));
}

function handleVoiceCommand(command) {
  console.log("DEBUG: Voice command heard ->", command);
  if (!command) { return; }
  const c = command.toLowerCase();

  if (c.includes('help')) { speakHelpMessage(); return; }
  if (c.includes('read page')) { readCurrentPageElements(); return; }
  if (c.includes('logout') && isLoggedIn()) { navButtons.logout.click(); return; }

  if (c.startsWith('go to') || c.startsWith('navigate')) {
    const validPages = Object.keys(pages);
    let pageNameFound = validPages.find(pageKey => c.includes(pageKey));
    if (!pageNameFound && c.includes('about')) pageNameFound = 'project';
    console.log("DEBUG: Page found in command ->", pageNameFound);
    if (pageNameFound) {
      const isAuthPage = pageNameFound === 'login' || pageNameFound === 'register';
      if (isLoggedIn() && !isAuthPage) {
        speak(`Navigating to ${pageNameFound}.`);
        showPage(pageNameFound);
      } else if (!isLoggedIn() && isAuthPage) {
        speak(`Navigating to ${pageNameFound}.`);
        showPage(pageNameFound);
      } else if (isLoggedIn() && isAuthPage) {
        speak(`You are already logged in.`);
      } else {
        speak(`You must be logged in to access that page.`);
      }
    } else {
      speak(`Sorry, I could not find a valid page in that command.`);
    }
    return;
  }

  let commandHandled = false;
  switch (activePage) {
    case 'login':
      if (c.includes('username')) { commandHandled = true; triggerMicFor('login-username'); }
      else if (c.includes('password')) { commandHandled = true; triggerMicFor('login-password'); }
      else if (c.includes('register')) { commandHandled = true; document.getElementById('to-register').click(); }
      else if (c.includes('submit') || c.includes('log in')) { commandHandled = true; document.querySelector('#login-form button[type="submit"]').click(); }
      break;
    case 'register':
      if (c.includes('username')) { commandHandled = true; triggerMicFor('reg-username'); }
      else if (c.includes('confirm password')) { commandHandled = true; triggerMicFor('reg-confirm-password'); }
      else if (c.includes('password')) { commandHandled = true; triggerMicFor('reg-password'); }
      else if (c.includes('login')) { commandHandled = true; document.getElementById('to-login').click(); }
      else if (c.includes('submit')) { commandHandled = true; document.querySelector('#register-form button[type="submit"]').click(); }
      break;
    case 'upload':
      if (c.includes('upload and detect')) { commandHandled = true; document.getElementById('upload-btn').click(); }
      else if (c.includes('demo')) { commandHandled = true; document.getElementById('demo-btn').click(); }
      break;
  }
  if (!commandHandled) {
    speak(`Sorry, that command was not recognized.`);
  }
}

function startVoiceNavigation() {
  console.log("Starting voice navigation listener...");
  speak("Listening.", {}, () => {
    playBeep(880, 200, () => listenOnce(handleVoiceCommand));
  });
}

function triggerMicFor(fieldId) {
  const micBtn = document.querySelector(`button[data-target="${fieldId}"]`);
  if (micBtn) micBtn.click();
  else {
    let label = document.querySelector(`label[for="${fieldId}"]`);
    speak(`Could not find the microphone button for ${label ? label.textContent : 'that field'}.`);
  }
}

function readCurrentPageElements() {
  const activePageElement = pages[activePage];
  if (!activePageElement) return;
  const interactables = activePageElement.querySelectorAll('button:not([aria-hidden="true"]):not(:disabled), a, input[type="text"], input[type="password"], input[type="file"]');
  if (interactables.length === 0) { speak("There are no interactive elements on this page."); return; }
  let announcements = [`On this page, you have ${interactables.length} items:`];
  interactables.forEach((el) => {
    let text = el.getAttribute('aria-label') || el.title || el.textContent || el.name;
    if (el.tagName === 'INPUT') {
      let label = document.querySelector(`label[for="${el.id}"]`);
      if (label) text = label.textContent;
      announcements.push(`A form field for ${text}.`);
    } else { announcements.push(`A button for ${text}.`); }
  });
  speak(announcements.join(' '));
}

function bindMicButtons() {
  document.querySelectorAll('.mic-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      let label = document.querySelector(`label[for="${targetId}"]`);
      let fieldName = label ? label.textContent : 'this field';
      speak(`Please say the value for ${fieldName}`, {}, () => {
        playBeep(880, 200, () => {
          listenOnce((text) => {
            if (!text) { speak('I did not hear anything.'); return; }
            if (input.type === 'password') text = text.replace(/\s/g, '');
            input.value = text;
            speak(`The value has been set.`);
            input.focus();
          });
        });
      });
    });
  });
}

/* =========================================================================
 * Application Logic (Upload, History, Results)
 * ========================================================================= */

// --- UPDATED: This function now shows both video and audio results ---
function showResults(job_id) {
  const audioContainer = document.getElementById('audio-player-container');
  const videoContainer = document.getElementById('video-player-container');
  const resultsEl = document.getElementById('detection-results');

  // Construct URLs based on the job_id
  const audioUrl = `/api/results/${job_id}/final_audio.mp3`;
  const videoUrl = `/api/results/${job_id}/final_video.mp4`;
  
  resultsEl.textContent = 'Processing complete. Playing results.';
  
  // Create video player
  videoContainer.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mb-2">Processed Video</h3>
    <video controls autoplay muted playsinline class="w-full rounded-lg shadow-md bg-gray-100" src="${videoUrl}" aria-label="Processed video with object detections">
      Your browser does not support the video tag.
    </video>
  `;
  
  // Create audio player
  audioContainer.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mt-4 mb-2">Audio Description</h3>
    <audio controls autoplay class="w-full" src="${audioUrl}" aria-label="Audio descriptions of detected objects">
      Your browser does not support the audio tag.
    </audio>
  `;
}

// --- NEW: Separate function for demo audio ---
function playDemoAudio() {
  const audioContainer = document.getElementById('audio-player-container');
  const videoContainer = document.getElementById('video-player-container');
  const resultsEl = document.getElementById('detection-results');
  
  // Clear any previous results
  videoContainer.innerHTML = '';
  resultsEl.textContent = 'Playing demo audio.';
  
  const audioUrl = '/api/demo/demo_audio.mp3';
  audioContainer.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mt-4 mb-2">Audio Description</h3>
    <audio controls autoplay class="w-full" src="${audioUrl}" aria-label="Demo audio descriptions">
      Your browser does not support the audio tag.
    </audio>
  `;
  speak('Playing demo audio.');
}

async function handleVideoUpload(e) {
  const fileInput = document.getElementById('video-input');
  const file = fileInput.files[0];
  const resultsEl = document.getElementById('detection-results');
  const token = localStorage.getItem('authToken');

  if (!file) {
    speak('Please select a video file first.');
    return;
  }
  if (!token) {
    speak('You must be logged in to upload.');
    return;
  }

  resultsEl.textContent = 'Uploading and processing... This may take a moment.';
  speak('Uploading and processing. This may take a moment.');

  const formData = new FormData();
  formData.append('video', file);

  try {
    const response = await fetch(`${API_URL}/upload`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`
      },
      body: formData
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('Upload failed:', data.message);
      resultsEl.textContent = `Upload failed: ${data.message}`;
      speak(`Upload failed. ${data.message}`);
      return;
    }

    // --- UPDATED: Call the new results function ---
    speak("Processing complete. Playing results.");
    showResults(data.job_id);

  } catch (error) {
    console.error('Upload failed:', error);
    resultsEl.textContent = 'Upload failed: Could not connect to the server.';
    speak('Upload failed. Could not connect to the server.');
  }
}

// --- UPDATED: loadHistory now creates a "Play Video" button ---
async function loadHistory() {
  const list = document.getElementById('history-list');
  const token = localStorage.getItem('authToken');
  list.innerHTML = ''; // Clear old list

  if (!token) {
    list.innerHTML = '<li>Please log in to see your history.</li>';
    return;
  }

  try {
    const response = await fetch(`${API_URL}/history`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    
    if (!response.ok) {
        if (response.status === 401) logoutUser(); // Token expired
        throw new Error('Could not fetch history.');
    }

    const historyItems = await response.json();

    if (historyItems.length === 0) {
      list.innerHTML = '<li class="text-teal-800">You have no upload history.</li>';
      return;
    }

    historyItems.forEach(item => {
      const li = document.createElement('li');
      li.className = 'p-4 border border-teal-200 rounded-lg bg-white shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-3';
      
      const textContent = document.createElement('div');
      textContent.className = 'flex-1';
      
      const title = document.createElement('span');
      title.className = 'font-bold text-teal-800 block';
      title.textContent = item.originalName;
      
      const date = document.createElement('span');
      date.className = 'text-sm text-teal-600 block';
      date.textContent = `Uploaded: ${new Date(item.timestamp).toLocaleString()}`;
      
      textContent.appendChild(title);
      textContent.appendChild(date);
      li.appendChild(textContent);

      const buttonContainer = document.createElement('div');
      buttonContainer.className = 'flex gap-2 flex-shrink-0';

      // --- UPDATED: Both buttons now go to the upload page and show results ---
      const playBtn = document.createElement('button');
      playBtn.textContent = 'Play Results';
      playBtn.className = 'bg-teal-500 text-white py-1 px-3 rounded-full font-semibold text-sm hover:bg-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-400';
      playBtn.setAttribute('aria-label', `Play results for ${item.originalName}`);
      playBtn.onclick = () => {
        showPage('upload');
        speak(`Loading results for ${item.originalName}`);
        showResults(item.job_id); // This function shows both video and audio
      };
      
      buttonContainer.appendChild(playBtn);
      li.appendChild(buttonContainer);
      list.appendChild(li);
    });

  } catch (error) {
    console.error('Failed to load history:', error);
    list.innerHTML = '<li>Error loading history.</li>';
  }
}

/* =========================================================================
 * Event Listeners and Initialization
 * ========================================================================= */

window.addEventListener('load', () => {
  bindMicButtons();

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = e.target.username.value.trim();
    const pass = e.target.password.value;
    if (await handleLogin(user, pass)) {
      setTimeout(() => showPage('home'), 1000);
    }
  });

  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = e.target.username.value.trim();
    const pass = e.target.password.value;
    const confirm = e.target['confirm-password'].value;
    if (pass !== confirm) { speak('Passwords do not match.'); return; }
    if (await handleRegistration(user, pass)) {
      setTimeout(() => showPage('login'), 1500);
    }
  });

  document.getElementById('to-register').addEventListener('click', () => showPage('register'));
  document.getElementById('to-login').addEventListener('click', () => showPage('login'));
  
  Object.keys(navButtons).forEach(key => {
    const button = navButtons[key];
    if (!button) return; 

    if (key === 'logout') {
      button.addEventListener('click', () => {
        logoutUser();
        showPage('login');
      });
    } else {
      button.addEventListener('click', () => showPage(key));
    }
  });

  logoLink.addEventListener('click', () => {
    if (isLoggedIn()) showPage('home');
    else showPage('login');
  });

  voiceNavBtn.addEventListener('click', startVoiceNavigation);
  document.body.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key.toLowerCase() === 'v') startVoiceNavigation();
    if (e.key.toLowerCase() === 'r') readCurrentPageElements();
  });
  
  // Bind upload and demo buttons
  document.getElementById('upload-btn').addEventListener('click', handleVideoUpload);
  document.getElementById('demo-btn').addEventListener('click', playDemoAudio);

  // --- Initial Page Load ---
  if (isLoggedIn()) {
    showPage('home');
    speak("Welcome back.");
  } else {
    showPage('login');
    speak("Welcome to Assistive Vision. Please log in or register.");
  }
});

//---HelloWorldabc---